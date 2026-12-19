pub mod core;
pub mod modules;
pub mod platform;
pub mod proto;

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, State, WindowEvent};

use core::adb::{AdbDevice, AdbManager};
use core::config::{load_settings_from, save_settings_to, settings_path, AppSettings};
use core::diagnostics::{DiagnosticsStore, LogEntry};
use core::discovery::{DiscoveredPeer, DiscoveryManager};
use core::identity::{IdentityManager, TrustedPeer};
use core::session::{ConnectionSnapshot, PairingPayloadInfo, SessionManager};
use modules::clipboard::{ClipboardHistoryItem, ClipboardModule, OtpAlertState};
use modules::dock::{DockAndPeripheralsModule, DockConfig, PeripheralsSnapshotDto};
use modules::gallery::{GalleryModule, GallerySnapshotDto};
use modules::notifications::{CommsSnapshotDto, NotificationPrefs, NotificationsModule};
use modules::sharedrop::{ShareDropModule, ShareDropStatus};
use modules::transfer::{StorageBrowseDto, TransferItemDto, TransferModule};
use platform::{FirewallStatus, PlatformBackend};

pub struct AppState {
    pub platform: Arc<dyn PlatformBackend>,
    pub settings: Mutex<AppSettings>,
    pub identity: Arc<IdentityManager>,
    pub diag: Arc<DiagnosticsStore>,
    pub adb: Arc<AdbManager>,
    pub discovery: Arc<DiscoveryManager>,
    pub session: Arc<SessionManager>,
    pub clipboard: Arc<ClipboardModule>,
    pub gallery: Arc<GalleryModule>,
    pub transfer: Arc<TransferModule>,
    pub sharedrop: Arc<ShareDropModule>,
    pub notifications: Arc<NotificationsModule>,
    pub dock: Arc<DockAndPeripheralsModule>,
    pub cached_firewall: Mutex<FirewallStatus>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DashboardSnapshot {
    pub device_name: String,
    pub device_id: String,
    pub platform: String,
    pub spki_sha256: String,
    pub listen_port: u16,
    pub ram_mb: f64,
    pub system_accent_hex: Option<String>,
    pub launch_on_startup_active: bool,
    pub connection: ConnectionSnapshot,
    pub trusted_peers: Vec<TrustedPeer>,
    pub discovered_peers: Vec<DiscoveredPeer>,
    pub adb_devices: Vec<AdbDevice>,
    pub firewall: FirewallStatus,
    pub latest_otp: Option<OtpAlertState>,
    pub download_dir: String,
    pub settings: AppSettings,
}

#[tauri::command]
fn get_dashboard_snapshot(state: State<'_, AppState>) -> DashboardSnapshot {
    let settings = state.settings.lock().expect("settings lock").clone();
    DashboardSnapshot {
        device_name: state.identity.device_name.clone(),
        device_id: state.identity.device_id.clone(),
        platform: state.platform.platform_name().to_string(),
        spki_sha256: state.identity.spki_sha256.clone(),
        listen_port: settings.listen_port,
        ram_mb: state.platform.process_ram_mb(),
        system_accent_hex: state.platform.system_accent_hex(),
        launch_on_startup_active: state.platform.is_launch_on_startup(),
        connection: state.session.snapshot(),
        trusted_peers: state.identity.list_peers(),
        discovered_peers: state.discovery.list_discovered(),
        adb_devices: state.adb.devices_snapshot(),
        firewall: state.cached_firewall.lock().expect("firewall lock").clone(),
        latest_otp: state.clipboard.latest_otp(),
        download_dir: state.transfer.download_dir().to_string_lossy().to_string(),
        settings,
    }
}

#[tauri::command]
fn refresh_firewall_status(state: State<'_, AppState>) -> FirewallStatus {
    let port = state.settings.lock().expect("settings lock").listen_port;
    let status = state.platform.check_firewall(port);
    *state.cached_firewall.lock().expect("firewall lock") = status.clone();
    status
}

#[tauri::command]
fn generate_pairing_qr(state: State<'_, AppState>) -> Result<PairingPayloadInfo, String> {
    state.session.generate_pairing_qr()
}

#[tauri::command]
async fn connect_to_peer(
    state: State<'_, AppState>,
    ip: String,
    port: u16,
    fp: Option<String>,
    pin: Option<String>,
) -> Result<(), String> {
    state
        .session
        .connect_outbound(
            &ip,
            port,
            fp,
            pin.unwrap_or_default(),
            proto::v1::TransportKind::TransportLan as i32,
        )
        .await
}

#[tauri::command]
fn disconnect_session(state: State<'_, AppState>) {
    state.session.disconnect();
}

#[tauri::command]
fn unpair_peer(state: State<'_, AppState>, device_id: String) -> Result<(), String> {
    state.identity.remove_peer(&device_id)?;
    state.diag.info("Pairing", format!("Removed trusted peer {device_id}"));
    Ok(())
}

#[tauri::command]
async fn test_connection_ping(state: State<'_, AppState>) -> Result<u32, String> {
    state.session.send_ping_now().await
}

#[tauri::command]
fn probe_adb_devices(state: State<'_, AppState>) -> Vec<AdbDevice> {
    let port = state.settings.lock().expect("settings lock").listen_port;
    state.adb.probe_and_setup_tunnels(port)
}

#[tauri::command]
fn boost_android_permissions(
    state: State<'_, AppState>,
    serial: Option<String>,
) -> Result<Vec<String>, String> {
    state.adb.boost_permissions(serial.as_deref())
}

#[tauri::command]
fn configure_firewall(state: State<'_, AppState>) -> Result<String, String> {
    let port = state.settings.lock().expect("settings lock").listen_port;
    let res = state.platform.ensure_private_firewall_rule(port);
    match &res {
        Ok(msg) => {
            state.diag.info("Firewall", msg);
            *state.cached_firewall.lock().expect("firewall lock") =
                state.platform.check_firewall(port);
        }
        Err(err) => state.diag.warn("Firewall", err),
    }
    res
}

#[tauri::command]
fn get_diagnostics_logs(state: State<'_, AppState>) -> Vec<LogEntry> {
    state.diag.snapshot()
}

#[tauri::command]
fn clear_diagnostics_logs(state: State<'_, AppState>) {
    state.diag.clear();
}

// --- Phase 2: Clipboard & OTP ---
#[tauri::command]
fn get_clipboard_history(state: State<'_, AppState>) -> Vec<ClipboardHistoryItem> {
    state.clipboard.list_history()
}

#[tauri::command]
fn push_clipboard_text(
    state: State<'_, AppState>,
    text: String,
    sensitive: bool,
) -> Result<(), String> {
    state.clipboard.push_text_to_phone(text, sensitive)
}

#[tauri::command]
fn copy_clipboard_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.clipboard.copy_history_item_to_pc(&id)
}

#[tauri::command]
fn toggle_clipboard_pin(state: State<'_, AppState>, id: String) {
    state.clipboard.toggle_pin(&id);
}

#[tauri::command]
fn delete_clipboard_item(state: State<'_, AppState>, id: String) -> Option<ClipboardHistoryItem> {
    state.clipboard.delete_item(&id)
}

#[tauri::command]
fn restore_clipboard_item(state: State<'_, AppState>, item: ClipboardHistoryItem) {
    state.clipboard.restore_item(item);
}

#[tauri::command]
fn pick_download_folder(state: State<'_, AppState>) -> Option<String> {
    state.platform.pick_folder_dialog()
}

#[tauri::command]
fn control_phone_mic(
    state: State<'_, AppState>,
    start: bool,
    sample_rate: u32,
    gain: f32,
    mute: bool,
) -> Result<(), String> {
    state.dock.control_mic(start, sample_rate, gain, mute)
}

#[tauri::command]
fn set_mic_monitor(state: State<'_, AppState>, enabled: bool) {
    state.dock.set_mic_monitor(enabled);
}

#[tauri::command]
fn clear_clipboard_unpinned(state: State<'_, AppState>) {
    state.clipboard.clear_unpinned();
}

#[tauri::command]
fn dismiss_latest_otp(state: State<'_, AppState>) {
    state.clipboard.dismiss_otp();
}

#[tauri::command]
fn auto_type_otp(state: State<'_, AppState>, code: Option<String>) -> Result<(), String> {
    let target = match code {
        Some(c) if !c.trim().is_empty() => c,
        _ => state
            .clipboard
            .latest_otp()
            .map(|o| o.code)
            .ok_or_else(|| "No active OTP code to auto-type".to_string())?,
    };
    state.platform.send_unicode_text(&target)?;
    state.diag.info("OTP", "Auto-typed OTP into active window");
    Ok(())
}

// --- Phase 3: Gallery, Transfers, Storage & ShareDrop ---
#[tauri::command]
fn get_gallery_snapshot(state: State<'_, AppState>) -> GallerySnapshotDto {
    state.gallery.snapshot()
}

#[tauri::command]
fn gallery_list(
    state: State<'_, AppState>,
    bucket_id: String,
    offset: u32,
    limit: u32,
    include_albums: bool,
) -> Result<(), String> {
    state.gallery.request_list(bucket_id, offset, limit, include_albums)
}

#[tauri::command]
fn gallery_thumbs(
    state: State<'_, AppState>,
    media_ids: Vec<String>,
    size_px: u32,
) -> Result<(), String> {
    state.gallery.request_thumbs(media_ids, size_px)
}

#[tauri::command]
fn gallery_action(
    state: State<'_, AppState>,
    media_id: String,
    action: String,
) -> Result<String, String> {
    state.gallery.request_action(media_id, &action)
}

#[tauri::command]
fn gallery_clear_cache(state: State<'_, AppState>) -> Result<(), String> {
    state.gallery.clear_thumb_cache()
}

#[tauri::command]
fn gallery_dismiss_screenshot(state: State<'_, AppState>) {
    state.gallery.dismiss_screenshot();
}

#[tauri::command]
fn gallery_copy_or_drag(state: State<'_, AppState>, media_id: String) -> Result<String, String> {
    if let Some(path) = state.gallery.staged_path(&media_id) {
        let _ = state.platform.drag_file_out(&path);
        return Ok(path);
    }
    state.gallery.request_action(media_id, "fetch_full")?;
    Err("Fetching full resolution photo from phone — try again in a moment.".to_string())
}

#[tauri::command]
fn get_transfers(state: State<'_, AppState>) -> Vec<TransferItemDto> {
    state.transfer.list_transfers()
}

#[tauri::command]
fn send_file_to_phone(state: State<'_, AppState>, local_path: String) -> Result<String, String> {
    state.transfer.send_file_to_phone(&local_path)
}

#[tauri::command]
fn toggle_transfer_pause(state: State<'_, AppState>, transfer_id: String) {
    state.transfer.toggle_pause(&transfer_id);
}

#[tauri::command]
fn set_download_dir(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state.transfer.set_download_dir(path)
}

#[tauri::command]
fn get_storage_browse(state: State<'_, AppState>) -> StorageBrowseDto {
    state.transfer.last_storage_browse()
}

#[tauri::command]
fn browse_phone_storage(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state.transfer.request_storage_browse(path)
}

#[tauri::command]
fn get_sharedrop_status(state: State<'_, AppState>) -> ShareDropStatus {
    state.sharedrop.status()
}

#[tauri::command]
fn start_sharedrop(state: State<'_, AppState>, port: Option<u16>) -> Result<ShareDropStatus, String> {
    state.sharedrop.start(port.unwrap_or(53318))
}

#[tauri::command]
fn stop_sharedrop(state: State<'_, AppState>) {
    state.sharedrop.stop();
}

#[tauri::command]
fn sharedrop_add_snippet(state: State<'_, AppState>, text: String) {
    state.sharedrop.add_pc_snippet(text);
}

#[tauri::command]
fn sharedrop_share_file(
    state: State<'_, AppState>,
    local_path: String,
) -> Result<modules::sharedrop::SharedFileEntry, String> {
    state.sharedrop.share_pc_file(local_path)
}

#[tauri::command]
fn sharedrop_remove_file(state: State<'_, AppState>, id: String) {
    state.sharedrop.remove_shared_file(&id);
}

#[tauri::command]
fn open_local_path(path: String) -> Result<(), String> {
    let p = std::path::PathBuf::from(path.trim());
    if !p.exists() {
        return Err(format!("Path not found: {}", p.display()));
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .arg(&p)
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| format!("open path: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&p)
            .spawn()
            .map_err(|e| format!("open path: {e}"))?;
        Ok(())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&p)
            .spawn()
            .map_err(|e| format!("open path: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
fn send_url_to_phone(state: State<'_, AppState>, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("Enter a full http:// or https:// URL".to_string());
    }
    state
        .session
        .send_payload_blocking(proto::v1::envelope::Payload::TabHandoff(
            proto::v1::TabHandoff {
                url: trimmed.to_string(),
                title: String::new(),
                open_immediately: true,
            },
        ))
}

// --- Phase 4: ALL Notifications, Calls, SMS, Media, Telemetry & Find ---
#[tauri::command]
fn get_comms_snapshot(state: State<'_, AppState>) -> CommsSnapshotDto {
    state.notifications.snapshot()
}

#[tauri::command]
fn update_notification_prefs(state: State<'_, AppState>, prefs: NotificationPrefs) {
    state.notifications.update_prefs(prefs);
}

#[tauri::command]
fn notification_action(
    state: State<'_, AppState>,
    key: String,
    action_key: String,
    reply_text: String,
) -> Result<(), String> {
    state.notifications.reply_or_action(key, action_key, reply_text)
}

#[tauri::command]
fn notification_dismiss_all(state: State<'_, AppState>) {
    state.notifications.dismiss_all();
}

#[tauri::command]
fn sync_notifications_from_phone(state: State<'_, AppState>) -> Result<(), String> {
    state.notifications.request_sync_all()
}

#[tauri::command]
fn clear_notification_history(state: State<'_, AppState>) {
    state.notifications.clear_history();
}

#[tauri::command]
fn export_notification_history_json(state: State<'_, AppState>) -> Result<String, String> {
    state.notifications.export_history_json()
}

#[tauri::command]
fn copy_notification_image(state: State<'_, AppState>, key: String) -> Result<(), String> {
    state.notifications.copy_image_to_clipboard(&key)
}

#[tauri::command]
fn open_notification_image(state: State<'_, AppState>, key: String) -> Result<(), String> {
    let path = state.notifications.image_temp_path(&key)?;
    open_local_path(path)
}

#[tauri::command]
fn send_reverse_alert(
    state: State<'_, AppState>,
    title: String,
    text: String,
) -> Result<(), String> {
    state.notifications.send_reverse_alert(title, text)
}

#[tauri::command]
fn request_sms_sync(state: State<'_, AppState>, limit: Option<u32>) -> Result<(), String> {
    state.notifications.request_sms_sync(limit.unwrap_or(40))
}

#[tauri::command]
fn send_sms(state: State<'_, AppState>, address: String, body: String) -> Result<(), String> {
    state.notifications.send_sms(address, body)
}

#[tauri::command]
fn call_command(
    state: State<'_, AppState>,
    action: String,
    quick_sms: Option<String>,
) -> Result<(), String> {
    state.notifications.send_call_command(&action, quick_sms.unwrap_or_default())
}

#[tauri::command]
fn find_phone(
    state: State<'_, AppState>,
    ring_start: bool,
    ringer_mode: Option<String>,
) -> Result<(), String> {
    state.notifications.find_device(ring_start, ringer_mode.as_deref())
}

#[tauri::command]
fn control_pc_media(state: State<'_, AppState>, action: String) -> Result<(), String> {
    state.notifications.send_media_command(&action)
}

// --- Phase 5 & 6: PC Dock, Audio Mixer, Power, Input, Mirror & Virtual Cam ---
#[tauri::command]
fn get_peripherals_snapshot(state: State<'_, AppState>) -> PeripheralsSnapshotDto {
    state.dock.snapshot()
}

#[tauri::command]
fn save_dock_config(state: State<'_, AppState>, config: DockConfig) -> Result<(), String> {
    state.dock.save_dock_config(config)
}

#[tauri::command]
fn push_dock_to_phone(state: State<'_, AppState>) -> Result<(), String> {
    state.dock.push_dock_to_phone()
}

#[tauri::command]
fn set_audio_volume(
    state: State<'_, AppState>,
    target_id: String,
    volume: Option<f32>,
    muted: Option<bool>,
    set_default_output: bool,
) -> Result<(), String> {
    state.dock.set_audio_volume(target_id, volume, muted, set_default_output)
}

#[tauri::command]
fn execute_power_action(
    state: State<'_, AppState>,
    action: String,
    command_id: Option<String>,
) -> Result<(), String> {
    state.dock.execute_power_action(&action, command_id.as_deref())
}

#[tauri::command]
fn control_screen_mirror(
    state: State<'_, AppState>,
    start: bool,
    max_dimension: u32,
    max_fps: u32,
    bitrate_bps: u32,
    screen_off: bool,
    forward_audio: bool,
) -> Result<(), String> {
    state.dock.control_mirror(start, max_dimension, max_fps, bitrate_bps, screen_off, forward_audio)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn control_virtual_camera(
    state: State<'_, AppState>,
    start: bool,
    lens: String,
    width: u32,
    height: u32,
    fps: u32,
    torch: bool,
    rotation_deg: u32,
    mirror_horizontal: bool,
) -> Result<(), String> {
    state.dock.control_camera(start, lens, width, height, fps, torch, rotation_deg, mirror_horizontal)
}

#[tauri::command]
fn send_input_to_phone(
    state: State<'_, AppState>,
    kind: i32,
    dx: f32,
    dy: f32,
    button_or_key: u32,
    pressed: bool,
    text: String,
) -> Result<(), String> {
    state.dock.send_input_to_phone(kind, dx, dy, button_or_key, pressed, text)
}

// --- Settings ---
#[tauri::command]
fn update_settings(state: State<'_, AppState>, next: AppSettings) -> Result<(), String> {
    state.platform.set_launch_on_startup(next.launch_on_startup)?;
    save_settings_to(&settings_path(), &next)?;
    state.clipboard.update_preferences(&next);
    *state.settings.lock().expect("settings lock") = next;
    state.diag.info("Settings", "Saved updated settings");
    Ok(())
}

#[tauri::command]
fn export_settings_json(state: State<'_, AppState>) -> Result<String, String> {
    let s = state.settings.lock().expect("settings lock").clone();
    serde_json::to_string_pretty(&s).map_err(|e| format!("export failed: {e}"))
}

#[tauri::command]
fn import_settings_json(state: State<'_, AppState>, json: String) -> Result<AppSettings, String> {
    let parsed: AppSettings = serde_json::from_str(&json).map_err(|e| format!("invalid JSON: {e}"))?;
    state.platform.set_launch_on_startup(parsed.launch_on_startup)?;
    save_settings_to(&settings_path(), &parsed)?;
    state.clipboard.update_preferences(&parsed);
    *state.settings.lock().expect("settings lock") = parsed.clone();
    state.diag.info("Settings", "Imported settings JSON");
    Ok(parsed)
}

#[tauri::command]
fn reset_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let def = AppSettings::default();
    state.platform.set_launch_on_startup(def.launch_on_startup)?;
    save_settings_to(&settings_path(), &def)?;
    state.clipboard.update_preferences(&def);
    *state.settings.lock().expect("settings lock") = def.clone();
    state.diag.info("Settings", "Reset settings to defaults");
    Ok(def)
}

fn show_or_recreate_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    } else if let Some(cfg) = app.config().app.windows.first().cloned() {
        let _ = tauri::WebviewWindowBuilder::from_config(app, &cfg).and_then(|b| b.build());
    }
}

pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter("birdgerdroid_desktop=info")
        .try_init();

    let start_minimized = std::env::args().any(|a| a == "--minimized");
    let platform: Arc<dyn PlatformBackend> = Arc::from(platform::create_backend());
    let settings = load_settings_from(&settings_path());
    if settings.launch_on_startup {
        let _ = platform.set_launch_on_startup(true);
    }

    let hostname = platform.hostname();
    let identity = Arc::new(
        IdentityManager::load_or_create(&hostname).expect("failed to initialize ECDSA identity"),
    );
    let diag = Arc::new(DiagnosticsStore::new());
    diag.info(
        "Core",
        format!(
            "BirdgerDroid initialized ({} / {}, port {})",
            identity.device_name,
            platform.platform_name(),
            settings.listen_port
        ),
    );

    let adb = Arc::new(AdbManager::new(Arc::clone(&diag)));
    let discovery = Arc::new(DiscoveryManager::new(Arc::clone(&diag)));
    let session = Arc::new(SessionManager::new(
        Arc::clone(&identity),
        Arc::clone(&diag),
        platform.platform_name(),
        settings.listen_port,
    ));
    let clipboard = ClipboardModule::new(
        identity.device_id.clone(),
        Arc::clone(&session),
        Arc::clone(&diag),
        &settings,
    );
    let gallery = GalleryModule::new(Arc::clone(&session), Arc::clone(&diag));
    let transfer = TransferModule::new(
        Arc::clone(&session),
        Arc::clone(&gallery),
        Arc::clone(&diag),
    );
    let sharedrop = ShareDropModule::new(
        Arc::clone(&transfer),
        Arc::clone(&clipboard),
        Arc::clone(&diag),
    );
    let notifications = NotificationsModule::new(
        Arc::clone(&session),
        Arc::clone(&platform),
        Arc::clone(&diag),
    );
    let dock = DockAndPeripheralsModule::new(
        Arc::clone(&session),
        Arc::clone(&platform),
        Arc::clone(&diag),
    );
    let cached_firewall = platform.check_firewall(settings.listen_port);

    let state = AppState {
        platform: Arc::clone(&platform),
        settings: Mutex::new(settings.clone()),
        identity: Arc::clone(&identity),
        diag: Arc::clone(&diag),
        adb: Arc::clone(&adb),
        discovery: Arc::clone(&discovery),
        session: Arc::clone(&session),
        clipboard: Arc::clone(&clipboard),
        gallery: Arc::clone(&gallery),
        transfer: Arc::clone(&transfer),
        sharedrop: Arc::clone(&sharedrop),
        notifications: Arc::clone(&notifications),
        dock: Arc::clone(&dock),
        cached_firewall: Mutex::new(cached_firewall),
    };

    tauri::Builder::default()
        .manage(state)
        .setup(move |app| {
            let wake_handle = app.handle().clone();
            let is_primary = app
                .state::<AppState>()
                .platform
                .try_acquire_single_instance(Box::new(move || {
                    show_or_recreate_main_window(&wake_handle);
                }));
            if !is_primary {
                std::process::exit(0);
            }

            let hotkey_handle = app.handle().clone();
            app.state::<AppState>()
                .platform
                .start_global_otp_hotkey(Box::new(move || {
                    let st = hotkey_handle.state::<AppState>();
                    if let Some(otp) = st.clipboard.latest_otp() {
                        let _ = st.platform.send_unicode_text(&otp.code);
                        st.diag.info("OTP", "Auto-typed OTP via Ctrl+Shift+V hotkey");
                    }
                }));

            if start_minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.destroy();
                }
            }

            let show_item = MenuItemBuilder::with_id("show", "Open BirdgerDroid").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit BirdgerDroid").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .item(&show_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let icon = app.default_window_icon().cloned();
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("BirdgerDroid — Always Ready")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_or_recreate_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let tauri::tray::TrayIconEvent::Click {
                        button: tauri::tray::MouseButton::Left,
                        ..
                    } = event
                    {
                        show_or_recreate_main_window(tray.app_handle());
                    }
                });
            if let Some(ic) = icon {
                tray_builder = tray_builder.icon(ic);
            }
            let _ = tray_builder.build(app)?;

            let listen_port = settings.listen_port;
            let auto_usb = settings.auto_usb_tunnel;
            let auto_lan = settings.auto_lan_discovery;
            let plat_name = app.state::<AppState>().platform.platform_name();

            tauri::async_runtime::spawn(async move {
                Arc::clone(&session).start_listener();
                Arc::clone(&clipboard).start();
                Arc::clone(&gallery).start();
                Arc::clone(&transfer).start();
                Arc::clone(&notifications).start();
                Arc::clone(&dock).start();
                if auto_usb {
                    Arc::clone(&adb).start_tracker(listen_port);
                }
                if auto_lan {
                    Arc::clone(&discovery).start(identity, plat_name, listen_port);
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let hibernate = window
                    .app_handle()
                    .state::<AppState>()
                    .settings
                    .lock()
                    .map(|s| s.tray_hibernation)
                    .unwrap_or(true);
                if hibernate {
                    api.prevent_close();
                    let _ = window.destroy();
                } else {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_dashboard_snapshot,
            refresh_firewall_status,
            generate_pairing_qr,
            connect_to_peer,
            disconnect_session,
            unpair_peer,
            test_connection_ping,
            probe_adb_devices,
            boost_android_permissions,
            configure_firewall,
            get_diagnostics_logs,
            clear_diagnostics_logs,
            get_clipboard_history,
            push_clipboard_text,
            copy_clipboard_item,
            toggle_clipboard_pin,
            delete_clipboard_item,
            restore_clipboard_item,
            pick_download_folder,
            control_phone_mic,
            set_mic_monitor,
            clear_clipboard_unpinned,
            dismiss_latest_otp,
            auto_type_otp,
            get_gallery_snapshot,
            gallery_list,
            gallery_thumbs,
            gallery_action,
            gallery_clear_cache,
            gallery_dismiss_screenshot,
            gallery_copy_or_drag,
            get_transfers,
            send_file_to_phone,
            toggle_transfer_pause,
            set_download_dir,
            get_storage_browse,
            browse_phone_storage,
            get_sharedrop_status,
            start_sharedrop,
            stop_sharedrop,
            sharedrop_add_snippet,
            sharedrop_share_file,
            sharedrop_remove_file,
            open_local_path,
            send_url_to_phone,
            get_comms_snapshot,
            update_notification_prefs,
            notification_action,
            notification_dismiss_all,
            sync_notifications_from_phone,
            clear_notification_history,
            export_notification_history_json,
            copy_notification_image,
            open_notification_image,
            send_reverse_alert,
            request_sms_sync,
            send_sms,
            call_command,
            find_phone,
            control_pc_media,
            get_peripherals_snapshot,
            save_dock_config,
            push_dock_to_phone,
            set_audio_volume,
            execute_power_action,
            control_screen_mirror,
            control_virtual_camera,
            send_input_to_phone,
            update_settings,
            export_settings_json,
            import_settings_json,
            reset_settings,
        ])
        .build(tauri::generate_context!())
        .expect("error while building BirdgerDroid desktop")
        .run(|app_handle, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() {
                    let hibernate = app_handle
                        .state::<AppState>()
                        .settings
                        .lock()
                        .map(|s| s.tray_hibernation)
                        .unwrap_or(true);
                    if hibernate {
                        api.prevent_exit();
                    }
                }
            }
        });
}
