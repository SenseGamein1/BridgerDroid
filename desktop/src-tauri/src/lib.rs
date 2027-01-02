pub mod core;
pub mod modules;
pub mod platform;
pub mod proto;

use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

use core::adb::{AdbDevice, AdbManager, WirelessAdbService};
use core::config::{load_settings_from, save_settings_to, settings_path, AppSettings};
use core::diagnostics::{DiagnosticsStore, LogEntry};
use core::discovery::{DiscoveredPeer, DiscoveryManager};
use core::identity::{IdentityManager, TrustedPeer};
use core::session::{ConnectionSnapshot, PairingPayloadInfo, SessionManager};
use modules::clipboard::{ClipboardHistoryItem, ClipboardModule, OtpAlertState};
use modules::dock::{DockAndPeripheralsModule, DockConfig, PeripheralsSnapshotDto};
use modules::gallery::{GalleryModule, GallerySnapshotDto};
use modules::notifications::{CommsSnapshotDto, NotificationPrefs, NotificationsModule};
use modules::pc_screen::{PcScreenModule, PcScreenStatus, DEFAULT_PC_SCREEN_PORT};
use modules::sharedrop::{ShareDropModule, ShareDropStatus};
use modules::transfer::{StorageBrowseDto, TransferItemDto, TransferModule};
use platform::{FirewallStatus, PlatformBackend};



#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(default)]
pub struct PeerCapabilitiesDto {
    pub edition: String,
    pub accessibility_enabled: bool,
    pub notif_listener_enabled: bool,
    pub overlay_enabled: bool,
    pub read_logs_granted: bool,
    pub sms_granted: bool,
    pub sdk_int: u32,
}

impl Default for PeerCapabilitiesDto {
    fn default() -> Self {
        Self {
            edition: "unknown".to_string(),
            accessibility_enabled: false,
            notif_listener_enabled: false,
            overlay_enabled: false,
            read_logs_granted: false,
            sms_granted: false,
            sdk_int: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DashboardSnapshot {
    pub device_name: String,
    pub device_id: String,
    pub platform: String,
    pub spki_sha256: String,
    pub listen_port: u16,
    pub port_switched_from: Option<u16>,
    pub ram_mb: f64,
    pub system_accent_hex: Option<String>,
    pub launch_on_startup_active: bool,
    pub connection: ConnectionSnapshot,
    pub trusted_peers: Vec<TrustedPeer>,
    pub discovered_peers: Vec<DiscoveredPeer>,
    pub adb_devices: Vec<AdbDevice>,
    pub adb_attached: bool,
    pub peer_capabilities: Option<PeerCapabilitiesDto>,
    pub firewall: FirewallStatus,
    pub latest_otp: Option<OtpAlertState>,
    pub download_dir: String,
    pub host_mac_address: String,
    pub app_version: String,
    pub multi_control_active: bool,
    pub game_mode_active: bool,
    pub auto_lock_countdown_sec: Option<u32>,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub installer_url: Option<String>,
    pub checksums_url: Option<String>,
    pub notes: String,
    pub error: Option<String>,
}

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
    pub pc_screen: Arc<PcScreenModule>,
    pub notifications: Arc<NotificationsModule>,
    pub dock: Arc<DockAndPeripheralsModule>,
    pub cached_firewall: Mutex<FirewallStatus>,
    pub multi_control_active: Arc<std::sync::atomic::AtomicBool>,
    pub game_mode_active: Arc<std::sync::atomic::AtomicBool>,
    pub auto_lock_deadline: Arc<Mutex<Option<std::time::Instant>>>,
    pub peer_capabilities: Arc<Mutex<Option<PeerCapabilitiesDto>>>,
}

#[tauri::command]
fn get_dashboard_snapshot(state: State<'_, AppState>) -> DashboardSnapshot {
    let settings = state.settings.lock().expect("settings lock").clone();
    let auto_lock_countdown_sec = state
        .auto_lock_deadline
        .lock()
        .expect("autolock lock")
        .map(|dl| dl.saturating_duration_since(std::time::Instant::now()).as_secs() as u32);
    let mut connection = state.session.snapshot();
    let adb_devices = state.adb.devices_snapshot();
    let adb_attached = adb_devices.iter().any(|d| d.state == "device");
    if connection.connected
        && connection.transport == "USB ADB"
        && state.adb.active_devices_are_wireless_only()
    {
        connection.transport = "ADB Wi-Fi".to_string();
    }
    let peer_capabilities = if connection.connected {
        state.peer_capabilities.lock().expect("peer caps lock").clone()
    } else {
        None
    };
    DashboardSnapshot {
        device_name: state.identity.device_name.clone(),
        device_id: state.identity.device_id.clone(),
        platform: state.platform.platform_name().to_string(),
        spki_sha256: state.identity.spki_sha256.clone(),
        listen_port: state.session.active_port(),
        port_switched_from: state.session.port_switched_from(),
        ram_mb: state.platform.process_ram_mb(),
        system_accent_hex: state.platform.system_accent_hex(),
        launch_on_startup_active: state.platform.is_launch_on_startup(),
        connection,
        trusted_peers: state.identity.list_peers(),
        discovered_peers: state.discovery.list_discovered(),
        adb_devices,
        adb_attached,
        peer_capabilities,
        firewall: state.cached_firewall.lock().expect("firewall lock").clone(),
        latest_otp: state.clipboard.latest_otp(),
        download_dir: state.transfer.download_dir().to_string_lossy().to_string(),
        host_mac_address: state.session.host_mac(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        multi_control_active: state
            .multi_control_active
            .load(std::sync::atomic::Ordering::Relaxed),
        game_mode_active: state
            .game_mode_active
            .load(std::sync::atomic::Ordering::Relaxed),
        auto_lock_countdown_sec,
        settings,
    }
}

#[tauri::command]
fn refresh_firewall_status(state: State<'_, AppState>) -> FirewallStatus {
    let port = state.session.active_port();
    let status = state.platform.check_firewall(port);
    *state.cached_firewall.lock().unwrap_or_else(|e| e.into_inner()) = status.clone();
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
    let port = state.session.active_port();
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
async fn discover_wireless_adb(state: State<'_, AppState>) -> Result<Vec<WirelessAdbService>, String> {
    let adb = Arc::clone(&state.adb);
    tauri::async_runtime::spawn_blocking(move || adb.discover_wireless_adb())
        .await
        .map_err(|e| format!("wireless adb discovery join error: {e}"))?
}

#[tauri::command]
async fn pair_wireless_adb(
    state: State<'_, AppState>,
    host_port: String,
    pairing_code: String,
) -> Result<String, String> {
    let adb = Arc::clone(&state.adb);
    tauri::async_runtime::spawn_blocking(move || adb.pair_wireless_adb(&host_port, &pairing_code))
        .await
        .map_err(|e| format!("wireless adb pair join error: {e}"))?
}

#[tauri::command]
async fn connect_wireless_adb(
    state: State<'_, AppState>,
    host_port: String,
) -> Result<String, String> {
    let adb = Arc::clone(&state.adb);
    let port = state.session.active_port();
    tauri::async_runtime::spawn_blocking(move || adb.connect_wireless_adb(&host_port, port))
        .await
        .map_err(|e| format!("wireless adb connect join error: {e}"))?
}

#[tauri::command]
fn configure_firewall(state: State<'_, AppState>) -> Result<String, String> {
    let port = state.session.active_port();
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
fn set_mic_route_target(state: State<'_, AppState>, target: String) {
    state.dock.set_mic_route_target(target.clone());
    let mut s = state.settings.lock().expect("settings lock");
    s.mic_route_target = target;
    let _ = save_settings_to(&settings_path(), &s);
}

#[tauri::command]
fn ocr_gallery_item(state: State<'_, AppState>, media_id: String) -> Result<String, String> {
    let path = state
        .gallery
        .best_local_path_for_ocr(&media_id)
        .ok_or_else(|| "No local image cached yet — open or fetch it first.".to_string())?;
    let text = state.platform.ocr_image_file(&path)?;
    if text.trim().is_empty() {
        return Err("No readable text detected in this image.".to_string());
    }
    state.diag.info("OCR", format!("Extracted {} chars from gallery item", text.len()));
    Ok(text)
}

#[tauri::command]
fn ocr_latest_screenshot(state: State<'_, AppState>) -> Result<String, String> {
    let path = state
        .gallery
        .latest_screenshot_path()
        .ok_or_else(|| "No screenshot cached yet.".to_string())?;
    let text = state.platform.ocr_image_file(&path)?;
    if text.trim().is_empty() {
        return Err("No readable text found in screenshot.".to_string());
    }
    state.diag.info("OCR", format!("Extracted {} chars from latest screenshot", text.len()));
    Ok(text)
}

#[tauri::command]
fn run_workspace_scene(state: State<'_, AppState>, scene_json: String) -> Result<(), String> {
    state.dock.run_workspace_scene(&scene_json)
}

#[tauri::command]
fn install_apk_adb(state: State<'_, AppState>, apk_path: String) -> Result<String, String> {
    state.adb.install_apk(None, &apk_path)
}

#[tauri::command]
fn list_phone_apps_adb(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.adb.list_user_packages(None)
}

#[tauri::command]
fn backup_app_apk_adb(state: State<'_, AppState>, package: String) -> Result<String, String> {
    let dest = state.transfer.download_dir().join("APK_Backups");
    state.adb.pull_app_apk(None, &package, &dest)
}

#[tauri::command]
fn show_main_window_cmd(app: AppHandle) {
    hide_flyout_window(&app);
    show_or_recreate_main_window(&app);
}

#[tauri::command]
fn hide_flyout_cmd(app: AppHandle) {
    hide_flyout_window(&app);
}

fn clamp_pip_to_primary(w: &tauri::WebviewWindow) {
    if let Ok(Some(mon)) = w.primary_monitor().or_else(|_| w.current_monitor()) {
        let scale = mon.scale_factor();
        let wa = mon.work_area();
        let pip_w = (270.0 * scale) as i32;
        let pip_h = (480.0 * scale) as i32;
        let margin = (20.0 * scale) as i32;
        let x = wa.position.x + (wa.size.width as i32 - pip_w - margin).max(margin);
        let y = wa.position.y + (wa.size.height as i32 - pip_h - margin).max(margin);
        let _ = w.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }));
    }
}

fn spawn_pip_window_off_main_thread(app: AppHandle, mode: Option<String>) {
    let m = if mode.as_deref() == Some("cam") { "cam" } else { "mirror" };
    if let Some(w) = app.get_webview_window("pip") {
        // Re-clamp onto primary monitor if a secondary display was unplugged
        if let (Ok(cur), Ok(Some(mon))) = (w.outer_position(), w.primary_monitor()) {
            let wa = mon.work_area();
            let outside = cur.x < wa.position.x - 40
                || cur.y < wa.position.y - 40
                || cur.x > wa.position.x + wa.size.width as i32 - 40
                || cur.y > wa.position.y + wa.size.height as i32 - 40;
            if outside {
                clamp_pip_to_primary(&w);
            }
        }
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        if m == "mirror" {
            app.state::<AppState>().dock.request_mirror_idr();
        }
        return;
    }
    let url = format!("index.html?view=pip&pip={m}");
    // CRITICAL (wry#583 / wry#1665): Build WebView2 secondary windows off the Windows UI thread
    // to prevent synchronous main-thread deadlocks (frozen white PiP window).
    std::thread::spawn(move || {
        if let Ok(win) = tauri::WebviewWindowBuilder::new(
            &app,
            "pip",
            tauri::WebviewUrl::App(url.into()),
        )
        .title("BridgerDroid PiP")
        .inner_size(270.0, 480.0)
        .resizable(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .background_color(tauri::webview::Color(9, 9, 11, 255))
        .visible(false)
        .build()
        {
            clamp_pip_to_primary(&win);
            let _ = win.show();
            let _ = win.set_focus();
        }
    });
}

#[tauri::command]
async fn open_pip_window(app: AppHandle, mode: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        spawn_pip_window_off_main_thread(app, mode);
    })
    .await
    .map_err(|e| format!("open_pip_window join: {e}"))
}

#[tauri::command]
fn request_mirror_idr(state: State<'_, AppState>) {
    state.dock.request_mirror_idr();
}

#[tauri::command]
fn hide_pip_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("pip") {
        let _ = w.hide();
    }
    let h = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(120));
        let h2 = h.clone();
        let _ = h.run_on_main_thread(move || {
            if let Some(w) = h2.get_webview_window("pip") {
                if !w.is_visible().unwrap_or(false) {
                    let _ = w.destroy();
                }
            }
        });
    });
}

#[derive(Debug, Clone, Serialize)]
pub struct SelfTestCheck {
    pub name: String,
    pub ok: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SelfTestReport {
    pub checks: Vec<SelfTestCheck>,
    pub redacted_report: String,
}

#[tauri::command]
async fn run_system_self_test(state: State<'_, AppState>) -> Result<SelfTestReport, String> {
    let mut conn = state.session.snapshot();
    if conn.connected
        && conn.transport == "USB ADB"
        && state.adb.active_devices_are_wireless_only()
    {
        conn.transport = "ADB Wi-Fi".to_string();
    }
    let ping_res = if conn.connected {
        state.session.send_ping_now().await.map(|ms| format!("{ms} ms RTT"))
    } else {
        Err("No phone connected".to_string())
    };
    let port = state.settings.lock().expect("settings lock").listen_port;
    let fw = state.platform.check_firewall(port);
    let vcam = state.platform.vcam_status();
    let waveout = state.platform.list_waveout_devices();
    let has_vb = waveout.iter().any(|d| {
        let l = d.to_lowercase();
        l.contains("cable input") || l.contains("vb-audio") || l.contains("voicemeeter")
    });
    let ram = state.platform.process_ram_mb();
    let fp_short: String = state.identity.spki_sha256.chars().take(12).collect();
    let os_name = state.platform.platform_name();

    let mut checks = vec![
        SelfTestCheck {
            name: "Session Link & Latency".to_string(),
            ok: ping_res.is_ok(),
            detail: match ping_res {
                Ok(ms) => format!("{} · {}", conn.transport, ms),
                Err(e) => e,
            },
        },
        SelfTestCheck {
            name: "TLS 1.3 Pinned Identity".to_string(),
            ok: !fp_short.is_empty(),
            detail: format!("ECDSA P-256 ({fp_short}…)"),
        },
    ];

    if os_name == "windows" {
        checks.push(SelfTestCheck {
            name: "Windows Firewall (Private LAN)".to_string(),
            ok: fw.private_rule_present,
            detail: if fw.private_rule_present { format!("Port {port} allowed") } else { "Missing Private-LAN rule".to_string() },
        });
        checks.push(SelfTestCheck {
            name: "Virtual Camera DLL".to_string(),
            ok: vcam.dll_built && vcam.dll_registered,
            detail: if vcam.dll_registered { "COM registered".to_string() } else if vcam.dll_built { "Built (not registered)".to_string() } else { "Missing DLL".to_string() },
        });
        checks.push(SelfTestCheck {
            name: "Virtual Mic (VB-Cable)".to_string(),
            ok: has_vb,
            detail: if has_vb { "Detected CABLE Input".to_string() } else { "Not installed (1-click in Mirror & Cam)".to_string() },
        });
        checks.push(SelfTestCheck {
            name: "Idle Memory Footprint".to_string(),
            ok: ram < 60.0,
            detail: format!("{ram:.1} MB working set"),
        });
    } else if os_name == "linux" {
        checks.push(SelfTestCheck {
            name: "Linux Firewall (LAN Port)".to_string(),
            ok: fw.private_rule_present,
            detail: fw.details,
        });
        let has_appsink = std::process::Command::new("sh")
            .args(["-c", "command -v gst-inspect-1.0 >/dev/null 2>&1 && gst-inspect-1.0 appsink >/dev/null 2>&1"])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        let has_h264 = std::process::Command::new("sh")
            .args(["-c", "command -v gst-inspect-1.0 >/dev/null 2>&1 && (gst-inspect-1.0 avdec_h264 >/dev/null 2>&1 || gst-inspect-1.0 openh264dec >/dev/null 2>&1 || gst-inspect-1.0 vah264dec >/dev/null 2>&1 || gst-inspect-1.0 nvh264dec >/dev/null 2>&1)"])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        checks.push(SelfTestCheck {
            name: "GStreamer H.264 / Mirroring".to_string(),
            ok: has_appsink && has_h264,
            detail: if has_appsink && has_h264 {
                "appsink + H.264 decoder detected".to_string()
            } else {
                "Missing gst-plugins-base/libav (Arch: sudo pacman -S gst-plugins-base gst-plugins-good gst-plugins-bad gst-libav · Debian/Ubuntu: sudo apt install gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav)".to_string()
            },
        });
        let has_audio = std::process::Command::new("sh")
            .args(["-c", "command -v pactl >/dev/null 2>&1 || command -v wpctl >/dev/null 2>&1"])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        checks.push(SelfTestCheck {
            name: "Linux Audio (PipeWire / PulseAudio)".to_string(),
            ok: has_audio,
            detail: if has_audio { "PipeWire / PulseAudio CLI detected".to_string() } else { "Install pipewire-pulse / pulseaudio-utils for mixer".to_string() },
        });
        checks.push(SelfTestCheck {
            name: "Memory Footprint (WebKitGTK UI)".to_string(),
            ok: ram < 240.0,
            detail: format!("{ram:.1} MB working set"),
        });
    } else {
        checks.push(SelfTestCheck {
            name: "Local Network Firewall".to_string(),
            ok: fw.private_rule_present,
            detail: fw.details,
        });
        checks.push(SelfTestCheck {
            name: "Memory Footprint".to_string(),
            ok: ram < 180.0,
            detail: format!("{ram:.1} MB working set"),
        });
    }

    let redacted_lines: Vec<String> = std::iter::once(format!(
        "BridgerDroid v{} | OS: {} | Port: {}",
        env!("CARGO_PKG_VERSION"),
        os_name,
        port
    ))
    .chain(checks.iter().map(|c| format!("[{}] {} — {}", if c.ok { "OK" } else { "WARN" }, c.name, c.detail)))
    .collect();

    Ok(SelfTestReport {
        checks,
        redacted_report: redacted_lines.join("\n"),
    })
}

#[tauri::command]
fn send_test_notification(state: State<'_, AppState>, style: Option<String>) {
    state.notifications.send_test_toast(style);
}

#[tauri::command]
fn paste_stack_next(state: State<'_, AppState>) -> Result<String, String> {
    let text = state
        .clipboard
        .next_paste_stack_item()
        .ok_or_else(|| "Clipboard history has no text items to cycle.".to_string())?;
    state.platform.send_unicode_text(&text)?;
    state.diag.info("PasteStack", "Typed next Paste Stack item into active field");
    Ok(text)
}

#[tauri::command]
fn capture_and_send_screenshot(state: State<'_, AppState>) -> Result<String, String> {
    let path = state.platform.capture_screenshot_png()?;
    let tid = state.transfer.send_file_to_phone(&path)?;
    state.platform.show_native_toast("Screenshot Sent to Phone", "Saved in your phone's Downloads/BridgerDroid");
    state.diag.info("ReverseShot", format!("Captured and queued screenshot ({tid})"));
    Ok(path)
}

#[tauri::command]
fn get_game_mode_status(state: State<'_, AppState>) -> bool {
    state.game_mode_active.load(std::sync::atomic::Ordering::Relaxed)
}

#[tauri::command]
fn download_and_install_update(
    state: State<'_, AppState>,
    installer_url: String,
    checksums_url: Option<String>,
) -> Result<String, String> {
    if !installer_url.starts_with("https://github.com/SenseGamein1/BridgerDroid/") {
        return Err("Refusing to download installer from untrusted URL.".to_string());
    }
    let tmp_dir = std::env::temp_dir().join("BridgerDroid").join("updates");
    let _ = std::fs::create_dir_all(&tmp_dir);
    let fname = installer_url
        .rsplit('/')
        .next()
        .unwrap_or("BridgerDroid_setup.exe");
    let safe_fname: String = fname
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '_' || *c == '-')
        .collect();
    let dst = tmp_dir.join(&safe_fname);

    // Download installer via curl.exe (built into Windows 10/11 — zero extra TLS crates)
    let mut dl = std::process::Command::new("curl.exe");
    dl.args(["-fsSL", "--max-time", "120", "-o", &dst.to_string_lossy(), &installer_url]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        dl.creation_flags(0x0800_0000);
    }
    let status = dl.status().map_err(|e| format!("download failed: {e}"))?;
    if !status.success() || !dst.exists() {
        return Err("Installer download failed.".to_string());
    }

    // Strict SHA-256 verification against release SHA256SUMS.txt
    if let Some(cs_url) = checksums_url.filter(|u| u.starts_with("https://github.com/SenseGamein1/BridgerDroid/")) {
        let mut cs_cmd = std::process::Command::new("curl.exe");
        cs_cmd.args(["-fsSL", "--max-time", "20", &cs_url]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cs_cmd.creation_flags(0x0800_0000);
        }
        let cs_out = cs_cmd.output().map_err(|e| format!("checksum fetch failed: {e}"))?;
        if !cs_out.status.success() {
            let _ = std::fs::remove_file(&dst);
            return Err("Could not fetch SHA256SUMS.txt — aborted update for safety.".to_string());
        }
        let expected_opt = String::from_utf8_lossy(&cs_out.stdout)
            .lines()
            .find_map(|line| {
                let mut parts = line.split_whitespace();
                let hash = parts.next()?;
                let name = parts.next()?;
                if name.eq_ignore_ascii_case(&safe_fname) {
                    Some(hash.to_lowercase())
                } else {
                    None
                }
            });
        let Some(expected) = expected_opt else {
            let _ = std::fs::remove_file(&dst);
            return Err(format!("No SHA-256 entry found for {safe_fname} — aborted update."));
        };
        let actual = modules::transfer::file_sha256_hex(&dst)?;
        if !actual.eq_ignore_ascii_case(&expected) {
            let _ = std::fs::remove_file(&dst);
            return Err("SHA-256 verification FAILED — deleted downloaded file!".to_string());
        }
        state.diag.info("Updater", format!("Verified SHA-256 for {safe_fname}: {actual}"));
    } else {
        let _ = std::fs::remove_file(&dst);
        return Err("Release missing SHA256SUMS.txt — download manually from GitHub Releases.".to_string());
    }

    // Launch verified installer cleanly
    let mut launch = std::process::Command::new(&dst);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        launch.creation_flags(0x0800_0000);
    }
    launch.spawn().map_err(|e| format!("launch installer failed: {e}"))?;
    Ok(format!("Verified SHA-256 and launched {safe_fname}"))
}

#[tauri::command]
fn set_mic_noise_suppress(state: State<'_, AppState>, enabled: bool) {
    state.dock.set_mic_noise_suppress(enabled);
    let mut s = state.settings.lock().expect("settings lock");
    s.mic_noise_suppress = enabled;
    let _ = save_settings_to(&settings_path(), &s);
}

#[tauri::command]
fn set_audio_relay(state: State<'_, AppState>, start: bool, sample_rate: Option<u32>) -> Result<(), String> {
    state.dock.set_audio_relay(start, sample_rate.unwrap_or(48000))
}

#[tauri::command]
fn get_vcam_status(state: State<'_, AppState>) -> platform::VcamStatusDto {
    state.platform.vcam_status()
}

#[tauri::command]
async fn register_vcam_dll(state: State<'_, AppState>) -> Result<String, String> {
    let platform = Arc::clone(&state.platform);
    tauri::async_runtime::spawn_blocking(move || platform.register_vcam_dll())
        .await
        .map_err(|e| format!("register vcam join: {e}"))?
}

#[tauri::command]
fn export_deck_file(state: State<'_, AppState>, page_id: Option<String>) -> Result<String, String> {
    let json = state.dock.export_deck_json(page_id.as_deref())?;
    let default_name = match page_id.as_deref() {
        Some(id) => format!("{id}.bdeck"),
        None => "bridgerdroid-decks.bdeck".to_string(),
    };
    let Some(path) = state
        .platform
        .save_file_dialog(&default_name, "BridgerDroid Deck (*.bdeck)", "bdeck")
    else {
        return Err("Export cancelled".to_string());
    };
    std::fs::write(&path, json).map_err(|e| format!("write .bdeck: {e}"))?;
    state.diag.info("Dock", format!("Exported deck -> {path}"));
    Ok(path)
}

#[tauri::command]
fn import_deck_file(_state: State<'_, AppState>) -> Result<DockConfig, String> {
    Err("Direct deck import disabled for security — use preview_deck_file and approve commands first.".to_string())
}

#[derive(Debug, Clone, Serialize)]
struct DeckPreviewItem {
    page_name: String,
    tile_label: String,
    action_kind: String,
    payload: String,
    risky: bool,
}

#[derive(Debug, Clone, Serialize)]
struct DeckImportPreview {
    path: String,
    raw_json: String,
    page_count: usize,
    tile_count: usize,
    risky_count: usize,
    items: Vec<DeckPreviewItem>,
}

#[tauri::command]
fn preview_deck_file(state: State<'_, AppState>) -> Result<Option<DeckImportPreview>, String> {
    let Some(path) = state
        .platform
        .open_file_dialog("BridgerDroid Deck (*.bdeck)", "bdeck")
    else {
        return Ok(None);
    };
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("read .bdeck: {e}"))?;
    let pages: Vec<modules::dock::DockPage>;
    let whitelisted_cmds: Vec<modules::dock::WhitelistedCommand>;
    if let Ok(bundle) = serde_json::from_str::<modules::dock::DeckBundle>(&raw) {
        pages = bundle.pages;
        whitelisted_cmds = bundle.whitelisted_commands;
    } else if let Ok(full) = serde_json::from_str::<modules::dock::DockConfig>(&raw) {
        pages = full.pages;
        whitelisted_cmds = full.whitelisted_commands;
    } else if let Ok(single) = serde_json::from_str::<modules::dock::DockPage>(&raw) {
        pages = vec![single];
        whitelisted_cmds = Vec::new();
    } else {
        return Err("Invalid .bdeck file format".to_string());
    }
    if pages.is_empty() {
        return Err("Deck file contains no pages".to_string());
    }
    let mut items = Vec::new();
    let mut risky_count = 0usize;
    for c in &whitelisted_cmds {
        risky_count += 1;
        items.push(DeckPreviewItem {
            page_name: "Executable Command".to_string(),
            tile_label: c.label.clone(),
            action_kind: "shell_command".to_string(),
            payload: c.command.clone(),
            risky: true,
        });
    }
    for p in &pages {
        for t in &p.tiles {
            let kind_l = t.action_kind.to_lowercase();
            let risky = matches!(kind_l.as_str(), "command" | "power" | "termux" | "shell");
            if risky {
                risky_count += 1;
            }
            items.push(DeckPreviewItem {
                page_name: p.name.clone(),
                tile_label: t.label.clone(),
                action_kind: t.action_kind.clone(),
                payload: t.payload.clone(),
                risky,
            });
        }
    }
    Ok(Some(DeckImportPreview {
        path,
        raw_json: raw,
        page_count: pages.len(),
        tile_count: items.len(),
        risky_count,
        items,
    }))
}

#[tauri::command]
fn import_deck_json_confirmed(
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<modules::dock::DockConfig, String> {
    let cfg = state.dock.import_deck_json(&raw_json)?;
    state.diag.info("Dock", "Imported user-approved .bdeck bundle");
    Ok(cfg)
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
struct PortableProfileBundle {
    format: String,
    schema_version: u32,
    exported_at: String,
    app_version: String,
    settings: AppSettings,
    dock: modules::dock::DockConfig,
    notification_prefs: NotificationPrefs,
    scratchpad: ScratchpadState,
}

#[tauri::command]
fn export_profile_file(state: State<'_, AppState>) -> Result<String, String> {
    let Some(path) = state.platform.save_file_dialog(
        "bridgerdroid-profile.bprofile",
        "BridgerDroid Profile (*.bprofile)",
        "bprofile",
    ) else {
        return Ok(String::new());
    };
    let settings = state.settings.lock().expect("settings lock").clone();
    let dock = state.dock.snapshot().dock;
    let notification_prefs = state.notifications.snapshot().prefs;
    let scratchpad = load_scratchpad_disk();
    let bundle = PortableProfileBundle {
        format: "bridgerdroid.profile".to_string(),
        schema_version: core::config::CURRENT_SCHEMA_VERSION,
        exported_at: chrono::Utc::now().to_rfc3339(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        settings,
        dock,
        notification_prefs,
        scratchpad,
    };
    let json = serde_json::to_string_pretty(&bundle)
        .map_err(|e| format!("serialize .bprofile: {e}"))?;
    core::config::atomic_write_string(std::path::Path::new(&path), &json)?;
    state.diag.info(
        "Profile",
        format!("Exported portable .bprofile (keys/tokens excluded) -> {path}"),
    );
    Ok(path)
}

#[tauri::command]
fn import_profile_file(state: State<'_, AppState>) -> Result<String, String> {
    let Some(path) = state
        .platform
        .open_file_dialog("BridgerDroid Profile (*.bprofile)", "bprofile")
    else {
        return Ok(String::new());
    };
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("read .bprofile: {e}"))?;
    let bundle: PortableProfileBundle =
        serde_json::from_str(&raw).map_err(|e| format!("Invalid .bprofile file: {e}"))?;
    if bundle.format != "bridgerdroid.profile" {
        return Err("File is not a valid BridgerDroid .bprofile archive".to_string());
    }
    let migrated = core::config::migrate_settings(bundle.settings);
    save_settings_to(&settings_path(), &migrated)?;
    let _ = state.platform.set_launch_on_startup(migrated.launch_on_startup);
    state.clipboard.update_preferences(&migrated);
    state.transfer.update_file_prefs(
        migrated.file_auto_accept_trusted,
        migrated.file_open_folder_on_receive,
    );
    state.sharedrop.set_require_approval(migrated.sharedrop_require_approval);
    state.dock.set_mic_noise_suppress(migrated.mic_noise_suppress);
    state.dock.set_mic_route_target(migrated.mic_route_target.clone());
    *state.settings.lock().unwrap_or_else(|e| e.into_inner()) = migrated;
    // Security: NEVER silently import executable whitelisted_commands from an unreviewed .bprofile archive.
    let mut safe_dock = bundle.dock;
    let existing_cmds = state.dock.snapshot().dock.whitelisted_commands;
    safe_dock.whitelisted_commands = existing_cmds;
    state.dock.save_dock_config(safe_dock)?;
    state.notifications.update_prefs(bundle.notification_prefs);
    save_scratchpad_disk(&bundle.scratchpad);
    state
        .diag
        .info("Profile", format!("Imported portable .bprofile <- {path}"));
    Ok(path)
}

#[tauri::command]
fn set_meeting_mode(state: State<'_, AppState>, enabled: bool) -> Result<bool, String> {
    let mut prefs = state.notifications.snapshot().prefs;
    prefs.ultra_privacy_mode = enabled;
    prefs.dnd_enabled = enabled;
    prefs.privacy_hide_logo = enabled;
    prefs.privacy_hide_body_in_toasts = enabled;
    state.notifications.update_prefs(prefs);
    state.diag.info(
        "MeetingMode",
        if enabled {
            "Meeting Mode ON (Ultra-Private Toasts + DND Sync)"
        } else {
            "Meeting Mode OFF"
        },
    );
    Ok(enabled)
}

#[tauri::command]
fn trigger_termux_command(
    state: State<'_, AppState>,
    script_path: String,
    arguments: Option<String>,
    label: Option<String>,
    background: Option<bool>,
) -> Result<(), String> {
    state.dock.send_termux_command(
        script_path,
        arguments.unwrap_or_default(),
        label.unwrap_or_else(|| "Termux Command".to_string()),
        background.unwrap_or(true),
    )
}

#[tauri::command]
fn save_gallery_original(
    state: State<'_, AppState>,
    media_id: String,
    ask_path: Option<bool>,
) -> Result<String, String> {
    let Some(src) = state.gallery.staged_path(&media_id) else {
        let _ = state.gallery.request_fetch_full_dedup(media_id)?;
        return Err("Fetching 100% uncompressed original from phone — try saving again in a moment.".to_string());
    };
    let src_pb = std::path::PathBuf::from(&src);
    let fname = src_pb
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| format!("{media_id}.bin"));
    let (convert, ask_default) = state
        .settings
        .lock()
        .map(|s| (s.convert_heic_webp, s.gallery_ask_save_path))
        .unwrap_or((false, false));
    let ext = src_pb
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let convert_webp = convert && ext == "webp";
    let suggested_name = if convert_webp {
        src_pb
            .file_stem()
            .map(|s| format!("{}.png", s.to_string_lossy()))
            .unwrap_or_else(|| format!("{media_id}.png"))
    } else {
        fname
    };

    let dst = if ask_path.unwrap_or(ask_default) {
        let save_ext = if convert_webp {
            "png"
        } else if ext.is_empty() {
            "*"
        } else {
            ext.as_str()
        };
        let label = if convert_webp {
            "PNG Image"
        } else {
            "Original Media File"
        };
        let Some(chosen) = state.platform.save_file_dialog(&suggested_name, label, save_ext) else {
            return Ok(String::new());
        };
        std::path::PathBuf::from(chosen)
    } else {
        state.transfer.download_dir().join(&suggested_name)
    };

    if let Some(parent) = dst.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if convert_webp {
        let img = image::open(&src_pb).map_err(|e| format!("decode webp: {e}"))?;
        img.save(&dst).map_err(|e| format!("save png: {e}"))?;
        state.diag.info("Gallery", format!("Converted WebP -> PNG: {}", dst.display()));
    } else {
        std::fs::copy(&src_pb, &dst).map_err(|e| format!("copy original: {e}"))?;
        state.diag.info("Gallery", format!("Saved uncompressed original -> {}", dst.display()));
    }
    Ok(dst.to_string_lossy().to_string())
}

#[tauri::command]
fn gallery_prefetch_full(state: State<'_, AppState>, media_id: String) -> bool {
    if state.gallery.staged_path(&media_id).is_some() {
        return true;
    }
    let _ = state.gallery.request_fetch_full_dedup(media_id);
    false
}

#[tauri::command]
async fn gallery_start_native_drag(
    app: AppHandle,
    state: State<'_, AppState>,
    media_id: String,
) -> Result<String, String> {
    if let Some(path) = state.gallery.staged_path(&media_id) {
        let platform = Arc::clone(&state.platform);
        let diag = Arc::clone(&state.diag);
        let path_for_drag = path.clone();
        #[cfg(windows)]
        let hwnd_raw: isize = app
            .get_webview_window("main")
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as isize)
            .unwrap_or(0);
        #[cfg(not(windows))]
        let hwnd_raw: isize = 0;

        let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
        app.run_on_main_thread(move || {
            let res = platform.start_native_file_drag_with_hwnd(hwnd_raw, &path_for_drag);
            let _ = tx.send(res);
        })
        .map_err(|e| format!("Failed to dispatch native drag to UI thread: {e}"))?;

        rx.await
            .map_err(|_| "Native drag task dropped unexpectedly".to_string())??;
        diag.info("Gallery", format!("Started native full-res drag -> {path}"));
        return Ok(path);
    }
    let started = state.gallery.request_fetch_full_dedup(media_id)?;
    if started {
        Err("Fetching 100% uncompressed original — drag again in a moment.".to_string())
    } else {
        Err("Already fetching 100% uncompressed original — please wait a moment.".to_string())
    }
}

#[derive(Debug, Clone, Serialize, serde::Deserialize, Default)]
struct ScratchpadState {
    content: String,
    revision: u64,
    updated_unix_ms: i64,
    snippets: Vec<String>,
}

fn scratchpad_path() -> std::path::PathBuf {
    core::config::app_data_dir().join("scratchpad.json")
}

fn load_scratchpad_disk() -> ScratchpadState {
    core::config::read_string_with_bak(&scratchpad_path())
        .and_then(|s| serde_json::from_str::<ScratchpadState>(&s).ok())
        .unwrap_or_default()
}

fn save_scratchpad_disk(st: &ScratchpadState) {
    if let Ok(json) = serde_json::to_string_pretty(st) {
        let _ = core::config::atomic_write_string(&scratchpad_path(), &json);
    }
}

#[tauri::command]
fn get_scratchpad() -> ScratchpadState {
    load_scratchpad_disk()
}

#[tauri::command]
fn save_scratchpad(state: State<'_, AppState>, content: String, snippets: Option<Vec<String>>) -> ScratchpadState {
    let mut sp = load_scratchpad_disk();
    sp.content = content.clone();
    sp.revision += 1;
    sp.updated_unix_ms = chrono::Utc::now().timestamp_millis();
    if let Some(snips) = snippets {
        sp.snippets = snips;
    }
    save_scratchpad_disk(&sp);
    let _ = state.session.send_payload_blocking(proto::v1::envelope::Payload::ScratchpadSync(
        proto::v1::ScratchpadSync {
            content,
            revision: sp.revision,
            updated_unix_ms: sp.updated_unix_ms,
            source_device_id: state.identity.device_id.clone(),
        },
    ));
    sp
}

#[tauri::command]
fn set_device_friendly_name(
    state: State<'_, AppState>,
    device_id: String,
    name: String,
) -> Result<(), String> {
    let mut s = state.settings.lock().expect("settings lock");
    let clean = name.trim().to_string();
    if clean.is_empty() {
        s.device_friendly_names.remove(&device_id);
    } else {
        s.device_friendly_names.insert(device_id, clean);
    }
    save_settings_to(&settings_path(), &s)?;
    Ok(())
}

#[tauri::command]
fn set_wireless_headset_mode(state: State<'_, AppState>, start: bool) -> Result<(), String> {
    let echo_guard = state
        .settings
        .lock()
        .map(|s| s.wireless_headset_echo_guard)
        .unwrap_or(true);
    state.dock.set_audio_relay(start, 48000)?;
    state.dock.control_mic(start, 48000, if echo_guard { 0.9 } else { 1.1 }, false)?;
    if echo_guard && start {
        state.dock.set_mic_noise_suppress(true);
    }
    state.diag.info(
        "Headset",
        if start {
            "Wireless Headset Mode ON (AudioRelay + RNNoise Mic)"
        } else {
            "Wireless Headset Mode OFF"
        },
    );
    Ok(())
}

#[tauri::command]
fn launch_phone_app_window(
    app: AppHandle,
    state: State<'_, AppState>,
    package_name: String,
) -> Result<String, String> {
    let pkg = package_name.trim().to_string();
    if !core::adb::is_valid_android_package(&pkg) {
        return Err("Enter a valid Android package name (e.g. com.whatsapp)".to_string());
    }
    let adb_devs = state.adb.devices_snapshot();
    let mode = if let (Some(dev), Some(adb_bin)) = (adb_devs.first(), state.adb.adb_path.as_ref()) {
        let mut cmd = std::process::Command::new(adb_bin);
        cmd.args(["-s", &dev.serial, "shell", "monkey", "-p", &pkg, "-c", "android.intent.category.LAUNCHER", "1"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let _ = cmd.output();
        "adb_launch_pip"
    } else {
        let _ = state.session.send_payload_blocking(proto::v1::envelope::Payload::AppLaunchReq(
            proto::v1::AppLaunchRequest {
                package_name: pkg.clone(),
                virtual_display: false,
                width: 540,
                height: 960,
            },
        ));
        "pip_fallback"
    };
    let _ = state.dock.control_mirror(true, 540, 30, 2_000_000, false, true, None);
    spawn_pip_window_off_main_thread(app, Some("mirror".to_string()));
    Ok(format!("Launched {pkg} ({mode}) — accept screen capture on phone if prompted."))
}

#[tauri::command]
fn toggle_multi_control(app: AppHandle, state: State<'_, AppState>, enabled: Option<bool>) -> bool {
    let next = match enabled {
        Some(v) => {
            state
                .multi_control_active
                .store(v, std::sync::atomic::Ordering::Relaxed);
            v
        }
        None => !state
            .multi_control_active
            .fetch_xor(true, std::sync::atomic::Ordering::Relaxed),
    };
    if !next {
        state.platform.release_stuck_modifiers();
    }
    let side = state
        .settings
        .lock()
        .map(|s| s.multi_control_edge_side.clone())
        .unwrap_or_else(|_| "right".to_string());
    let _ = app.emit("bridgerdroid-edge-active", serde_json::json!({ "active": next, "side": side }));
    state.diag.info(
        "MultiControl",
        if next {
            "Multi Control ACTIVE (Ctrl+Alt+P to exit)"
        } else {
            "Multi Control OFF"
        },
    );
    next
}

#[tauri::command]
fn get_phone_screen_size(state: State<'_, AppState>) -> Option<(u32, u32)> {
    state.adb.get_screen_size(None)
}

#[tauri::command]
fn get_pc_screen_status(state: State<'_, AppState>) -> PcScreenStatus {
    state.pc_screen.status()
}

#[tauri::command]
fn start_pc_screen(
    state: State<'_, AppState>,
    max_width: Option<u32>,
    fps: Option<u32>,
    quality: Option<u8>,
    allow_touch_input: Option<bool>,
    beam_to_phone: Option<bool>,
) -> Result<PcScreenStatus, String> {
    let st = state.pc_screen.start(
        DEFAULT_PC_SCREEN_PORT,
        max_width.unwrap_or(1280),
        fps.unwrap_or(15),
        quality.unwrap_or(72),
        allow_touch_input.unwrap_or(true),
    )?;
    // Try setting up adb reverse for 53326 if USB/wireless ADB is attached
    if let Some(adb) = state.adb.adb_path.as_ref() {
        if let Some(dev) = state.adb.devices_snapshot().into_iter().find(|d| d.state == "device") {
            let mut cmd = std::process::Command::new(adb);
            cmd.args(["-s", &dev.serial, "reverse", &format!("tcp:{DEFAULT_PC_SCREEN_PORT}"), &format!("tcp:{DEFAULT_PC_SCREEN_PORT}")]);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000);
            }
            let _ = cmd.output();
        }
    }
    if beam_to_phone.unwrap_or(false) {
        let is_usb = state.session.snapshot().transport.to_uppercase().contains("USB");
        let target_url = if is_usb {
            st.usb_url.clone().or_else(|| st.url.clone())
        } else {
            st.url.clone()
        };
        if let Some(url) = target_url {
            let _ = state.session.send_payload_blocking(
                proto::v1::envelope::Payload::TabHandoff(proto::v1::TabHandoff {
                    url,
                    title: "BridgerDroid PC Second Screen".to_string(),
                    open_immediately: true,
                }),
            );
        }
    }
    Ok(st)
}

#[tauri::command]
fn stop_pc_screen(state: State<'_, AppState>) {
    state.pc_screen.stop();
}

#[tauri::command]
fn approve_transfer(state: State<'_, AppState>, transfer_id: String) -> Result<(), String> {
    state.transfer.approve_transfer(&transfer_id)
}

#[tauri::command]
fn reject_transfer(state: State<'_, AppState>, transfer_id: String) -> Result<(), String> {
    state.transfer.reject_transfer(&transfer_id)
}

#[tauri::command]
fn set_sharedrop_require_approval(state: State<'_, AppState>, required: bool) {
    state.sharedrop.set_require_approval(required);
    let mut s = state.settings.lock().expect("settings lock");
    s.sharedrop_require_approval = required;
    let _ = save_settings_to(&settings_path(), &s);
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn multi_control_adb_input(
    state: State<'_, AppState>,
    kind: String,
    x: Option<i32>,
    y: Option<i32>,
    x2: Option<i32>,
    y2: Option<i32>,
    text: Option<String>,
    keycode: Option<u32>,
) -> Result<(), String> {
    let normalized_kind = match kind.as_str() {
        "tap" | "long_press" | "swipe" | "pinch" | "key" | "keyevent" | "text" => kind,
        other => return Err(format!("Unsupported remote input kind: {other}")),
    };
    let xi = x.unwrap_or(0);
    let yi = y.unwrap_or(0);
    let x2i = x2.unwrap_or(0);
    let y2i = y2.unwrap_or(0);
    let txt = text.unwrap_or_default();
    let kc = keycode.unwrap_or(0);
    let adb = Arc::clone(&state.adb);
    let session = Arc::clone(&state.session);
    let clipboard = Arc::clone(&state.clipboard);

    tokio::task::spawn_blocking(move || {
        // Non-ASCII text via ADB: push to phone clipboard then inject KEYCODE_PASTE (279)
        if normalized_kind == "text"
            && !txt.is_empty()
            && !txt.is_ascii()
            && session.snapshot().connected
        {
            let _ = clipboard.push_text_to_phone(txt.clone(), false);
            if adb.inject_input(None, "keyevent", 0, 0, 0, 0, "", 279).is_ok() {
                return Ok(());
            }
        }

        // Pinch gestures require Android Accessibility multi-stroke dispatch; route over session first
        let try_adb = normalized_kind != "pinch";
        let adb_res = if try_adb {
            adb.inject_input(None, &normalized_kind, xi, yi, x2i, y2i, &txt, kc)
        } else {
            Err("Pinch uses Accessibility multi-touch".to_string())
        };

        match adb_res {
            Ok(()) => Ok(()),
            Err(adb_err) => {
                if !session.snapshot().connected {
                    return Err(format!("Phone not connected (ADB: {adb_err})"));
                }
                if normalized_kind == "text" {
                    return Err("Typing text requires USB or Wireless ADB debugging. Tap, long-press, swipe, pinch, and Back/Home/Recents work wirelessly with Accessibility.".to_string());
                }
                let wire_kind = if normalized_kind == "key" { "keyevent" } else { normalized_kind.as_str() };
                let payload = serde_json::json!({
                    "kind": wire_kind,
                    "x": xi,
                    "y": yi,
                    "x2": x2i,
                    "y2": y2i,
                    "text": txt,
                    "keycode": kc,
                })
                .to_string();
                session
                    .send_payload_blocking(crate::proto::v1::envelope::Payload::LinkNotice(
                        crate::proto::v1::LinkNotice {
                            kind: "remote_input".to_string(),
                            title: String::new(),
                            body: payload,
                        },
                    ))
                    .map_err(|e| format!("ADB unavailable ({adb_err}); wireless send failed: {e}"))
            }
        }
    })
    .await
    .map_err(|e| format!("Remote input task failed: {e}"))?
}

#[tauri::command]
fn cancel_auto_lock(state: State<'_, AppState>) {
    *state.auto_lock_deadline.lock().expect("autolock lock") = None;
    state.diag.info("AutoLock", "Walk-away auto-lock cancelled by user");
}

const COMMUNITY_HUB_URL: &str = "https://bridgerbase.sensegamein.workers.dev";
const GITHUB_LATEST_API: &str = "https://api.github.com/repos/SenseGamein1/BridgerDroid/releases/latest";

fn hub_preview_url(settings: &AppSettings) -> String {
    if !settings.auto_update_check {
        return "Disabled — 0 bytes sent".to_string();
    }
    if !settings.telemetry_checkin_enabled {
        return GITHUB_LATEST_API.to_string();
    }
    let plat = if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "win11"
    };
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
    let ping = if settings.last_checkin_day != today { 1 } else { 0 };
    let first = if ping == 1 && !settings.first_checkin_done { 1 } else { 0 };
    format!(
        "{COMMUNITY_HUB_URL}/v1/check?platform={plat}&v={}&ping={ping}&first={first}",
        env!("CARGO_PKG_VERSION")
    )
}

fn fetch_json_via_curl(url: &str) -> Result<String, String> {
    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let mut cmd = std::process::Command::new(curl_bin);
    cmd.args([
        "-fsSL",
        "--max-time",
        "8",
        "-H",
        &format!("User-Agent: BridgerDroid-Desktop/{}", env!("CARGO_PKG_VERSION")),
        url,
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let o = cmd.output().map_err(|e| format!("Could not invoke curl: {e}"))?;
    if !o.status.success() {
        return Err(format!("HTTP check exited {}", o.status));
    }
    Ok(String::from_utf8_lossy(&o.stdout).to_string())
}

fn os_telemetry_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "win11"
    }
}

fn redact_diag_text(raw: &str) -> String {
    core::diagnostics::redact_pii(raw)
}

#[tauri::command]
fn get_update_check_preview_url(state: State<'_, AppState>) -> String {
    let s = state.settings.lock().expect("settings lock").clone();
    hub_preview_url(&s)
}

#[tauri::command]
async fn submit_feedback_to_hub(
    app: AppHandle,
    category: String,
    message: String,
    contact: Option<String>,
    include_diag: bool,
) -> Result<i64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let cat = match category.trim().to_ascii_lowercase().as_str() {
            "crash" | "bug" | "feature" | "help" | "praise" => category.trim().to_ascii_lowercase(),
            _ => "bug".to_string(),
        };
        let msg = message.trim();
        if msg.is_empty() {
            return Err("Please enter a short description.".to_string());
        }
        let tok_path = core::config::app_data_dir().join("hub_token.txt");
        let tok = core::config::read_string_with_bak(&tok_path)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                let t = uuid::Uuid::new_v4().to_string();
                let _ = core::config::atomic_write_string(&tok_path, &t);
                t
            });
        let crash_log = if include_diag {
            let conn = state.session.snapshot();
            let fw = state.cached_firewall.lock().unwrap_or_else(|e| e.into_inner()).clone();
            let raw = format!(
                "BridgerDroid v{} | OS: {} | RAM: {:.1} MB | Transport: {} | Connected: {} | Firewall: {}",
                env!("CARGO_PKG_VERSION"),
                state.platform.platform_name(),
                state.platform.process_ram_mb(),
                conn.transport,
                conn.connected,
                fw.private_rule_present
            );
            redact_diag_text(&raw)
        } else {
            String::new()
        };
        let payload = serde_json::json!({
            "category": cat,
            "message": msg.chars().take(12000).collect::<String>(),
            "device_model": "",
            "android_ver": "",
            "windows_ver": format!("{} ({})", state.platform.platform_name(), env!("CARGO_PKG_VERSION")),
            "contact": contact.unwrap_or_default().trim().chars().take(200).collect::<String>(),
            "crash_log": crash_log,
            "source": os_telemetry_platform()
        });
        let json_bytes = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
        let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
        let mut cmd = std::process::Command::new(curl_bin);
        cmd.args([
            "-sS",
            "--max-time",
            "10",
            "-X",
            "POST",
            "-H",
            "Content-Type: application/json",
            "-H",
            &format!("X-Session-Token: {tok}"),
            "-H",
            &format!("User-Agent: BridgerDroid-Desktop/{}", env!("CARGO_PKG_VERSION")),
            "--data-binary",
            "@-",
            "-w",
            "\n%{http_code}",
            &format!("{COMMUNITY_HUB_URL}/v1/feedback"),
        ]);
        cmd.stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let mut child = cmd.spawn().map_err(|e| format!("Failed to launch curl: {e}"))?;
        if let Some(mut stdin) = child.stdin.take() {
            use std::io::Write;
            let _ = stdin.write_all(&json_bytes);
        }
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        let text = String::from_utf8_lossy(&out.stdout).to_string();
        let (body, code_str) = text.rsplit_once('\n').unwrap_or((&text, "0"));
        let code: u16 = code_str.trim().parse().unwrap_or(0);
        if !(200..300).contains(&code) {
            let err_msg = serde_json::from_str::<serde_json::Value>(body)
                .ok()
                .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(|s| s.to_string()))
                .unwrap_or_else(|| format!("Submission failed (HTTP {code})"));
            return Err(err_msg);
        }
        let id = serde_json::from_str::<serde_json::Value>(body)
            .ok()
            .and_then(|v| v.get("id").and_then(|n| n.as_i64()))
            .unwrap_or(0);
        Ok(id)
    })
    .await
    .map_err(|e| format!("submit feedback join: {e}"))?
}

#[tauri::command]
async fn check_for_updates(
    app: AppHandle,
    force: Option<bool>,
) -> Result<UpdateCheckResult, String> {
    let f = force.unwrap_or(false);
    // Run curl.exe strictly off the UI thread so slow/offline networks never freeze BridgerDroid
    tauri::async_runtime::spawn_blocking(move || {
        let st = app.state::<AppState>();
        check_for_updates_impl(&st, f)
    })
    .await
    .map_err(|e| format!("update check join: {e}"))
}

fn check_for_updates_impl(state: &AppState, force: bool) -> UpdateCheckResult {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let fallback_url = "https://github.com/SenseGamein1/BridgerDroid/releases/latest".to_string();
    let snap = state.settings.lock().expect("settings lock").clone();
    if !force && !snap.auto_update_check {
        return UpdateCheckResult {
            current_version: current,
            latest_version: String::new(),
            update_available: false,
            release_url: fallback_url,
            installer_url: None,
            checksums_url: None,
            notes: String::new(),
            error: None,
        };
    }

    let mut raw_opt: Option<String> = None;
    if snap.telemetry_checkin_enabled {
        let today = chrono::Utc::now().format("%Y-%m-%d").to_string();
        let should_ping = snap.last_checkin_day != today;
        let ping = if should_ping { 1 } else { 0 };
        let first = if should_ping && !snap.first_checkin_done { 1 } else { 0 };
        let plat = os_telemetry_platform();
        let hub_url = format!(
            "{COMMUNITY_HUB_URL}/v1/check?platform={plat}&v={current}&ping={ping}&first={first}"
        );
        if let Ok(resp) = fetch_json_via_curl(&hub_url) {
            // Only persist daily check-in flag after confirming valid non-degraded JSON.
            let parsed_ok = serde_json::from_str::<serde_json::Value>(&resp).ok();
            let is_degraded = parsed_ok
                .as_ref()
                .and_then(|v| v.get("degraded").and_then(|d| d.as_bool()))
                .unwrap_or(true);
            if parsed_ok.is_some() && !is_degraded {
                if should_ping {
                    let mut g = state.settings.lock().unwrap_or_else(|e| e.into_inner());
                    g.last_checkin_day = today;
                    g.first_checkin_done = true;
                    let _ = save_settings_to(&settings_path(), &g);
                }
                raw_opt = Some(resp);
            }
        }
    }

    // Self-healing fallback (or direct mode when anonymous daily count is OFF): GitHub API directly
    let out = match raw_opt.ok_or_else(|| "hub_skip".to_string()).or_else(|_| fetch_json_via_curl(GITHUB_LATEST_API)) {
        Ok(s) => s,
        Err(e) => {
            return UpdateCheckResult {
                current_version: current,
                latest_version: String::new(),
                update_available: false,
                release_url: fallback_url,
                installer_url: None,
                checksums_url: None,
                notes: String::new(),
                error: Some(format!("Could not check updates: {e}")),
            };
        }
    };
    let parsed: serde_json::Value = match serde_json::from_str(&out) {
        Ok(v) => v,
        Err(e) => {
            return UpdateCheckResult {
                current_version: current,
                latest_version: String::new(),
                update_available: false,
                release_url: fallback_url,
                installer_url: None,
                checksums_url: None,
                notes: String::new(),
                error: Some(format!("Invalid release response: {e}")),
            };
        }
    };
    let tag = parsed
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim_start_matches('v')
        .to_string();
    let raw_url = parsed
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or(&fallback_url);
    let url = if raw_url.starts_with("https://github.com/SenseGamein1/BridgerDroid/")
        || raw_url.starts_with("https://bridgerbase.sensegamein.workers.dev")
    {
        raw_url.to_string()
    } else {
        fallback_url.clone()
    };
    let assets = parsed.get("assets").and_then(|v| v.as_array());
    let installer_url = parsed
        .get("exe_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| {
            assets.and_then(|list| {
                list.iter().find_map(|a| {
                    let name = a.get("name")?.as_str()?;
                    if name.ends_with("-setup.exe") {
                        a.get("browser_download_url")?.as_str().map(|s| s.to_string())
                    } else {
                        None
                    }
                })
            })
        });
    let checksums_url = parsed
        .get("checksums_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .or_else(|| {
            assets.and_then(|list| {
                list.iter().find_map(|a| {
                    let name = a.get("name")?.as_str()?;
                    if name.eq_ignore_ascii_case("SHA256SUMS.txt") {
                        a.get("browser_download_url")?.as_str().map(|s| s.to_string())
                    } else {
                        None
                    }
                })
            })
        });
    let notes = parsed
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .chars()
        .take(500)
        .collect::<String>();
    let avail = !tag.is_empty() && is_semver_newer(&tag, &current);
    UpdateCheckResult {
        current_version: current,
        latest_version: tag,
        update_available: avail,
        release_url: url,
        installer_url,
        checksums_url,
        notes,
        error: None,
    }
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    platform::open_url_safe(&url, &["http", "https", "mailto"])
}

#[tauri::command]
fn window_minimize(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
}

#[tauri::command]
fn window_toggle_maximize(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let is_max = w.is_maximized().unwrap_or(false);
        if is_max {
            let _ = w.unmaximize();
        } else {
            let _ = w.maximize();
        }
    }
}

#[tauri::command]
fn window_close_to_tray(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let st = app.state::<AppState>();
        let hibernate = st
            .settings
            .lock()
            .map(|s| s.tray_hibernation)
            .unwrap_or(true);
        st.gallery.trim_memory_cache();
        st.notifications.trim_memory_caches();
        let _ = w.hide();
        if hibernate {
            let h = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(160));
                let h2 = h.clone();
                let _ = h.run_on_main_thread(move || {
                    if let Some(win) = h2.get_webview_window("main") {
                        if !win.is_visible().unwrap_or(false) {
                            let _ = win.destroy();
                            h2.state::<AppState>().platform.trim_working_set();
                        }
                    }
                });
            });
        } else {
            st.platform.trim_working_set();
        }
    }
}

fn is_semver_newer(latest: &str, current: &str) -> bool {
    let parse = |s: &str| -> Vec<u32> {
        s.split('.')
            .filter_map(|p| p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().ok())
            .collect()
    };
    let a = parse(latest);
    let b = parse(current);
    for i in 0..3 {
        let av = a.get(i).copied().unwrap_or(0);
        let bv = b.get(i).copied().unwrap_or(0);
        if av != bv {
            return av > bv;
        }
    }
    false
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
    state.gallery.request_fetch_full_dedup(media_id)?;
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
fn pick_and_send_file_to_phone(state: State<'_, AppState>) -> Result<String, String> {
    let Some(path) = state.platform.open_file_dialog("All Files (*.*)", "*") else {
        return Ok(String::new());
    };
    state.transfer.send_file_to_phone(&path)?;
    Ok(path)
}

#[tauri::command]
fn show_file_in_folder(path: String) -> Result<(), String> {
    modules::transfer::reveal_in_file_manager(&path)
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
async fn get_comms_snapshot(state: State<'_, AppState>) -> Result<CommsSnapshotDto, String> {
    let notifs = Arc::clone(&state.notifications);
    tauri::async_runtime::spawn_blocking(move || notifs.snapshot())
        .await
        .map_err(|e| format!("comms snapshot join: {e}"))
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
async fn get_peripherals_snapshot(
    state: State<'_, AppState>,
    force_refresh: Option<bool>,
    include_frames: Option<bool>,
) -> Result<PeripheralsSnapshotDto, String> {
    let dock = Arc::clone(&state.dock);
    let force = force_refresh.unwrap_or(false);
    let frames = include_frames.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        if force {
            dock.invalidate_hw_poll();
        }
        dock.snapshot_with_frames(frames)
    })
    .await
    .map_err(|e| format!("peripherals snapshot join: {e}"))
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
#[allow(clippy::too_many_arguments)]
async fn control_screen_mirror(
    state: State<'_, AppState>,
    start: bool,
    max_dimension: u32,
    max_fps: u32,
    bitrate_bps: u32,
    screen_off: bool,
    forward_audio: bool,
    codec: Option<String>,
) -> Result<(), String> {
    let dock = Arc::clone(&state.dock);
    tauri::async_runtime::spawn_blocking(move || {
        dock.control_mirror(start, max_dimension, max_fps, bitrate_bps, screen_off, forward_audio, codec)
    })
    .await
    .map_err(|e| format!("mirror control join: {e}"))?
}

#[tauri::command]
async fn install_vbcable_one_click(app: AppHandle) -> Result<String, String> {
    #[cfg(not(windows))]
    {
        let _ = app;
        return Err("VB-Cable is Windows-only. On Linux use PipeWire/PulseAudio virtual sinks; on macOS use BlackHole.".to_string());
    }
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            let state = app.state::<AppState>();
            let tmp = std::env::temp_dir()
                .join(format!("bridgerdroid-vbcable-{}", uuid::Uuid::new_v4().simple()));
            std::fs::create_dir_all(&tmp).map_err(|e| format!("create temp dir: {e}"))?;
            let zip_path = tmp.join("VBCABLE_Driver_Pack.zip");

            let url = "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip";
            let mut dl = std::process::Command::new("curl.exe");
            dl.args(["-fsSL", "--proto", "=https", "--max-time", "90", "-o", &zip_path.to_string_lossy(), url]);
            {
                use std::os::windows::process::CommandExt;
                dl.creation_flags(0x0800_0000);
            }
            let status = dl.status().map_err(|e| format!("curl download failed: {e}"))?;
            if !status.success() || !zip_path.exists() {
                let _ = std::fs::remove_dir_all(&tmp);
                return Err("Failed to download official VB-Cable package — check internet connection.".to_string());
            }

            let ps_extract = format!(
                "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                zip_path.to_string_lossy().replace('\'', "''"),
                tmp.to_string_lossy().replace('\'', "''")
            );
            let mut ex = std::process::Command::new("powershell");
            ex.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_extract]);
            {
                use std::os::windows::process::CommandExt;
                ex.creation_flags(0x0800_0000);
            }
            let ex_status = ex.status().map_err(|e| format!("extract failed: {e}"))?;
            if !ex_status.success() {
                let _ = std::fs::remove_dir_all(&tmp);
                return Err("Could not extract VB-Cable archive.".to_string());
            }

            let setup_exe = tmp.join("VBCABLE_Setup_x64.exe");
            if !setup_exe.exists() {
                let _ = std::fs::remove_dir_all(&tmp);
                return Err("VBCABLE_Setup_x64.exe missing in downloaded archive.".to_string());
            }

            // Require valid Authenticode signature from VB-Audio before launching with UAC elevation!
            let ps_sig = format!(
                "$s = Get-AuthenticodeSignature -LiteralPath '{}'; if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'VB-Audio|Vincent Burel') {{ exit 2 }}",
                setup_exe.to_string_lossy().replace('\'', "''")
            );
            let mut sig = std::process::Command::new("powershell");
            sig.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_sig]);
            {
                use std::os::windows::process::CommandExt;
                sig.creation_flags(0x0800_0000);
            }
            let sig_status = sig.status().map_err(|e| format!("signature check failed: {e}"))?;
            if !sig_status.success() {
                let _ = std::fs::remove_dir_all(&tmp);
                return Err("Blocked VB-Cable installer: Authenticode signature check failed.".to_string());
            }

            let ps_launch = format!(
                "Start-Process -FilePath '{}' -WorkingDirectory '{}' -Verb RunAs",
                setup_exe.to_string_lossy().replace('\'', "''"),
                tmp.to_string_lossy().replace('\'', "''")
            );
            let mut run_cmd = std::process::Command::new("powershell");
            run_cmd.args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_launch]);
            {
                use std::os::windows::process::CommandExt;
                run_cmd.creation_flags(0x0800_0000);
            }
            run_cmd.spawn().map_err(|e| format!("launch installer failed: {e}"))?;
            state.diag.info("Mic", "Verified Authenticode & launched official VB-Cable installer");
            Ok("Verified VB-Cable signature and launched installer! Accept UAC, click 'Install Driver', then BridgerDroid auto-detects CABLE Input.".to_string())
        })
        .await
        .map_err(|e| format!("vbcable join: {e}"))?
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn control_virtual_camera(
    state: State<'_, AppState>,
    start: bool,
    lens: String,
    width: u32,
    height: u32,
    fps: u32,
    torch: bool,
    rotation_deg: u32,
    mirror_horizontal: bool,
    zoom_ratio: Option<f32>,
    filter: Option<String>,
) -> Result<(), String> {
    let dock = Arc::clone(&state.dock);
    tauri::async_runtime::spawn_blocking(move || {
        dock.control_camera(
            start,
            lens,
            width,
            height,
            fps,
            torch,
            rotation_deg,
            mirror_horizontal,
            zoom_ratio.unwrap_or(1.0),
            filter.unwrap_or_else(|| "none".to_string()),
        )
    })
    .await
    .map_err(|e| format!("vcam control join: {e}"))?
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
    state
        .transfer
        .update_file_prefs(next.file_auto_accept_trusted, next.file_open_folder_on_receive);
    state
        .sharedrop
        .set_require_approval(next.sharedrop_require_approval);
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

static MAIN_WINDOW_BUILDING: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

fn show_or_recreate_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let h = app.clone();
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.run_on_main_thread(move || {
            if let Some(w) = h.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        });
        return;
    }
    if MAIN_WINDOW_BUILDING
        .compare_exchange(
            false,
            true,
            std::sync::atomic::Ordering::SeqCst,
            std::sync::atomic::Ordering::SeqCst,
        )
        .is_err()
    {
        return;
    }
    let Some(mut cfg) = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
    else {
        MAIN_WINDOW_BUILDING.store(false, std::sync::atomic::Ordering::SeqCst);
        return;
    };
    // CRITICAL: tauri.conf.json sets "visible": false for zero-taskbar startup.
    // Force visible=true when recreating after tray hibernation and build off the
    // Windows UI thread to prevent WebView2 wry#583 / wry#1665 deadlocks.
    cfg.visible = true;
    let app_handle = app.clone();
    std::thread::spawn(move || {
        let res = tauri::WebviewWindowBuilder::from_config(&app_handle, &cfg)
            .and_then(|b| b.visible(true).build());
        MAIN_WINDOW_BUILDING.store(false, std::sync::atomic::Ordering::SeqCst);
        match res {
            Ok(win) => {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
            Err(e) => {
                app_handle
                    .state::<AppState>()
                    .diag
                    .warn("Window", format!("Failed to recreate main window: {e}"));
            }
        }
    });
}

static FLYOUT_OPENED_AT_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static FLYOUT_HIDDEN_AT_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static FLYOUT_HIDE_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn now_unix_ms_u64() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn hide_flyout_window(app: &AppHandle) {
    FLYOUT_HIDDEN_AT_MS.store(now_unix_ms_u64(), std::sync::atomic::Ordering::SeqCst);
    let my_gen = FLYOUT_HIDE_GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    if let Some(win) = app.get_webview_window("flyout") {
        // Drop always-on-top first so Wayland/KWin/Windows compositors immediately release it
        let _ = win.set_always_on_top(false);
        let _ = win.hide();
    }
    let h = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(100));
        if FLYOUT_HIDE_GEN.load(std::sync::atomic::Ordering::SeqCst) != my_gen {
            return;
        }
        let h2 = h.clone();
        let _ = h.run_on_main_thread(move || {
            if let Some(win) = h2.get_webview_window("flyout") {
                if !win.is_visible().unwrap_or(false) {
                    let _ = win.destroy();
                    h2.state::<AppState>().platform.trim_working_set();
                }
            }
        });
    });
}

fn toggle_flyout_window(app: &AppHandle) {
    // Prevent focus-loss → hide() → immediate tray-click reopen race!
    let since_hide = now_unix_ms_u64().saturating_sub(FLYOUT_HIDDEN_AT_MS.load(std::sync::atomic::Ordering::SeqCst));
    if since_hide < 400 {
        return;
    }
    if let Some(win) = app.get_webview_window("flyout") {
        if win.is_visible().unwrap_or(false) {
            hide_flyout_window(app);
        } else {
            FLYOUT_OPENED_AT_MS.store(now_unix_ms_u64(), std::sync::atomic::Ordering::SeqCst);
            let _ = win.set_always_on_top(true);
            let _ = win.show();
            let _ = win.set_focus();
        }
        return;
    }
    FLYOUT_OPENED_AT_MS.store(now_unix_ms_u64(), std::sync::atomic::Ordering::SeqCst);
    let app_handle = app.clone();
    // CRITICAL (wry#583 / wry#1665): Never call WebviewWindowBuilder::build() synchronously
    // inside a tray click handler on Windows — spawn off the UI thread to prevent WebView2 deadlock.
    std::thread::spawn(move || {
        let builder = tauri::WebviewWindowBuilder::new(
            &app_handle,
            "flyout",
            tauri::WebviewUrl::App("index.html?view=flyout".into()),
        )
        .title("BridgerDroid Flyout")
        .inner_size(380.0, 520.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .background_color(tauri::webview::Color(9, 9, 11, 255))
        .visible(false);

        let win = match builder.build() {
            Ok(w) => w,
            Err(_) => {
                let h = app_handle.clone();
                let _ = app_handle.run_on_main_thread(move || show_or_recreate_main_window(&h));
                return;
            }
        };

        // Position cleanly above the active monitor's taskbar work area
        if let Ok(Some(mon)) = win.primary_monitor().or_else(|_| win.current_monitor()) {
            let scale = mon.scale_factor();
            let wa = mon.work_area();
            let w_px = (380.0 * scale) as i32;
            let h_px = (520.0 * scale) as i32;
            let margin = (14.0 * scale) as i32;
            let x = wa.position.x + (wa.size.width as i32 - w_px - margin).max(margin);
            let y = wa.position.y + (wa.size.height as i32 - h_px - margin).max(margin);
            let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }));
        }
        let _ = win.show();
        let _ = win.set_focus();
    });
}

fn start_chrome_ext_bridge(
    session: Arc<SessionManager>,
    clipboard: Arc<ClipboardModule>,
    diag: Arc<DiagnosticsStore>,
) {
    tauri::async_runtime::spawn(async move {
        use axum::{extract::State as AxState, http::StatusCode, routing::post, Json, Router};

        #[derive(Clone)]
        struct BridgeCtx {
            session: Arc<SessionManager>,
            clipboard: Arc<ClipboardModule>,
            diag: Arc<DiagnosticsStore>,
        }
        #[derive(serde::Deserialize)]
        struct ExtReq {
            kind: String,
            payload: String,
            #[serde(default)]
            title: String,
        }

        fn is_allowed_ext_origin(origin: &str) -> bool {
            let low = origin.trim().to_ascii_lowercase();
            low.starts_with("chrome-extension://")
                || low.starts_with("edge-extension://")
                || low.starts_with("moz-extension://")
        }

        async fn handle_send(
            AxState(ctx): AxState<BridgeCtx>,
            headers: axum::http::HeaderMap,
            Json(req): Json<ExtReq>,
        ) -> StatusCode {
            // Require explicit browser-extension Origin so arbitrary local scripts/webpages cannot abuse :53320.
            let Some(origin_val) = headers.get(axum::http::header::ORIGIN) else {
                return StatusCode::FORBIDDEN;
            };
            let Ok(origin_str) = origin_val.to_str() else {
                return StatusCode::FORBIDDEN;
            };
            if !is_allowed_ext_origin(origin_str) {
                ctx.diag.warn(
                    "ChromeExt",
                    format!("Rejected cross-site POST /send from Origin: {origin_str}"),
                );
                return StatusCode::FORBIDDEN;
            }
            let p = req.payload.trim().to_string();
            if p.is_empty() || p.len() > 64_000 {
                return StatusCode::BAD_REQUEST;
            }
            if req.kind == "text" {
                match ctx.clipboard.push_text_to_phone(p, false) {
                    Ok(()) => {
                        ctx.diag.info("ChromeExt", "Sent selected text to phone");
                        StatusCode::OK
                    }
                    Err(_) => StatusCode::SERVICE_UNAVAILABLE,
                }
            } else if p.starts_with("http://") || p.starts_with("https://") {
                match ctx.session.send_payload_blocking(
                    proto::v1::envelope::Payload::TabHandoff(proto::v1::TabHandoff {
                        url: p,
                        title: req.title,
                        open_immediately: true,
                    }),
                ) {
                    Ok(()) => {
                        ctx.diag.info("ChromeExt", "Sent link/image URL to phone");
                        StatusCode::OK
                    }
                    Err(_) => StatusCode::SERVICE_UNAVAILABLE,
                }
            } else {
                StatusCode::BAD_REQUEST
            }
        }

        let ctx = BridgeCtx { session, clipboard, diag };
        let app = Router::new()
            .route("/health", axum::routing::get(|| async { StatusCode::OK }))
            .route("/send", post(handle_send))
            .with_state(ctx);
        if let Ok(listener) = tokio::net::TcpListener::bind("127.0.0.1:53320").await {
            let _ = axum::serve(listener, app).await;
        }
    });
}

pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter("bridgerdroid_desktop=info")
        .try_init();

    let args: Vec<String> = std::env::args().collect();
    let start_minimized = args.iter().any(|a| a == "--minimized");
    let send_file_arg = args
        .windows(2)
        .find(|w| w[0] == "--send-file")
        .map(|w| w[1].clone());
    let platform: Arc<dyn PlatformBackend> = Arc::from(platform::create_backend());

    // CRITICAL: Check single-instance BEFORE binding ports, running netsh, or building
    // WebView2 in tauri::Builder — otherwise a second launch can deadlock inside WebView2
    // initialization on 'Tao Thread Event Target' before setup() ever runs!
    let wake_app_slot: Arc<Mutex<Option<AppHandle>>> = Arc::new(Mutex::new(None));
    let wake_pending = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let wake_slot_cb = Arc::clone(&wake_app_slot);
    let wake_pending_cb = Arc::clone(&wake_pending);
    let is_primary = platform.try_acquire_single_instance(Box::new(move || {
        if let Some(app_h) = wake_slot_cb.lock().ok().and_then(|g| g.clone()) {
            show_or_recreate_main_window(&app_h);
        } else {
            wake_pending_cb.store(true, std::sync::atomic::Ordering::SeqCst);
        }
    }));
    if !is_primary {
        std::process::exit(0);
    }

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
            "BridgerDroid initialized ({} / {}, port {})",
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
    let active_port = session.bind_listener_sync().unwrap_or(settings.listen_port);
    if let Some(mac) = platform.primary_mac_address() {
        diag.info("Core", format!("Primary MAC address for Wake-on-LAN: {mac}"));
        session.set_host_mac(mac);
    }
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
        Arc::clone(&platform),
        Arc::clone(&diag),
    );
    let sharedrop = ShareDropModule::new(
        Arc::clone(&transfer),
        Arc::clone(&clipboard),
        Arc::clone(&diag),
    );
    transfer.update_file_prefs(settings.file_auto_accept_trusted, settings.file_open_folder_on_receive);
    sharedrop.set_require_approval(settings.sharedrop_require_approval);
    let pc_screen = PcScreenModule::new(Arc::clone(&platform), Arc::clone(&diag));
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
    dock.set_mic_noise_suppress(settings.mic_noise_suppress);
    dock.set_mic_route_target(settings.mic_route_target.clone());
    {
        let pcs = Arc::clone(&pc_screen);
        let sess = Arc::clone(&session);
        dock.set_pc_screen_launcher(Arc::new(move || {
            if let Ok(st) = pcs.start(DEFAULT_PC_SCREEN_PORT, 1280, 15, 72, true) {
                let is_usb = sess.snapshot().transport.to_uppercase().contains("USB");
                let target_url = if is_usb {
                    st.usb_url.or(st.url)
                } else {
                    st.url
                };
                if let Some(url) = target_url {
                    let _ = sess.send_payload_blocking(
                        proto::v1::envelope::Payload::TabHandoff(proto::v1::TabHandoff {
                            url,
                            title: "BridgerDroid PC Second Screen".to_string(),
                            open_immediately: true,
                        }),
                    );
                }
            }
        }));
    }
    notifications.set_battery_guardian(
        settings.battery_limit_alert_pct,
        settings.battery_overheat_alert_c,
    );
    let cached_firewall = platform.check_firewall(settings.listen_port);
    let multi_control_active = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let game_mode_active = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let auto_lock_deadline = Arc::new(Mutex::new(None));
    let peer_capabilities = Arc::new(Mutex::new(None));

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
        pc_screen: Arc::clone(&pc_screen),
        notifications: Arc::clone(&notifications),
        dock: Arc::clone(&dock),
        cached_firewall: Mutex::new(cached_firewall),
        multi_control_active: Arc::clone(&multi_control_active),
        game_mode_active: Arc::clone(&game_mode_active),
        auto_lock_deadline: Arc::clone(&auto_lock_deadline),
        peer_capabilities: Arc::clone(&peer_capabilities),
    };

    tauri::Builder::default()
        .manage(state)
        .setup(move |app| {
            *wake_app_slot.lock().expect("wake slot lock") = Some(app.handle().clone());
            let woke_early = wake_pending.swap(false, std::sync::atomic::Ordering::SeqCst);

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

            let mc_handle = app.handle().clone();
            app.state::<AppState>()
                .platform
                .start_multi_control_hotkey(Box::new(move || {
                    let st = mc_handle.state::<AppState>();
                    let enabled = st
                        .settings
                        .lock()
                        .map(|s| s.multi_control_enabled)
                        .unwrap_or(true);
                    if !enabled {
                        return;
                    }
                    let next = !st
                        .multi_control_active
                        .fetch_xor(true, std::sync::atomic::Ordering::Relaxed);
                    if !next {
                        st.platform.release_stuck_modifiers();
                    }
                    st.platform.show_native_toast(
                        if next { "Multi Control Active" } else { "Multi Control Off" },
                        if next {
                            "PC input routed to phone (Ctrl+Alt+P to exit)"
                        } else {
                            "Returned control to PC"
                        },
                    );
                }));

            let clip_wake = Arc::clone(&clipboard);
            app.state::<AppState>()
                .platform
                .start_clipboard_listener(Arc::new(move || {
                    clip_wake.notify_os_clipboard_changed();
                }));

            let pwr_disc = Arc::clone(&discovery);
            let pwr_adb = Arc::clone(&adb);
            let pwr_dock = Arc::clone(&dock);
            let pwr_diag = Arc::clone(&diag);
            let pwr_port = active_port;
            app.state::<AppState>()
                .platform
                .start_power_resume_listener(Box::new(move || {
                    pwr_diag.info("Power", "System resumed from sleep — refreshing mDNS, ADB tunnels & audio handles");
                    pwr_disc.reannounce_now();
                    let _ = pwr_adb.probe_and_setup_tunnels(pwr_port);
                    pwr_dock.invalidate_hw_poll();
                    pwr_dock.push_audio_mixer();
                }));

            let shot_handle = app.handle().clone();
            let stack_handle = app.handle().clone();
            app.state::<AppState>().platform.start_extra_hotkeys(
                Box::new(move || {
                    let st = shot_handle.state::<AppState>();
                    let enabled = st
                        .settings
                        .lock()
                        .map(|s| s.reverse_screenshot_enabled)
                        .unwrap_or(true);
                    if !enabled || !st.session.snapshot().connected {
                        return;
                    }
                    match st.platform.capture_screenshot_png() {
                        Ok(path) => {
                            if let Ok(tid) = st.transfer.send_file_to_phone(&path) {
                                if st.notifications.can_show_system_toast() {
                                    st.platform.show_native_toast(
                                        "PC Screenshot Sent",
                                        "Delivered to your phone via BridgerDroid",
                                    );
                                }
                                st.diag.info("ReverseShot", format!("Sent Ctrl+Alt+S screenshot ({tid})"));
                            }
                        }
                        Err(e) => st.diag.warn("ReverseShot", e),
                    }
                }),
                Box::new(move || {
                    let st = stack_handle.state::<AppState>();
                    let enabled = st
                        .settings
                        .lock()
                        .map(|s| s.paste_stack_enabled)
                        .unwrap_or(true);
                    if !enabled {
                        return;
                    }
                    if let Some(item) = st.clipboard.next_paste_stack_item() {
                        let _ = st.platform.send_unicode_text(&item);
                        st.diag.info("PasteStack", "Typed next item via Ctrl+Alt+V");
                    }
                }),
            );

            // Background once-per-release update ping (respects auto_update_check; zero spam)
            let upd_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(tokio::time::Duration::from_secs(45)).await;
                let mut interval = tokio::time::interval(tokio::time::Duration::from_secs(86400));
                loop {
                    interval.tick().await;
                    let h_bg = upd_handle.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        let st = h_bg.state::<AppState>();
                        let (auto_chk, last_pinged) = st
                            .settings
                            .lock()
                            .map(|s| (s.auto_update_check, s.last_pinged_update_ver.clone()))
                            .unwrap_or((true, String::new()));
                        if !auto_chk {
                            return;
                        }
                        let res = check_for_updates_impl(&st, false);
                        if res.update_available
                            && !res.latest_version.is_empty()
                            && res.latest_version != last_pinged
                        {
                            {
                                let mut g = st.settings.lock().expect("settings lock");
                                g.last_pinged_update_ver = res.latest_version.clone();
                                let _ = save_settings_to(&settings_path(), &g);
                            }
                            let _ = h_bg.emit("bridgerdroid-update", &res);
                            st.platform.show_native_toast(
                                &format!("BridgerDroid v{} available", res.latest_version),
                                "Open BridgerDroid to review & install the update.",
                            );
                            st.diag.info(
                                "Updater",
                                format!("Sent one-time update ping for v{}", res.latest_version),
                            );
                        }
                    })
                    .await;
                }
            });

            // Zero-taskbar startup: window starts hidden (`visible: false`); only show if launched interactively
            if start_minimized && !woke_early {
                let st = app.state::<AppState>();
                if let Some(win) = app.get_webview_window("main") {
                    let hibernate = st
                        .settings
                        .lock()
                        .map(|s| s.tray_hibernation)
                        .unwrap_or(true);
                    if hibernate {
                        let _ = win.destroy();
                    } else {
                        let _ = win.hide();
                    }
                }
                st.platform.trim_working_set();
            } else if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            } else {
                show_or_recreate_main_window(app.handle());
            }

            let show_item = MenuItemBuilder::with_id("show", "Open BridgerDroid").build(app)?;
            let flyout_item = MenuItemBuilder::with_id("flyout", "Quick Flyout").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit BridgerDroid").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .item(&flyout_item)
                .item(&show_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let icon = app.default_window_icon().cloned();
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("BridgerDroid — Always Ready")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "flyout" => toggle_flyout_window(app),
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
                        toggle_flyout_window(tray.app_handle());
                    }
                });
            if let Some(ic) = icon {
                tray_builder = tray_builder.icon(ic);
            }
            let _ = tray_builder.build(app)?;

            let listen_port = active_port;
            let auto_usb = settings.auto_usb_tunnel;
            let auto_lan = settings.auto_lan_discovery;
            let plat_name = app.state::<AppState>().platform.platform_name();

            let app_link_handle = app.handle().clone();
            let link_session = Arc::clone(&session);
            let link_platform = Arc::clone(&platform);
            let link_deadline = Arc::clone(&auto_lock_deadline);
            let link_notifications = Arc::clone(&notifications);
            let link_mc_active = Arc::clone(&multi_control_active);
            let link_game_active = Arc::clone(&game_mode_active);
            let ext_session = Arc::clone(&session);
            let ext_clipboard = Arc::clone(&clipboard);
            let ext_diag = Arc::clone(&diag);
            let initial_send_file = send_file_arg.clone();
            let send_transfer = Arc::clone(&transfer);
            let send_diag = Arc::clone(&diag);

            // Chrome Extension right-click bridge (127.0.0.1:53320)
            start_chrome_ext_bridge(ext_session, ext_clipboard, ext_diag);

            // Explorer right-click "--send-file <path>" handler
            if let Some(fpath) = initial_send_file {
                let s_wait = Arc::clone(&link_session);
                tauri::async_runtime::spawn(async move {
                    for _ in 0..20 {
                        if s_wait.snapshot().connected {
                            let _ = send_transfer.send_file_to_phone(&fpath);
                            send_diag.info("Explorer", format!("Queued right-click send: {fpath}"));
                            break;
                        }
                        tokio::time::sleep(tokio::time::Duration::from_millis(750)).await;
                    }
                });
            }

            tauri::async_runtime::spawn(async move {
                Arc::clone(&session).start_listener();
                Arc::clone(&clipboard).start();
                let prewarm_gallery = Arc::clone(&gallery);
                Arc::clone(&gallery).start();
                Arc::clone(&transfer).start();
                Arc::clone(&notifications).start();
                dock.set_app_handle(app_link_handle.clone());
                Arc::clone(&dock).start();
                // Listen for incoming ScratchpadSync and peer_capabilities LinkNotice payloads from phone
                let mut sp_rx = session.subscribe_inbound();
                let sp_handle = app_link_handle.clone();
                let sp_peer_caps = Arc::clone(&peer_capabilities);
                tokio::spawn(async move {
                    loop {
                        match sp_rx.recv().await {
                            Ok(env) => match env.payload {
                                Some(proto::v1::envelope::Payload::ScratchpadSync(msg)) => {
                                    let mut cur = load_scratchpad_disk();
                                    if msg.revision > cur.revision || (msg.revision == cur.revision && msg.updated_unix_ms >= cur.updated_unix_ms) {
                                        cur.content = msg.content;
                                        cur.revision = msg.revision;
                                        cur.updated_unix_ms = msg.updated_unix_ms;
                                        save_scratchpad_disk(&cur);
                                        let _ = sp_handle.emit("bridgerdroid-scratchpad", &cur);
                                    }
                                }
                                Some(proto::v1::envelope::Payload::LinkNotice(notice)) if notice.kind == "peer_capabilities" => {
                                    if let Ok(caps) = serde_json::from_str::<PeerCapabilitiesDto>(&notice.body) {
                                        *sp_peer_caps.lock().unwrap_or_else(|e| e.into_inner()) = Some(caps.clone());
                                        let _ = sp_handle.emit("bridgerdroid-peer-capabilities", &caps);
                                    }
                                }
                                _ => {}
                            },
                            Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                            Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                        }
                    }
                });
                if auto_usb {
                    Arc::clone(&adb).start_tracker(listen_port);
                }
                if auto_lan {
                    Arc::clone(&discovery).start(identity, plat_name, listen_port);
                }

                // Connection alerts, Walk-Away Auto-Lock, Auto-Privacy Shield & Edge-Slide Multi Control
                let mut ev_rx = link_session.subscribe_link_events();
                let mut tick = tokio::time::interval(tokio::time::Duration::from_secs(1));
                let mut last_privacy_app: Option<String> = None;
                let mut edge_dwell_ticks = 0u32;
                let mut last_watched_dir = String::new();
                let mut watched_seen: std::collections::HashSet<String> = std::collections::HashSet::new();
                let mut watched_pending: std::collections::HashMap<String, (u64, Option<std::time::SystemTime>, u32)> =
                    std::collections::HashMap::new();
                let mut last_game_mode = false;
                let mut trim_ticks = 0u32;
                let mut last_conn_toast_at: Option<std::time::Instant> = None;
                #[cfg(windows)]
                let mut last_tb_state: (isize, u64, u64) = (0, 0, 0);
                let maybe_system_toast = |notifs: &NotificationsModule, plat: &dyn PlatformBackend, title: &str, body: &str| {
                    if notifs.can_show_system_toast() {
                        plat.show_native_toast(title, body);
                    }
                };
                loop {
                    tokio::select! {
                        Ok(ev) = ev_rx.recv() => {
                            let (alerts_on, lock_on, lock_delay) = app_link_handle
                                .state::<AppState>()
                                .settings
                                .lock()
                                .map(|s| (s.connection_alerts_enabled, s.auto_lock_enabled, s.auto_lock_delay_sec))
                                .unwrap_or((true, false, 30));
                            let now_inst = std::time::Instant::now();
                            let debounced = last_conn_toast_at
                                .map(|t| now_inst.duration_since(t) < std::time::Duration::from_secs(6))
                                .unwrap_or(false);
                            if ev.connected {
                                *link_deadline.lock().expect("autolock lock") = None;
                                // Auto-hydrate Gallery page 1, SMS threads, and Audio Mixer on every reconnect
                                let _ = prewarm_gallery.request_list(String::new(), 0, 60, true);
                                let _ = app_link_handle.state::<AppState>().notifications.request_sync_all();
                                let _ = app_link_handle.state::<AppState>().notifications.request_sms_sync(40);
                                app_link_handle.state::<AppState>().dock.push_audio_mixer();
                                let _ = app_link_handle.emit("bridgerdroid-link", &ev);
                                if alerts_on && !ev.is_transport_switch && !debounced {
                                    last_conn_toast_at = Some(now_inst);
                                    maybe_system_toast(
                                        &link_notifications,
                                        link_platform.as_ref(),
                                        &format!("Connected · {}", ev.peer_name),
                                        &ev.transport,
                                    );
                                }
                            } else {
                                *peer_capabilities.lock().expect("peer caps lock") = None;
                                let _ = app_link_handle.emit("bridgerdroid-link", &ev);
                                if alerts_on && !debounced {
                                    last_conn_toast_at = Some(now_inst);
                                    maybe_system_toast(
                                        &link_notifications,
                                        link_platform.as_ref(),
                                        &format!("Disconnected · {}", ev.peer_name),
                                        &ev.reason,
                                    );
                                }
                                if lock_on && ev.reason != "Disconnected by user" {
                                    let secs = lock_delay.max(10);
                                    *link_deadline.lock().expect("autolock lock") =
                                        Some(std::time::Instant::now() + std::time::Duration::from_secs(secs as u64));
                                    maybe_system_toast(
                                        &link_notifications,
                                        link_platform.as_ref(),
                                        "Walk-Away Auto-Lock",
                                        &format!("Locking PC in {secs}s unless phone reconnects"),
                                    );
                                }
                            }
                        }
                        _ = tick.tick() => {
                            let should_lock = {
                                let mut g = link_deadline.lock().expect("autolock lock");
                                match *g {
                                    Some(dl) if std::time::Instant::now() >= dl => {
                                        *g = None;
                                        true
                                    }
                                    _ => false,
                                }
                            };
                            if should_lock && !link_session.snapshot().connected {
                                let _ = link_platform.execute_power_action("lock");
                            }

                            // Auto-Privacy Shield, Game Mode, Battery Guardian & Folder Watcher
                            let (shield_on, shield_apps, edge_on, edge_side, game_auto, bat_lim, bat_temp, watch_dir) = app_link_handle
                                .state::<AppState>()
                                .settings
                                .lock()
                                .map(|s| {
                                    (
                                        s.auto_privacy_shield,
                                        s.privacy_shield_apps.clone(),
                                        s.multi_control_edge_handoff,
                                        s.multi_control_edge_side.clone(),
                                        s.game_mode_auto,
                                        s.battery_limit_alert_pct,
                                        s.battery_overheat_alert_c,
                                        s.watched_folder.clone(),
                                    )
                                })
                                .unwrap_or((false, Vec::new(), false, "right".to_string(), true, 85, 42.0, String::new()));

                            // Throttle heavy Win32 probes aggressively to keep idle CPU <0.3% and prevent shell stalls!
                            trim_ticks += 1;
                            link_notifications.set_battery_guardian(bat_lim, bat_temp);

                            let probe_fullscreen = game_auto || link_notifications.wants_fullscreen_probe();
                            let game_now = if !probe_fullscreen {
                                if last_game_mode {
                                    last_game_mode = false;
                                    link_game_active.store(false, std::sync::atomic::Ordering::Relaxed);
                                    link_notifications.set_game_mode(false);
                                }
                                false
                            } else if trim_ticks % 5 == 1 {
                                let g = link_platform.is_fullscreen_game_active();
                                if g != last_game_mode {
                                    last_game_mode = g;
                                    link_game_active.store(g, std::sync::atomic::Ordering::Relaxed);
                                    link_notifications.set_game_mode(g);
                                }
                                g
                            } else {
                                last_game_mode
                            };

                            if shield_on && trim_ticks % 10 == 1 {
                                let hit_app = link_platform.find_running_process(&shield_apps);
                                if hit_app != last_privacy_app {
                                    last_privacy_app = hit_app.clone();
                                    link_notifications.set_auto_privacy_app(hit_app.clone());
                                }
                            } else if !shield_on && last_privacy_app.is_some() {
                                last_privacy_app = None;
                                link_notifications.set_auto_privacy_app(None);
                            }

                            // Folder / Build Watcher ("Ping Me When Done") — checked every 4s
                            if watch_dir != last_watched_dir {
                                last_watched_dir = watch_dir.clone();
                                watched_seen.clear();
                                watched_pending.clear();
                                if !watch_dir.is_empty() {
                                    if let Ok(entries) = std::fs::read_dir(&watch_dir) {
                                        for e in entries.flatten() {
                                            watched_seen.insert(e.file_name().to_string_lossy().to_string());
                                        }
                                    }
                                }
                            } else if !watch_dir.is_empty() && trim_ticks.is_multiple_of(4) && link_session.snapshot().connected {
                                if let Ok(entries) = std::fs::read_dir(&watch_dir) {
                                    for e in entries.flatten() {
                                        let name = e.file_name().to_string_lossy().to_string();
                                        let low = name.to_lowercase();
                                        if watched_seen.contains(&name)
                                            || low.ends_with(".tmp")
                                            || low.ends_with(".part")
                                            || low.ends_with(".crdownload")
                                            || low.ends_with(".bdpart")
                                        {
                                            continue;
                                        }
                                        if let Ok(meta) = e.metadata() {
                                            if !meta.is_file() {
                                                continue;
                                            }
                                            let sz = meta.len();
                                            let mtime = meta.modified().ok();
                                            match watched_pending.get(&name).cloned() {
                                                Some((prev_sz, prev_mtime, stable_ticks))
                                                    if prev_sz == sz && prev_mtime == mtime && sz > 0 =>
                                                {
                                                    let next_ticks = stable_ticks + 1;
                                                    if next_ticks >= 2 {
                                                        watched_pending.remove(&name);
                                                        watched_seen.insert(name.clone());
                                                        let _ = link_notifications.send_reverse_alert(
                                                            "Folder Watcher Complete".to_string(),
                                                            format!("{name} finished ({:.1} MB)", sz as f64 / 1_048_576.0),
                                                        );
                                                    } else {
                                                        watched_pending.insert(name, (sz, mtime, next_ticks));
                                                    }
                                                }
                                                _ => {
                                                    watched_pending.insert(name, (sz, mtime, 0));
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            #[cfg(windows)]
                            if let Some(main_win) = app_link_handle.get_webview_window("main") {
                                let (done, total) = app_link_handle
                                    .state::<AppState>()
                                    .transfer
                                    .list_transfers()
                                    .into_iter()
                                    .filter(|t| t.state == "active" && t.total_bytes > 0)
                                    .fold((0u64, 0u64), |acc, t| (acc.0 + t.transferred_bytes, acc.1 + t.total_bytes));
                                if let Ok(hwnd) = main_win.hwnd() {
                                    let next_tb = (hwnd.0 as isize, done, total);
                                    if next_tb != last_tb_state {
                                        last_tb_state = next_tb;
                                        let plat_tb = Arc::clone(&link_platform);
                                        let _ = app_link_handle.run_on_main_thread(move || {
                                            plat_tb.set_taskbar_progress(next_tb.0, next_tb.1, next_tb.2);
                                        });
                                    }
                                }
                            }

                            if trim_ticks >= 120 {
                                trim_ticks = 0;
                                if app_link_handle.get_webview_window("main").is_none() {
                                    link_platform.trim_working_set();
                                }
                            }

                            // Edge-Slide Multi Control check (paused during Game Mode!)
                            if edge_on && !game_now && link_session.snapshot().connected {
                                let (cx, cy) = link_platform.cursor_pos();
                                let (vx, vy, vw, vh) = link_platform.virtual_screen_bounds();
                                let at_edge = match edge_side.as_str() {
                                    "left" => cx <= vx + 1,
                                    "top" => cy <= vy + 1,
                                    "bottom" => cy >= vy + vh - 2,
                                    _ => cx >= vx + vw - 2,
                                };
                                if at_edge {
                                    edge_dwell_ticks += 1;
                                    if edge_dwell_ticks == 2 && !link_mc_active.load(std::sync::atomic::Ordering::Relaxed) {
                                        link_mc_active.store(true, std::sync::atomic::Ordering::Relaxed);
                                        let _ = app_link_handle.emit(
                                            "bridgerdroid-edge-active",
                                            serde_json::json!({ "active": true, "side": edge_side }),
                                        );
                                        maybe_system_toast(
                                            &link_notifications,
                                            link_platform.as_ref(),
                                            "Edge-Slide Multi Control Active",
                                            "Ctrl+Alt+P to return control to PC",
                                        );
                                    }
                                } else {
                                    edge_dwell_ticks = 0;
                                }
                            }
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            // NEVER call win.destroy() synchronously inside CloseRequested or Focused(false) —
            // destroying WebView2 inside its own WndProc can deadlock the Win32 message pump!
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "flyout" {
                    api.prevent_close();
                    hide_flyout_window(window.app_handle());
                    return;
                }
                if window.label() == "pip" {
                    api.prevent_close();
                    hide_pip_window(window.app_handle().clone());
                    return;
                }
                let st = window.app_handle().state::<AppState>();
                let hibernate = st
                    .settings
                    .lock()
                    .map(|s| s.tray_hibernation)
                    .unwrap_or(true);
                st.gallery.trim_memory_cache();
                st.notifications.trim_memory_caches();
                api.prevent_close();
                let _ = window.hide();
                if hibernate {
                    let h = window.app_handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(160));
                        let h2 = h.clone();
                        let _ = h.run_on_main_thread(move || {
                            if let Some(w) = h2.get_webview_window("main") {
                                if !w.is_visible().unwrap_or(false) {
                                    let _ = w.destroy();
                                    h2.state::<AppState>().platform.trim_working_set();
                                }
                            }
                        });
                    });
                } else {
                    st.platform.trim_working_set();
                }
            }
            if let WindowEvent::Focused(focused) = event {
                if window.label() == "main" {
                    window
                        .app_handle()
                        .state::<AppState>()
                        .notifications
                        .set_app_focused(*focused);
                }
                if !focused && window.label() == "flyout" {
                    let open_age = now_unix_ms_u64()
                        .saturating_sub(FLYOUT_OPENED_AT_MS.load(std::sync::atomic::Ordering::SeqCst));
                    if open_age > 350 {
                        hide_flyout_window(window.app_handle());
                    }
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
            set_mic_noise_suppress,
            set_mic_route_target,
            ocr_gallery_item,
            ocr_latest_screenshot,
            run_workspace_scene,
            install_apk_adb,
            list_phone_apps_adb,
            backup_app_apk_adb,
            show_main_window_cmd,
            hide_flyout_cmd,
            open_pip_window,
            request_mirror_idr,
            hide_pip_window,
            run_system_self_test,
            send_test_notification,
            paste_stack_next,
            capture_and_send_screenshot,
            get_game_mode_status,
            download_and_install_update,
            set_audio_relay,
            get_vcam_status,
            register_vcam_dll,
            export_deck_file,
            import_deck_file,
            preview_deck_file,
            import_deck_json_confirmed,
            export_profile_file,
            import_profile_file,
            set_meeting_mode,
            trigger_termux_command,
            save_gallery_original,
            gallery_prefetch_full,
            gallery_start_native_drag,
            get_scratchpad,
            save_scratchpad,
            set_device_friendly_name,
            set_wireless_headset_mode,
            launch_phone_app_window,
            toggle_multi_control,
            get_phone_screen_size,
            get_pc_screen_status,
            start_pc_screen,
            stop_pc_screen,
            approve_transfer,
            reject_transfer,
            set_sharedrop_require_approval,
            multi_control_adb_input,
            discover_wireless_adb,
            pair_wireless_adb,
            connect_wireless_adb,
            cancel_auto_lock,
            check_for_updates,
            get_update_check_preview_url,
            submit_feedback_to_hub,
            open_external_url,
            window_minimize,
            window_toggle_maximize,
            window_close_to_tray,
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
            pick_and_send_file_to_phone,
            show_file_in_folder,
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
            install_vbcable_one_click,
            send_input_to_phone,
            update_settings,
            export_settings_json,
            import_settings_json,
            reset_settings,
        ])
        .build(tauri::generate_context!())
        .expect("error while building BridgerDroid desktop")
        .run(|_app_handle, event| {
            // Brutal always-on background: NEVER exit when closing the window — only Quit from tray (code == Some(0)) exits!
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
