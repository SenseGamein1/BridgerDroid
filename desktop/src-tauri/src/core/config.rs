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
        ] {
            modules.insert(key.to_string(), matches!(key, "clipboard" | "otp_bridge"));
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
            modules,
        }
    }
}

pub fn app_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("BirdgerDroid");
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
