use serde::Serialize;

#[cfg(windows)]
mod windows;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "linux")]
mod linux;

#[derive(Debug, Clone, Serialize)]
pub struct FirewallStatus {
    pub supported: bool,
    pub private_rule_present: bool,
    pub details: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct MediaSnapshot {
    pub is_playing: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub source_app: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioSessionDto {
    pub session_id: String,
    pub pid: u32,
    pub app_name: String,
    pub volume: f32,
    pub muted: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioEndpointDto {
    pub endpoint_id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct AudioMixerSnapshot {
    pub master_volume: f32,
    pub master_muted: bool,
    pub sessions: Vec<AudioSessionDto>,
    pub outputs: Vec<AudioEndpointDto>,
    pub inputs: Vec<AudioEndpointDto>,
}

#[derive(Debug, Clone, Default)]
pub struct RichToastAction {
    pub action_key: String,
    pub title: String,
    pub supports_inline_reply: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct VcamStatusDto {
    pub dll_built: bool,
    pub dll_registered: bool,
    pub session_active: bool,
    pub active: bool,
    pub frames_written: u64,
    pub width: u32,
    pub height: u32,
    pub dll_path: String,
    pub status_msg: String,
    pub session_error: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct RichToastPayload {
    pub notif_key: String,
    pub tag: String,
    pub group: String,
    pub attribution: String,
    pub title: String,
    pub body: String,
    pub app_logo_path: Option<String>,
    pub hero_image_path: Option<String>,
    pub silent: bool,
    pub progress_title: Option<String>,
    pub progress_value: Option<f32>,
    pub progress_indeterminate: bool,
    pub actions: Vec<RichToastAction>,
    pub is_phone_notification: bool,
    pub show_open_action: bool,
}

pub type ToastActionCallback = std::sync::Arc<dyn Fn(String, String, String) + Send + Sync>;

pub trait PlatformBackend: Send + Sync {
    fn platform_name(&self) -> &'static str;
    fn hostname(&self) -> String;
    fn check_firewall(&self, port: u16) -> FirewallStatus;
    fn ensure_private_firewall_rule(&self, port: u16) -> Result<String, String>;
    fn process_ram_mb(&self) -> f64;
    fn system_accent_hex(&self) -> Option<String>;
    fn is_launch_on_startup(&self) -> bool;
    fn set_launch_on_startup(&self, enabled: bool) -> Result<(), String>;
    fn send_unicode_text(&self, text: &str) -> Result<(), String>;
    fn try_acquire_single_instance(&self, on_wake: Box<dyn Fn() + Send + Sync>) -> bool;
    fn start_global_otp_hotkey(&self, on_hotkey: Box<dyn Fn() + Send + Sync>);

    // Phase 3: Native OLE Drag-and-Drop & CF_HDROP Clipboard Copy
    fn drag_file_out(&self, local_path: &str) -> Result<(), String>;
    fn start_native_file_drag(&self, local_path: &str) -> Result<(), String> {
        self.drag_file_out(local_path)
    }
    fn start_native_file_drag_with_hwnd(&self, _hwnd_raw: isize, local_path: &str) -> Result<(), String> {
        self.start_native_file_drag(local_path)
    }

    // Phase 4: Notifications, SMTC Media, Telemetry, Power
    fn show_native_toast(&self, title: &str, body: &str);
    fn show_rich_toast(&self, payload: RichToastPayload, on_action: Option<ToastActionCallback>) {
        let _ = on_action;
        self.show_native_toast(&payload.title, &payload.body);
    }
    fn remove_toast(&self, _tag: &str, _group: &str) {}
    fn clear_all_toasts(&self) {}
    fn pick_folder_dialog(&self) -> Option<String> {
        None
    }
    fn save_file_dialog(&self, _default_name: &str, _filter_label: &str, _filter_ext: &str) -> Option<String> {
        None
    }
    fn open_file_dialog(&self, _filter_label: &str, _filter_ext: &str) -> Option<String> {
        None
    }
    fn primary_mac_address(&self) -> Option<String> {
        None
    }
    fn start_multi_control_hotkey(&self, _on_toggle: Box<dyn Fn() + Send + Sync>) {}
    fn cursor_pos(&self) -> (i32, i32) {
        (0, 0)
    }
    fn virtual_screen_width(&self) -> i32 {
        1920
    }
    fn virtual_screen_bounds(&self) -> (i32, i32, i32, i32) {
        (0, 0, self.virtual_screen_width(), 1080)
    }
    fn start_pc_audio_loopback(
        &self,
        _sample_rate: u32,
        _on_pcm: std::sync::Arc<dyn Fn(Vec<u8>) + Send + Sync>,
    ) -> Result<(), String> {
        Err("WASAPI loopback not supported on this platform".to_string())
    }
    fn stop_pc_audio_loopback(&self) {}
    fn vcam_status(&self) -> VcamStatusDto {
        VcamStatusDto {
            status_msg: "Virtual Camera is Windows-only".to_string(),
            ..Default::default()
        }
    }
    fn register_vcam_dll(&self) -> Result<String, String> {
        Err("Virtual Camera is Windows-only".to_string())
    }
    fn start_vcam_session(&self) -> Result<String, String> {
        Err("Virtual Camera is Windows-only".to_string())
    }
    fn stop_vcam_session(&self) {}
    fn push_vcam_frame_jpeg(&self, _jpeg_bytes: &[u8], _flip_h: bool) {}
    fn ocr_image_file(&self, _path: &str) -> Result<String, String> {
        Err("Built-in OCR is currently Windows 11-only".to_string())
    }
    fn find_running_process(&self, _names: &[String]) -> Option<String> {
        None
    }
    fn list_waveout_devices(&self) -> Vec<String> {
        Vec::new()
    }
    fn start_clipboard_listener(&self, _on_change: std::sync::Arc<dyn Fn() + Send + Sync>) {}
    fn start_power_resume_listener(&self, _on_resume: Box<dyn Fn() + Send + Sync>) {}
    fn start_foreground_hook(&self, _on_change: std::sync::Arc<dyn Fn(String) + Send + Sync>) {}
    fn is_fullscreen_game_active(&self) -> bool {
        false
    }
    fn capture_screenshot_png(&self) -> Result<String, String> {
        Err("Screen capture is currently Windows-only".to_string())
    }
    fn capture_screen_jpeg(&self, _max_w: u32, _quality: u8) -> Result<(u32, u32, Vec<u8>), String> {
        Err("PC Second Screen capture is currently Windows-only".to_string())
    }
    fn release_stuck_modifiers(&self) {}
    fn mouse_move_abs(&self, _norm_x: f32, _norm_y: f32) -> Result<(), String> {
        Err("Absolute pointer positioning is not implemented on this platform".to_string())
    }
    fn trim_working_set(&self) {}
    fn set_taskbar_progress(&self, _hwnd_ptr: isize, _completed: u64, _total: u64) {}
    fn start_extra_hotkeys(
        &self,
        _on_screenshot_to_phone: Box<dyn Fn() + Send + Sync>,
        _on_paste_stack: Box<dyn Fn() + Send + Sync>,
    ) {
    }
    fn get_media_state(&self) -> MediaSnapshot;
    fn control_media(&self, action: &str) -> Result<(), String>;
    fn system_cpu_ram_pct(&self) -> (f32, f32);
    fn execute_power_action(&self, action: &str) -> Result<(), String>;

    // Phase 5: Audio Mixer, Foreground Context, Trackpad/Keyboard Input
    fn get_audio_mixer(&self) -> AudioMixerSnapshot;
    fn set_audio_session_volume(
        &self,
        target_id: &str,
        volume: Option<f32>,
        muted: Option<bool>,
    ) -> Result<(), String>;
    fn set_default_audio_output(&self, endpoint_id: &str) -> Result<(), String>;
    fn foreground_process_name(&self) -> String;
    fn mouse_move_rel(&self, dx: i32, dy: i32) -> Result<(), String>;
    fn mouse_button(&self, button: u32, pressed: bool) -> Result<(), String>;
    fn mouse_scroll(&self, dy: i32) -> Result<(), String>;
    fn send_vk_key(&self, vk: u16, pressed: bool) -> Result<(), String>;
    fn send_hotkey_combo(&self, combo: &str) -> Result<(), String>;
    fn play_mic_pcm(&self, _sample_rate: u32, _pcm_le16: &[u8]) {}
    fn play_mic_pcm_to(&self, sample_rate: u32, pcm_le16: &[u8], _target_substr: Option<&str>) {
        self.play_mic_pcm(sample_rate, pcm_le16);
    }
    fn stop_mic_playback(&self) {}
    fn play_phone_audio_pcm(&self, _sample_rate: u32, _pcm_le16: &[u8]) {}
    fn stop_phone_audio_playback(&self) {}
}

pub fn create_backend() -> Box<dyn PlatformBackend> {
    #[cfg(windows)]
    {
        Box::new(windows::WindowsBackend::new())
    }
    #[cfg(target_os = "macos")]
    {
        Box::new(macos::MacosBackend)
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(linux::LinuxBackend::new())
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        Box::new(FallbackBackend)
    }
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
struct FallbackBackend;

/// Shell-injection-free URL opener using Win32 ShellExecuteW on Windows (no `cmd /C start`!).
pub fn open_url_safe(raw_url: &str, allowed_schemes: &[&str]) -> Result<(), String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("Invalid URL".to_string());
    }
    let parsed = url::Url::parse(trimmed).map_err(|e| format!("Invalid URL: {e}"))?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if !allowed_schemes.iter().any(|s| *s == scheme) {
        return Err(format!("Disallowed URL scheme: {scheme}"));
    }
    open_target_native(parsed.as_str())
}

/// Shell-injection-free local file opener using Win32 ShellExecuteW on Windows (no `cmd /C start`!).
pub fn open_file_safe(path: &str) -> Result<(), String> {
    let p = std::path::PathBuf::from(path);
    if !p.exists() {
        return Err("File no longer exists on disk".to_string());
    }
    let s = p.to_string_lossy().to_string();
    if s.chars().any(|c| c.is_control()) {
        return Err("Invalid file path".to_string());
    }
    open_target_native(&s)
}

fn open_target_native(target: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use ::windows::core::PCWSTR;
        use ::windows::Win32::UI::Shell::ShellExecuteW;
        use ::windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let wide_open: Vec<u16> = std::ffi::OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let wide_target: Vec<u16> = std::ffi::OsStr::new(target).encode_wide().chain(Some(0)).collect();
        let res = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(wide_open.as_ptr()),
                PCWSTR(wide_target.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res.0 as isize) <= 32 {
            return Err(format!("ShellExecuteW failed (code {})", res.0 as isize));
        }
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("--")
            .arg(target)
            .spawn()
            .map_err(|e| format!("open failed: {e}"))?;
        Ok(())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("xdg-open failed: {e}"))?;
        Ok(())
    }
}

#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
impl PlatformBackend for FallbackBackend {
    fn platform_name(&self) -> &'static str {
        "linux"
    }
    fn hostname(&self) -> String {
        std::env::var("HOSTNAME").unwrap_or_else(|_| "BridgerDroid-PC".to_string())
    }
    fn check_firewall(&self, _port: u16) -> FirewallStatus {
        FirewallStatus {
            supported: false,
            private_rule_present: true,
            details: "Firewall probe not required on this platform".to_string(),
        }
    }
    fn ensure_private_firewall_rule(&self, _port: u16) -> Result<String, String> {
        Ok("Not applicable".to_string())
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
        Err("Not implemented on this platform".to_string())
    }
    fn try_acquire_single_instance(&self, _on_wake: Box<dyn Fn() + Send + Sync>) -> bool {
        true
    }
    fn start_global_otp_hotkey(&self, _on_hotkey: Box<dyn Fn() + Send + Sync>) {}
    fn drag_file_out(&self, _local_path: &str) -> Result<(), String> {
        Err("Native OLE drag not supported on Linux".to_string())
    }
    fn show_native_toast(&self, _title: &str, _body: &str) {}
    fn get_media_state(&self) -> MediaSnapshot {
        MediaSnapshot::default()
    }
    fn control_media(&self, _action: &str) -> Result<(), String> {
        Err("Media control not implemented".to_string())
    }
    fn system_cpu_ram_pct(&self) -> (f32, f32) {
        (0.0, 0.0)
    }
    fn execute_power_action(&self, _action: &str) -> Result<(), String> {
        Err("Power control not implemented".to_string())
    }
    fn get_audio_mixer(&self) -> AudioMixerSnapshot {
        AudioMixerSnapshot::default()
    }
    fn set_audio_session_volume(&self, _target_id: &str, _volume: Option<f32>, _muted: Option<bool>) -> Result<(), String> {
        Err("Audio mixer not implemented".to_string())
    }
    fn set_default_audio_output(&self, _endpoint_id: &str) -> Result<(), String> {
        Err("Output switcher not implemented".to_string())
    }
    fn foreground_process_name(&self) -> String {
        String::new()
    }
    fn mouse_move_rel(&self, _dx: i32, _dy: i32) -> Result<(), String> {
        Err("Input not implemented".to_string())
    }
    fn mouse_button(&self, _button: u32, _pressed: bool) -> Result<(), String> {
        Err("Input not implemented".to_string())
    }
    fn mouse_scroll(&self, _dy: i32) -> Result<(), String> {
        Err("Input not implemented".to_string())
    }
    fn send_vk_key(&self, _vk: u16, _pressed: bool) -> Result<(), String> {
        Err("Input not implemented".to_string())
    }
    fn send_hotkey_combo(&self, _combo: &str) -> Result<(), String> {
        Err("Input not implemented".to_string())
    }
}
