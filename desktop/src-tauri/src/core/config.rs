use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub const CURRENT_SCHEMA_VERSION: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub schema_version: u32,
    pub listen_port: u16,
    pub theme: String,
    pub accent_seed: String,
    pub tray_hibernation: bool,
    pub launch_on_startup: bool,
    pub auto_usb_tunnel: bool,
    pub auto_lan_discovery: bool,
    pub clipboard_auto_sync: bool,
    pub clipboard_history_retention_sec: u32, // 0 = never auto-delete
    pub clipboard_sensitive_expiry_sec: u32,  // 0 = never auto-delete
    pub otp_auto_copy: bool,
    pub otp_show_pill: bool,
    // v3.0.0 user-toggleable capabilities
    pub connection_alerts_enabled: bool,
    pub auto_lock_enabled: bool,
    pub auto_lock_delay_sec: u32,
    pub multi_control_enabled: bool,
    pub multi_control_edge_handoff: bool,
    pub multi_control_edge_side: String, // "left" | "right" | "top" | "bottom"
    pub mic_noise_suppress: bool,
    pub mic_route_target: String, // "auto" | "virtual_cable" | "speakers" | custom substring
    pub pc_audio_relay_enabled: bool,
    pub auto_privacy_shield: bool,
    pub privacy_shield_apps: Vec<String>,
    pub wallpaper_accent_sync: bool,
    pub game_mode_auto: bool,
    pub battery_limit_alert_pct: u32, // 0 = off, 80 | 85 | 90
    pub battery_overheat_alert_c: f32,
    pub watched_folder: String,
    pub reverse_screenshot_enabled: bool,
    pub paste_stack_enabled: bool,
    pub magnetic_drop_enabled: bool,
    pub onboarding_done: bool,
    pub remote_mode_enabled: bool,
    pub remote_peer_ip: String,
    pub auto_update_check: bool,
    pub last_pinged_update_ver: String,
    pub telemetry_checkin_enabled: bool,
    pub last_checkin_day: String,
    pub first_checkin_done: bool,
    pub termux_hooks_enabled: bool,
    pub convert_heic_webp: bool,
    pub gallery_ask_save_path: bool,
    pub wireless_headset_echo_guard: bool,
    pub desk_stand_auto_launch: bool,
    pub file_auto_accept_trusted: bool,
    pub file_open_folder_on_receive: bool,
    pub sharedrop_require_approval: bool,
    pub clipboard_max_image_mb: u32,
    pub home_cards: BTreeMap<String, bool>,
    pub home_card_order: Vec<String>,
    pub device_friendly_names: BTreeMap<String, String>,
    pub modules: BTreeMap<String, bool>,
}

impl Default for AppSettings {
    fn default() -> Self {
        let mut modules = BTreeMap::new();
        for key in [
            "clipboard",
            "otp_bridge",
            "gallery",
            "notifications",
            "pc_dock",
            "peripherals",
            "screen_mirror",
            "sharedrop",
            "calls_sms",
            "media_sync",
            "audio_relay",
            "multi_control",
            "termux_hooks",
            "wol_autolock",
        ] {
            modules.insert(
                key.to_string(),
                matches!(
                    key,
                    "clipboard"
                        | "otp_bridge"
                        | "gallery"
                        | "notifications"
                        | "pc_dock"
                        | "peripherals"
                        | "sharedrop"
                        | "calls_sms"
                        | "media_sync"
                ),
            );
        }
        let home_card_order = vec![
            "drop_zone".to_string(),
            "ongoing_events".to_string(),
            "recent_captures".to_string(),
            "latest_clipboard".to_string(),
            "unread_notifications".to_string(),
            "quick_controls".to_string(),
            "dock_favorites".to_string(),
        ];
        let mut home_cards = BTreeMap::new();
        for key in &home_card_order {
            home_cards.insert(key.clone(), true);
        }
        Self {
            schema_version: CURRENT_SCHEMA_VERSION,
            listen_port: 53317,
            theme: "system".to_string(),
            accent_seed: "system".to_string(),
            tray_hibernation: true,
            launch_on_startup: true,
            auto_usb_tunnel: true,
            auto_lan_discovery: true,
            clipboard_auto_sync: true,
            clipboard_history_retention_sec: 0,
            clipboard_sensitive_expiry_sec: 60,
            otp_auto_copy: true,
            otp_show_pill: true,
            connection_alerts_enabled: true,
            auto_lock_enabled: false,
            auto_lock_delay_sec: 30,
            multi_control_enabled: true,
            multi_control_edge_handoff: false,
            multi_control_edge_side: "right".to_string(),
            mic_noise_suppress: true,
            mic_route_target: "auto".to_string(),
            pc_audio_relay_enabled: false,
            auto_privacy_shield: true,
            privacy_shield_apps: vec![
                "obs64.exe".to_string(),
                "obs32.exe".to_string(),
                "Zoom.exe".to_string(),
                "Teams.exe".to_string(),
                "ms-teams.exe".to_string(),
            ],
            wallpaper_accent_sync: true,
            game_mode_auto: false,
            battery_limit_alert_pct: 85,
            battery_overheat_alert_c: 42.0,
            watched_folder: String::new(),
            reverse_screenshot_enabled: true,
            paste_stack_enabled: true,
            magnetic_drop_enabled: false,
            onboarding_done: false,
            remote_mode_enabled: false,
            remote_peer_ip: String::new(),
            auto_update_check: true,
            last_pinged_update_ver: String::new(),
            telemetry_checkin_enabled: true,
            last_checkin_day: String::new(),
            first_checkin_done: false,
            termux_hooks_enabled: true,
            convert_heic_webp: false,
            gallery_ask_save_path: false,
            wireless_headset_echo_guard: true,
            desk_stand_auto_launch: false,
            file_auto_accept_trusted: true,
            file_open_folder_on_receive: false,
            sharedrop_require_approval: false,
            clipboard_max_image_mb: 5,
            home_cards,
            home_card_order,
            device_friendly_names: BTreeMap::new(),
            modules,
        }
    }
}

pub fn app_data_dir() -> PathBuf {
    static DIR: OnceLock<PathBuf> = OnceLock::new();
    DIR.get_or_init(|| {
        let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
        let dir = base.join("BridgerDroid");
        // One-time seamless migration from legacy BirdgerDroid folder so pairing & settings persist
        if !dir.exists() {
            let legacy = base.join("BirdgerDroid");
            if legacy.exists() {
                let _ = fs::create_dir_all(&dir);
                if let Ok(entries) = fs::read_dir(&legacy) {
                    for entry in entries.flatten() {
                        let src = entry.path();
                        if src.is_file() {
                            if let Some(name) = src.file_name() {
                                let _ = fs::copy(&src, dir.join(name));
                            }
                        }
                    }
                }
            }
        }
        let _ = fs::create_dir_all(&dir);
        dir
    })
    .clone()
}

pub fn settings_path() -> PathBuf {
    app_data_dir().join("settings.json")
}

pub fn atomic_write_string(path: &Path, data: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
    }
    // Unique temp filename per write prevents concurrent writers from clobbering each other's .tmp file.
    let tmp_name = format!(
        ".{}.{}.tmp",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("file"),
        uuid::Uuid::new_v4().simple()
    );
    let tmp = path.with_file_name(tmp_name);
    let bak = path.with_extension("bak");
    {
        use std::io::Write;
        let mut f = fs::File::create(&tmp).map_err(|e| format!("create tmp failed: {e}"))?;
        #[cfg(unix)]
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            if name == "identity.json" || name == "hub_token.txt" || name == "trusted_peers.json" {
                use std::os::unix::fs::PermissionsExt;
                let _ = f.set_permissions(fs::Permissions::from_mode(0o600));
            }
        }
        f.write_all(data.as_bytes()).map_err(|e| format!("write tmp failed: {e}"))?;
        let _ = f.sync_all();
    }
    if path.exists() {
        let _ = fs::copy(path, &bak);
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("atomic rename failed: {e}")
    })?;
    Ok(())
}

pub fn read_string_with_bak(path: &Path) -> Option<String> {
    let valid = |p: &Path| {
        fs::read_to_string(p).ok().filter(|s| !s.trim().is_empty())
    };
    valid(path).or_else(|| valid(&path.with_extension("bak")))
}

pub fn migrate_settings(mut settings: AppSettings) -> AppSettings {
    let defaults = AppSettings::default();
    for (k, v) in &defaults.modules {
        settings.modules.entry(k.clone()).or_insert(*v);
    }
    settings.home_cards.remove("audio_output");
    settings.home_card_order.retain(|k| k != "audio_output");
    for (k, v) in &defaults.home_cards {
        settings.home_cards.entry(k.clone()).or_insert(*v);
    }
    if settings.home_card_order.is_empty() {
        settings.home_card_order = defaults.home_card_order.clone();
    } else {
        for k in &defaults.home_card_order {
            if !settings.home_card_order.contains(k) {
                settings.home_card_order.push(k.clone());
            }
        }
    }
    settings.clipboard_max_image_mb = settings.clipboard_max_image_mb.clamp(1, 20);
    if !matches!(settings.theme.as_str(), "system" | "light" | "dark" | "amoled") {
        settings.theme = "system".to_string();
    }
    if !matches!(settings.multi_control_edge_side.as_str(), "left" | "right" | "top" | "bottom") {
        settings.multi_control_edge_side = "right".to_string();
    }
    if settings.listen_port < 1024 {
        settings.listen_port = 53317;
    }
    settings.auto_lock_delay_sec = settings.auto_lock_delay_sec.clamp(10, 600);
    settings.battery_overheat_alert_c = settings.battery_overheat_alert_c.clamp(35.0, 55.0);
    settings.schema_version = CURRENT_SCHEMA_VERSION;
    settings
}

pub fn load_settings_from(path: &Path) -> AppSettings {
    if let Some(raw) = read_string_with_bak(path) {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&raw) {
            let needs_save = parsed.schema_version < CURRENT_SCHEMA_VERSION;
            let migrated = migrate_settings(parsed);
            if needs_save {
                let _ = save_settings_to(path, &migrated);
            }
            return migrated;
        }
    }
    if let Ok(bak_raw) = fs::read_to_string(path.with_extension("bak")) {
        if let Ok(parsed) = serde_json::from_str::<AppSettings>(&bak_raw) {
            return migrate_settings(parsed);
        }
    }
    AppSettings::default()
}

pub fn save_settings_to(path: &Path, settings: &AppSettings) -> Result<(), String> {
    let mut stamped = settings.clone();
    stamped.schema_version = CURRENT_SCHEMA_VERSION;
    let json = serde_json::to_string_pretty(&stamped)
        .map_err(|e| format!("serialize settings failed: {e}"))?;
    atomic_write_string(path, &json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_legacy_schema_and_recovers_from_bak() {
        let legacy_json = r#"{"schema_version":0,"theme":"invalid","listen_port":80,"multi_control_edge_side":"diagonal"}"#;
        let parsed: AppSettings = serde_json::from_str(legacy_json).expect("parse legacy");
        let migrated = migrate_settings(parsed);
        assert_eq!(migrated.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(migrated.theme, "system");
        assert_eq!(migrated.listen_port, 53317);
        assert_eq!(migrated.multi_control_edge_side, "right");
        let top_parsed: AppSettings = serde_json::from_str(r#"{"schema_version":0,"multi_control_edge_side":"top"}"#).expect("parse top");
        assert_eq!(migrate_settings(top_parsed).multi_control_edge_side, "top");
        assert!(migrated.modules.contains_key("clipboard"));
    }
}
