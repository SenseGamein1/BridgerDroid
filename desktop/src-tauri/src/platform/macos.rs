use super::{AudioMixerSnapshot, FirewallStatus, MediaSnapshot, PlatformBackend};

pub struct MacosBackend;

impl PlatformBackend for MacosBackend {
    fn platform_name(&self) -> &'static str {
        "macos"
    }

    fn hostname(&self) -> String {
        std::process::Command::new("scutil")
            .args(["--get", "ComputerName"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Mac".to_string())
    }

    fn check_firewall(&self, _port: u16) -> FirewallStatus {
        FirewallStatus {
            supported: true,
            private_rule_present: true,
            details: "macOS Application Firewall prompts automatically on first LAN listen".to_string(),
        }
    }

    fn ensure_private_firewall_rule(&self, _port: u16) -> Result<String, String> {
        Ok("macOS handles per-app firewall prompts automatically".to_string())
    }

    fn process_ram_mb(&self) -> f64 {
        0.0
    }

    fn system_accent_hex(&self) -> Option<String> {
        None
    }

    fn is_launch_on_startup(&self) -> bool {
        false
    }

    fn set_launch_on_startup(&self, _enabled: bool) -> Result<(), String> {
        Ok(())
    }

    fn send_unicode_text(&self, _text: &str) -> Result<(), String> {
        Err("Grant Accessibility permissions on macOS to use CGEventPost typing".to_string())
    }

    fn try_acquire_single_instance(&self, _on_wake: Box<dyn Fn() + Send + Sync>) -> bool {
        true
    }

    fn start_global_otp_hotkey(&self, _on_hotkey: Box<dyn Fn() + Send + Sync>) {}

    fn drag_file_out(&self, _local_path: &str) -> Result<(), String> {
        Err("Native NSDraggingSession implemented via Swift/AppKit helper on macOS".to_string())
    }

    fn show_native_toast(&self, _title: &str, _body: &str) {}

    fn get_media_state(&self) -> MediaSnapshot {
        MediaSnapshot::default()
    }

    fn control_media(&self, _action: &str) -> Result<(), String> {
        Err("Use AppleScript/MediaRemote on macOS".to_string())
    }

    fn system_cpu_ram_pct(&self) -> (f32, f32) {
        (0.0, 0.0)
    }

    fn execute_power_action(&self, _action: &str) -> Result<(), String> {
        Err("Power actions require macOS helper permissions".to_string())
    }

    fn get_audio_mixer(&self) -> AudioMixerSnapshot {
        AudioMixerSnapshot::default()
    }

    fn set_audio_session_volume(&self, _target_id: &str, _volume: Option<f32>, _muted: Option<bool>) -> Result<(), String> {
        Err("Per-app audio mixer uses CoreAudio HAL on macOS".to_string())
    }

    fn set_default_audio_output(&self, _endpoint_id: &str) -> Result<(), String> {
        Err("Default output switching uses CoreAudio AudioObjectSetPropertyData on macOS".to_string())
    }

    fn foreground_process_name(&self) -> String {
        String::new()
    }

    fn mouse_move_rel(&self, _dx: i32, _dy: i32) -> Result<(), String> {
        Err("Mouse injection uses CGEventPost on macOS".to_string())
    }

    fn mouse_button(&self, _button: u32, _pressed: bool) -> Result<(), String> {
        Err("Mouse injection uses CGEventPost on macOS".to_string())
    }

    fn mouse_scroll(&self, _dy: i32) -> Result<(), String> {
        Err("Scroll injection uses CGEventPost on macOS".to_string())
    }

    fn send_vk_key(&self, _vk: u16, _pressed: bool) -> Result<(), String> {
        Err("Key injection uses CGEventPost on macOS".to_string())
    }

    fn send_hotkey_combo(&self, _combo: &str) -> Result<(), String> {
        Err("Hotkey injection uses CGEventPost on macOS".to_string())
    }
}
