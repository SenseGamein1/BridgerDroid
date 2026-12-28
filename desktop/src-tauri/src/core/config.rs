use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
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
    pub multi_control_edge_side: String, // "left" | "right" | "bottom"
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
    pub telemetry_checkin_enabled: bool,
    pub last_checkin_day: String,
    pub first_checkin_done: bool,
    pub termux_hooks_enabled: bool,
    pub convert_heic_webp: bool,
    pub gallery_ask_save_path: bool,
    pub wireless_headset_echo_guard: bool,
    pub desk_stand_auto_launch: bool,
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
        Self {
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
            game_mode_auto: true,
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
            telemetry_checkin_enabled: true,
            last_checkin_day: String::new(),
            first_checkin_done: false,
            termux_hooks_enabled: true,
            convert_heic_webp: false,
            gallery_ask_save_path: false,
            wireless_headset_echo_guard: true,
            desk_stand_auto_launch: false,
            device_friendly_names: BTreeMap::new(),
            modules,
        }
    }
}

pub fn app_data_dir() -> PathBuf {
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
}

pub fn settings_path() -> PathBuf {
    app_data_dir().join("settings.json")
}

pub fn load_settings_from(path: &Path) -> AppSettings {
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
        Err(_) => AppSettings::default(),
    }
}

pub fn save_settings_to(path: &Path, settings: &AppSettings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("serialize settings failed: {e}"))?;
    fs::write(path, json).map_err(|e| format!("write settings failed: {e}"))?;
    Ok(())
}
