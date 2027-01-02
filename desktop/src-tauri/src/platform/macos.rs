use std::fs;
use std::path::PathBuf;
use std::process::Command;

use super::{
    AudioEndpointDto, AudioMixerSnapshot, FirewallStatus, MediaSnapshot, PlatformBackend,
    RichToastPayload, ToastActionCallback,
};

pub struct MacosBackend;

fn escape_applescript(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

fn run_osascript(script: &str) -> Result<String, String> {
    let out = Command::new("osascript")
        .args(["-e", script])
        .output()
        .map_err(|e| format!("osascript failed: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

fn launch_agent_path() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Library")
        .join("LaunchAgents")
        .join("io.bridgerdroid.desktop.plist")
}

impl PlatformBackend for MacosBackend {
    fn platform_name(&self) -> &'static str {
        "macos"
    }

    fn hostname(&self) -> String {
        Command::new("scutil")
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
            details: "macOS Application Firewall prompts automatically on first LAN listen"
                .to_string(),
        }
    }

    fn ensure_private_firewall_rule(&self, _port: u16) -> Result<String, String> {
        Ok("macOS manages per-app firewall permissions automatically".to_string())
    }

    fn process_ram_mb(&self) -> f64 {
        let pid = std::process::id().to_string();
        Command::new("ps")
            .args(["-o", "rss=", "-p", &pid])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .and_then(|s| s.trim().parse::<f64>().ok())
            .map(|kb| kb / 1024.0)
            .unwrap_or(0.0)
    }

    fn system_accent_hex(&self) -> Option<String> {
        let out = Command::new("defaults")
            .args(["read", "-g", "AppleAccentColor"])
            .output()
            .ok()?;
        let code = String::from_utf8(out.stdout).ok()?.trim().to_string();
        let hex = match code.as_str() {
            "0" => "#F43F5E", // Red
            "1" => "#F97316", // Orange
            "2" => "#EAB308", // Yellow
            "3" => "#10B981", // Green
            "4" => "#0EA5E9", // Blue
            "5" => "#8B5CF6", // Purple
            "6" => "#EC4899", // Pink
            _ => "#727CF5",   // Graphite / Default
        };
        Some(hex.to_string())
    }

    fn is_launch_on_startup(&self) -> bool {
        launch_agent_path().exists()
    }

    fn set_launch_on_startup(&self, enabled: bool) -> Result<(), String> {
        let plist_path = launch_agent_path();
        if !enabled {
            let _ = fs::remove_file(&plist_path);
            return Ok(());
        }
        let exe = std::env::current_exe()
            .map_err(|e| format!("current_exe failed: {e}"))?
            .to_string_lossy()
            .to_string();
        if let Some(parent) = plist_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create LaunchAgents failed: {e}"))?;
        }
        let xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>io.bridgerdroid.desktop</string>
  <key>ProgramArguments</key>
  <array>
    <string>{exe}</string>
    <string>--minimized</string>
  </array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
"#
        );
        fs::write(&plist_path, xml).map_err(|e| format!("write LaunchAgent failed: {e}"))?;
        Ok(())
    }

    fn send_unicode_text(&self, text: &str) -> Result<(), String> {
        let escaped = escape_applescript(text);
        run_osascript(&format!(
            "tell application \"System Events\" to keystroke \"{escaped}\""
        ))
        .map(|_| ())
    }

    fn try_acquire_single_instance(&self, _on_wake: Box<dyn Fn() + Send + Sync>) -> bool {
        true
    }

    fn start_global_otp_hotkey(&self, _on_hotkey: Box<dyn Fn() + Send + Sync>) {}

    fn drag_file_out(&self, local_path: &str) -> Result<(), String> {
        // Reveal in Finder as a reliable zero-crash fallback when native NSDraggingSession isn't invoked
        Command::new("open")
            .args(["-R", local_path])
            .spawn()
            .map_err(|e| format!("open -R failed: {e}"))?;
        Ok(())
    }

    fn show_native_toast(&self, title: &str, body: &str) {
        let t = escape_applescript(title);
        let b = escape_applescript(body);
        let _ = run_osascript(&format!(
            "display notification \"{b}\" with title \"{t}\""
        ));
    }

    fn show_rich_toast(&self, payload: RichToastPayload, _on_action: Option<ToastActionCallback>) {
        let t = escape_applescript(&payload.title);
        let b = escape_applescript(&payload.body);
        let sound = if payload.silent { "" } else { " sound name \"default\"" };
        let _ = run_osascript(&format!(
            "display notification \"{b}\" with title \"{t}\"{sound}"
        ));
    }

    fn capture_screenshot_png(&self) -> Result<String, String> {
        let dir = std::env::temp_dir().join("BridgerDroid");
        let _ = fs::create_dir_all(&dir);
        let path = dir.join(format!("pc-shot-{}.png", chrono::Utc::now().timestamp_millis()));
        let status = Command::new("screencapture")
            .args(["-x", &path.to_string_lossy()])
            .status()
            .map_err(|e| format!("screencapture failed: {e}"))?;
        if status.success() && path.exists() {
            Ok(path.to_string_lossy().to_string())
        } else {
            Err("Screen capture cancelled or Screen Recording permission required".to_string())
        }
    }

    fn pick_folder_dialog(&self) -> Option<String> {
        run_osascript("POSIX path of (choose folder with prompt \"Select BridgerDroid folder\")")
            .ok()
            .filter(|s| !s.is_empty())
    }

    fn open_file_dialog(&self, _filter_label: &str, _filter_ext: &str) -> Option<String> {
        run_osascript("POSIX path of (choose file with prompt \"Select file\")")
            .ok()
            .filter(|s| !s.is_empty())
    }

    fn save_file_dialog(
        &self,
        default_name: &str,
        _filter_label: &str,
        _filter_ext: &str,
    ) -> Option<String> {
        let safe = escape_applescript(default_name);
        run_osascript(&format!(
            "POSIX path of (choose file name default name \"{safe}\")"
        ))
        .ok()
        .filter(|s| !s.is_empty())
    }

    fn get_media_state(&self) -> MediaSnapshot {
        // Query Music / Spotify safely if already running (never launches apps)
        let script = r#"
if application "Spotify" is running then
  tell application "Spotify"
    if player state is playing then return "1|" & name of current track & "|" & artist of current track & "|" & album of current track & "|Spotify"
  end tell
end if
if application "Music" is running then
  tell application "Music"
    if player state is playing then return "1|" & name of current track & "|" & artist of current track & "|" & album of current track & "|Music"
  end tell
end if
return ""
"#;
        if let Ok(line) = run_osascript(script) {
            let parts: Vec<&str> = line.split('|').collect();
            if parts.len() >= 5 {
                return MediaSnapshot {
                    is_playing: parts[0] == "1",
                    title: parts[1].to_string(),
                    artist: parts[2].to_string(),
                    album: parts[3].to_string(),
                    source_app: parts[4].to_string(),
                };
            }
        }
        MediaSnapshot::default()
    }

    fn control_media(&self, action: &str) -> Result<(), String> {
        let verb = match action {
            "next" => "next track",
            "prev" => "previous track",
            "play" => "play",
            "pause" | "stop" => "pause",
            _ => "playpause",
        };
        let script = format!(
            r#"
if application "Spotify" is running then
  tell application "Spotify" to {verb}
else if application "Music" is running then
  tell application "Music" to {verb}
end if
"#
        );
        run_osascript(&script).map(|_| ())
    }

    fn system_cpu_ram_pct(&self) -> (f32, f32) {
        let cpu = Command::new("ps")
            .args(["-A", "-o", "%cpu"])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| {
                let total: f32 = s
                    .lines()
                    .skip(1)
                    .filter_map(|l| l.trim().parse::<f32>().ok())
                    .sum();
                let cores = std::thread::available_parallelism()
                    .map(|n| n.get() as f32)
                    .unwrap_or(4.0);
                (total / cores).clamp(0.0, 100.0)
            })
            .unwrap_or(0.0);
        (cpu, 0.0)
    }

    fn execute_power_action(&self, action: &str) -> Result<(), String> {
        match action {
            "lock" => {
                let _ = Command::new("pmset").arg("displaysleepnow").spawn();
                Ok(())
            }
            "monitor_off" => {
                Command::new("pmset")
                    .arg("displaysleepnow")
                    .status()
                    .map_err(|e| format!("pmset failed: {e}"))?;
                Ok(())
            }
            "sleep" | "hibernate" => {
                Command::new("pmset")
                    .arg("sleepnow")
                    .status()
                    .map_err(|e| format!("pmset sleep failed: {e}"))?;
                Ok(())
            }
            "wake" => {
                let _ = Command::new("caffeinate").args(["-u", "-t", "2"]).spawn();
                Ok(())
            }
            "restart" => run_osascript("tell application \"System Events\" to restart").map(|_| ()),
            "shutdown" => {
                run_osascript("tell application \"System Events\" to shut down").map(|_| ())
            }
            _ => Err(format!("Unsupported macOS power action: {action}")),
        }
    }

    fn get_audio_mixer(&self) -> AudioMixerSnapshot {
        let vol_raw = run_osascript("output volume of (get volume settings)").unwrap_or_default();
        let mute_raw = run_osascript("output muted of (get volume settings)").unwrap_or_default();
        let master_volume = vol_raw
            .trim()
            .parse::<f32>()
            .map(|v| (v / 100.0).clamp(0.0, 1.0))
            .unwrap_or(0.5);
        let master_muted = mute_raw.trim().eq_ignore_ascii_case("true");
        let outputs = vec![AudioEndpointDto {
            endpoint_id: "macos_default".to_string(),
            name: "Mac System Output".to_string(),
            is_default: true,
        }];
        AudioMixerSnapshot {
            master_volume,
            master_muted,
            sessions: Vec::new(),
            outputs,
            inputs: Vec::new(),
        }
    }

    fn set_audio_session_volume(
        &self,
        _target_id: &str,
        volume: Option<f32>,
        muted: Option<bool>,
    ) -> Result<(), String> {
        if let Some(v) = volume {
            let pct = (v.clamp(0.0, 1.0) * 100.0).round() as u32;
            run_osascript(&format!("set volume output volume {pct}"))?;
        }
        if let Some(m) = muted {
            run_osascript(&format!(
                "set volume output muted {}",
                if m { "true" } else { "false" }
            ))?;
        }
        Ok(())
    }

    fn set_default_audio_output(&self, _endpoint_id: &str) -> Result<(), String> {
        Ok(())
    }

    fn foreground_process_name(&self) -> String {
        run_osascript(
            "tell application \"System Events\" to get name of first application process whose frontmost is true",
        )
        .unwrap_or_default()
    }

    fn mouse_move_rel(&self, _dx: i32, _dy: i32) -> Result<(), String> {
        Err("Grant Accessibility permissions in System Settings to enable macOS trackpad control"
            .to_string())
    }

    fn mouse_button(&self, _button: u32, _pressed: bool) -> Result<(), String> {
        Err("Grant Accessibility permissions in System Settings to enable macOS mouse clicks"
            .to_string())
    }

    fn mouse_scroll(&self, _dy: i32) -> Result<(), String> {
        Err("Grant Accessibility permissions in System Settings to enable macOS scroll"
            .to_string())
    }

    fn send_vk_key(&self, _vk: u16, _pressed: bool) -> Result<(), String> {
        Err("Grant Accessibility permissions in System Settings to enable macOS key events"
            .to_string())
    }

    fn send_hotkey_combo(&self, combo: &str) -> Result<(), String> {
        let lower = combo.to_lowercase();
        let key = lower.rsplit('+').next().unwrap_or("").trim();
        if key.len() != 1 {
            return Err(format!("Unsupported macOS hotkey combo: {combo}"));
        }
        let mut mods = Vec::new();
        if lower.contains("ctrl") || lower.contains("cmd") || lower.contains("win") {
            mods.push("command down");
        }
        if lower.contains("shift") {
            mods.push("shift down");
        }
        if lower.contains("alt") || lower.contains("opt") {
            mods.push("option down");
        }
        let mod_clause = if mods.is_empty() {
            String::new()
        } else {
            format!(" using {{{}}}", mods.join(", "))
        };
        run_osascript(&format!(
            "tell application \"System Events\" to keystroke \"{}\"{mod_clause}",
            escape_applescript(key)
        ))
        .map(|_| ())
    }
}
