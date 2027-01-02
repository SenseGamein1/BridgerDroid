use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use super::{
    AudioEndpointDto, AudioMixerSnapshot, AudioSessionDto, FirewallStatus, MediaSnapshot,
    PlatformBackend, RichToastPayload, ToastActionCallback,
};

pub struct LinuxBackend {
    prev_cpu: Mutex<Option<(u64, u64)>>,
}

impl LinuxBackend {
    pub fn new() -> Self {
        Self {
            prev_cpu: Mutex::new(None),
        }
    }
}

fn cmd_exists(bin: &str) -> bool {
    Command::new("sh")
        .args(["-c", &format!("command -v {bin} >/dev/null 2>&1")])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn run_out(bin: &str, args: &[&str]) -> Option<String> {
    Command::new(bin)
        .args(args)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
}

fn autostart_desktop_path() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from(".config"))
        .join("autostart")
        .join("bridgerdroid.desktop")
}

fn read_proc_cpu_sample() -> Option<(u64, u64)> {
    let text = fs::read_to_string("/proc/stat").ok()?;
    let line = text.lines().next()?;
    let vals: Vec<u64> = line
        .split_whitespace()
        .skip(1)
        .filter_map(|v| v.parse::<u64>().ok())
        .collect();
    if vals.len() < 4 {
        return None;
    }
    let idle = vals[3] + vals.get(4).copied().unwrap_or(0);
    let total: u64 = vals.iter().sum();
    Some((idle, total))
}

fn read_mem_pct() -> f32 {
    let text = match fs::read_to_string("/proc/meminfo") {
        Ok(t) => t,
        Err(_) => return 0.0,
    };
    let mut total = 0f32;
    let mut avail = 0f32;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("MemTotal:") {
            total = rest.split_whitespace().next().and_then(|s| s.parse().ok()).unwrap_or(0.0);
        } else if let Some(rest) = line.strip_prefix("MemAvailable:") {
            avail = rest.split_whitespace().next().and_then(|s| s.parse().ok()).unwrap_or(0.0);
        }
    }
    if total > 0.0 {
        (((total - avail) / total) * 100.0).clamp(0.0, 100.0)
    } else {
        0.0
    }
}

fn parse_pactl_pct(text: &str) -> Option<f32> {
    for tok in text.split_whitespace() {
        if let Some(num) = tok.strip_suffix('%') {
            if let Ok(pct) = num.parse::<f32>() {
                return Some((pct / 100.0).clamp(0.0, 1.5));
            }
        }
    }
    None
}

fn parse_pactl_sinks(text: &str, default_sink: &str) -> Vec<AudioEndpointDto> {
    let mut out = Vec::new();
    for line in text.lines() {
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() >= 2 {
            let name = cols[1].trim();
            if !name.is_empty() {
                out.push(AudioEndpointDto {
                    endpoint_id: name.to_string(),
                    name: name.to_string(),
                    is_default: name == default_sink,
                });
            }
        }
    }
    out
}

fn parse_pactl_sink_inputs(text: &str) -> Vec<AudioSessionDto> {
    let mut sessions = Vec::new();
    let mut cur_id = String::new();
    let mut cur_pid = 0u32;
    let mut cur_name = String::new();
    let mut cur_vol = 1.0f32;
    let mut cur_muted = false;

    let flush = |id: &mut String, pid: &mut u32, name: &mut String, vol: &mut f32, muted: &mut bool, out: &mut Vec<AudioSessionDto>| {
        if !id.is_empty() {
            out.push(AudioSessionDto {
                session_id: id.clone(),
                pid: *pid,
                app_name: if name.is_empty() { format!("App #{}", id) } else { name.clone() },
                volume: *vol,
                muted: *muted,
            });
            id.clear();
            *pid = 0;
            name.clear();
            *vol = 1.0;
            *muted = false;
        }
    };

    for raw in text.lines() {
        let line = raw.trim();
        if let Some(rest) = line.strip_prefix("Sink Input #") {
            flush(&mut cur_id, &mut cur_pid, &mut cur_name, &mut cur_vol, &mut cur_muted, &mut sessions);
            cur_id = rest.trim().to_string();
        } else if let Some(rest) = line.strip_prefix("Mute:") {
            cur_muted = rest.trim().eq_ignore_ascii_case("yes");
        } else if let Some(rest) = line.strip_prefix("Volume:") {
            if let Some(v) = parse_pactl_pct(rest) {
                cur_vol = v;
            }
        } else if let Some(rest) = line.strip_prefix("application.name = ") {
            cur_name = rest.trim().trim_matches('"').to_string();
        } else if let Some(rest) = line.strip_prefix("application.process.id = ") {
            cur_pid = rest.trim().trim_matches('"').parse().unwrap_or(0);
        }
    }
    flush(&mut cur_id, &mut cur_pid, &mut cur_name, &mut cur_vol, &mut cur_muted, &mut sessions);
    sessions
}

fn map_vk_to_xdotool(vk: u16) -> Option<&'static str> {
    match vk {
        0x08 => Some("BackSpace"),
        0x09 => Some("Tab"),
        0x0D => Some("Return"),
        0x1B => Some("Escape"),
        0x20 => Some("space"),
        0x25 => Some("Left"),
        0x26 => Some("Up"),
        0x27 => Some("Right"),
        0x28 => Some("Down"),
        0x2E => Some("Delete"),
        0x5B => Some("Super_L"),
        _ => None,
    }
}

impl PlatformBackend for LinuxBackend {
    fn platform_name(&self) -> &'static str {
        "linux"
    }

    fn hostname(&self) -> String {
        fs::read_to_string("/etc/hostname")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| std::env::var("HOSTNAME").ok())
            .unwrap_or_else(|| "Linux-PC".to_string())
    }

    fn check_firewall(&self, port: u16) -> FirewallStatus {
        if cmd_exists("ufw") {
            let status = run_out("ufw", &["status"]).unwrap_or_default();
            if status.contains("inactive") {
                return FirewallStatus {
                    supported: true,
                    private_rule_present: true,
                    details: "UFW is inactive — local LAN traffic allowed".to_string(),
                };
            }
            let ok = status.contains(&port.to_string());
            return FirewallStatus {
                supported: true,
                private_rule_present: ok,
                details: if ok {
                    format!("UFW allows port {port}")
                } else {
                    format!("Run: sudo ufw allow {port}/tcp && sudo ufw allow 53318/tcp")
                },
            };
        }
        FirewallStatus {
            supported: true,
            private_rule_present: true,
            details: "No blocking UFW rule detected".to_string(),
        }
    }

    fn ensure_private_firewall_rule(&self, port: u16) -> Result<String, String> {
        if cmd_exists("ufw") && cmd_exists("pkexec") {
            let script = format!("ufw allow {port}/tcp && ufw allow 53318/tcp && ufw allow 53326/tcp && ufw allow {port}/udp");
            let status = Command::new("pkexec")
                .args(["sh", "-c", &script])
                .status()
                .map_err(|e| format!("pkexec ufw failed: {e}"))?;
            if status.success() {
                return Ok(format!("Allowed ports {port}/53318/53326 in UFW"));
            }
        }
        Err(format!("Please run: sudo ufw allow {port}/tcp && sudo ufw allow 53318/tcp && sudo ufw allow 53326/tcp"))
    }

    fn process_ram_mb(&self) -> f64 {
        let Ok(text) = fs::read_to_string("/proc/self/status") else {
            return 0.0;
        };
        for line in text.lines() {
            if let Some(rest) = line.strip_prefix("VmRSS:") {
                if let Some(kb) = rest.split_whitespace().next().and_then(|s| s.parse::<f64>().ok()) {
                    return kb / 1024.0;
                }
            }
        }
        0.0
    }

    fn system_accent_hex(&self) -> Option<String> {
        None
    }

    fn is_launch_on_startup(&self) -> bool {
        autostart_desktop_path().exists()
    }

    fn set_launch_on_startup(&self, enabled: bool) -> Result<(), String> {
        let path = autostart_desktop_path();
        if !enabled {
            let _ = fs::remove_file(&path);
            return Ok(());
        }
        let exe = std::env::current_exe()
            .map_err(|e| format!("current_exe failed: {e}"))?
            .to_string_lossy()
            .to_string();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create autostart dir failed: {e}"))?;
        }
        let content = format!(
            "[Desktop Entry]\nType=Application\nName=BridgerDroid\nExec=\"{exe}\" --minimized\nX-GNOME-Autostart-enabled=true\n"
        );
        fs::write(&path, content).map_err(|e| format!("write desktop entry failed: {e}"))?;
        Ok(())
    }

    fn send_unicode_text(&self, text: &str) -> Result<(), String> {
        if cmd_exists("wtype") {
            let st = Command::new("wtype")
                .arg(text)
                .status()
                .map_err(|e| format!("wtype failed: {e}"))?;
            if st.success() {
                return Ok(());
            }
        }
        if cmd_exists("xdotool") {
            let st = Command::new("xdotool")
                .args(["type", "--clearmodifiers", "--delay", "0", text])
                .status()
                .map_err(|e| format!("xdotool failed: {e}"))?;
            if st.success() {
                return Ok(());
            }
        }
        Err("Install xdotool (X11) or wtype (Wayland) for keyboard injection".to_string())
    }

    fn try_acquire_single_instance(&self, _on_wake: Box<dyn Fn() + Send + Sync>) -> bool {
        true
    }

    fn start_global_otp_hotkey(&self, _on_hotkey: Box<dyn Fn() + Send + Sync>) {}

    fn drag_file_out(&self, local_path: &str) -> Result<(), String> {
        let dir = Path::new(local_path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| local_path.to_string());
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("xdg-open failed: {e}"))?;
        Ok(())
    }

    fn show_native_toast(&self, title: &str, body: &str) {
        if cmd_exists("notify-send") {
            let _ = Command::new("notify-send")
                .args(["--app-name=BridgerDroid", title, body])
                .spawn();
        }
    }

    fn show_rich_toast(&self, payload: RichToastPayload, _on_action: Option<ToastActionCallback>) {
        if cmd_exists("notify-send") {
            let mut cmd = Command::new("notify-send");
            cmd.arg("--app-name=BridgerDroid");
            if let Some(icon) = payload.app_logo_path.as_deref() {
                if Path::new(icon).exists() {
                    cmd.args(["--icon", icon]);
                }
            }
            cmd.args([&payload.title, &payload.body]);
            let _ = cmd.spawn();
        }
    }

    fn pick_folder_dialog(&self) -> Option<String> {
        if cmd_exists("zenity") {
            return run_out("zenity", &["--file-selection", "--directory"])
                .filter(|s| !s.is_empty());
        }
        None
    }

    fn open_file_dialog(&self, _filter_label: &str, _filter_ext: &str) -> Option<String> {
        if cmd_exists("zenity") {
            return run_out("zenity", &["--file-selection"]).filter(|s| !s.is_empty());
        }
        None
    }

    fn save_file_dialog(
        &self,
        default_name: &str,
        _filter_label: &str,
        _filter_ext: &str,
    ) -> Option<String> {
        if cmd_exists("zenity") {
            return run_out(
                "zenity",
                &["--file-selection", "--save", "--filename", default_name],
            )
            .filter(|s| !s.is_empty());
        }
        None
    }

    fn capture_screenshot_png(&self) -> Result<String, String> {
        let dir = std::env::temp_dir().join("bridgerdroid");
        let _ = fs::create_dir_all(&dir);
        let path = dir.join(format!("pc-shot-{}.png", chrono::Utc::now().timestamp_millis()));
        let path_str = path.to_string_lossy().to_string();
        if cmd_exists("grim") {
            let st = Command::new("grim").arg(&path_str).status().map_err(|e| e.to_string())?;
            if st.success() && path.exists() {
                return Ok(path_str);
            }
        }
        if cmd_exists("scrot") {
            let st = Command::new("scrot").arg(&path_str).status().map_err(|e| e.to_string())?;
            if st.success() && path.exists() {
                return Ok(path_str);
            }
        }
        Err("Install grim (Wayland) or scrot (X11) for screenshot capture".to_string())
    }

    fn get_media_state(&self) -> MediaSnapshot {
        if !cmd_exists("playerctl") {
            return MediaSnapshot::default();
        }
        let status = run_out("playerctl", &["status"]).unwrap_or_default();
        let meta = run_out(
            "playerctl",
            &["metadata", "--format", "{{title}}|{{artist}}|{{album}}|{{playerName}}"],
        )
        .unwrap_or_default();
        let parts: Vec<&str> = meta.split('|').collect();
        if parts.len() >= 4 {
            MediaSnapshot {
                is_playing: status.eq_ignore_ascii_case("Playing"),
                title: parts[0].to_string(),
                artist: parts[1].to_string(),
                album: parts[2].to_string(),
                source_app: parts[3].to_string(),
            }
        } else {
            MediaSnapshot::default()
        }
    }

    fn control_media(&self, action: &str) -> Result<(), String> {
        if !cmd_exists("playerctl") {
            return Err("Install playerctl for MPRIS media control".to_string());
        }
        let verb = match action {
            "next" => "next",
            "prev" => "previous",
            "play" => "play",
            "pause" | "stop" => "pause",
            _ => "play-pause",
        };
        Command::new("playerctl")
            .arg(verb)
            .status()
            .map_err(|e| format!("playerctl failed: {e}"))?;
        Ok(())
    }

    fn system_cpu_ram_pct(&self) -> (f32, f32) {
        let ram = read_mem_pct();
        let mut cpu = 0.0f32;
        if let Some((idle, total)) = read_proc_cpu_sample() {
            let mut prev = self.prev_cpu.lock().expect("cpu lock");
            if let Some((pi, pt)) = *prev {
                let dt = total.saturating_sub(pt);
                let di = idle.saturating_sub(pi);
                if dt > 0 {
                    cpu = (((dt.saturating_sub(di)) as f32 / dt as f32) * 100.0).clamp(0.0, 100.0);
                }
            }
            *prev = Some((idle, total));
        }
        (cpu, ram)
    }

    fn execute_power_action(&self, action: &str) -> Result<(), String> {
        let status = match action {
            "lock" => Command::new("loginctl").arg("lock-session").status(),
            "sleep" | "hibernate" => Command::new("systemctl").arg("suspend").status(),
            "monitor_off" => Command::new("xset").args(["dpms", "force", "off"]).status(),
            "restart" => Command::new("systemctl").arg("reboot").status(),
            "shutdown" => Command::new("systemctl").arg("poweroff").status(),
            "wake" => return Ok(()),
            _ => return Err(format!("Unsupported Linux power action: {action}")),
        };
        match status {
            Ok(s) if s.success() => Ok(()),
            Ok(s) => Err(format!("Power command exited with {s}")),
            Err(e) => Err(format!("Power command failed: {e}")),
        }
    }

    fn get_audio_mixer(&self) -> AudioMixerSnapshot {
        if !cmd_exists("pactl") {
            return AudioMixerSnapshot::default();
        }
        let default_sink = run_out("pactl", &["get-default-sink"]).unwrap_or_default();
        let vol_txt = run_out("pactl", &["get-sink-volume", "@DEFAULT_SINK@"]).unwrap_or_default();
        let mute_txt = run_out("pactl", &["get-sink-mute", "@DEFAULT_SINK@"]).unwrap_or_default();
        let sinks_txt = run_out("pactl", &["list", "short", "sinks"]).unwrap_or_default();
        let inputs_txt = run_out("pactl", &["list", "sink-inputs"]).unwrap_or_default();
        AudioMixerSnapshot {
            master_volume: parse_pactl_pct(&vol_txt).unwrap_or(0.5),
            master_muted: mute_txt.contains("yes"),
            sessions: parse_pactl_sink_inputs(&inputs_txt),
            outputs: parse_pactl_sinks(&sinks_txt, &default_sink),
            inputs: Vec::new(),
        }
    }

    fn set_audio_session_volume(
        &self,
        target_id: &str,
        volume: Option<f32>,
        muted: Option<bool>,
    ) -> Result<(), String> {
        if !cmd_exists("pactl") {
            return Err("Install pactl (pipewire-pulse / pulseaudio-utils)".to_string());
        }
        let is_master = target_id == "__master__";
        if let Some(v) = volume {
            let pct = format!("{}%", (v.clamp(0.0, 1.5) * 100.0).round() as u32);
            let args = if is_master {
                vec!["set-sink-volume", "@DEFAULT_SINK@", &pct]
            } else {
                vec!["set-sink-input-volume", target_id, &pct]
            };
            Command::new("pactl").args(args).status().map_err(|e| e.to_string())?;
        }
        if let Some(m) = muted {
            let flag = if m { "1" } else { "0" };
            let args = if is_master {
                vec!["set-sink-mute", "@DEFAULT_SINK@", flag]
            } else {
                vec!["set-sink-input-mute", target_id, flag]
            };
            Command::new("pactl").args(args).status().map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    fn set_default_audio_output(&self, endpoint_id: &str) -> Result<(), String> {
        if !cmd_exists("pactl") {
            return Err("Install pactl".to_string());
        }
        Command::new("pactl")
            .args(["set-default-sink", endpoint_id])
            .status()
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    fn foreground_process_name(&self) -> String {
        if cmd_exists("xdotool") {
            if let Some(pid) = run_out("xdotool", &["getactivewindow", "getwindowpid"]) {
                if let Ok(comm) = fs::read_to_string(format!("/proc/{pid}/comm")) {
                    return comm.trim().to_string();
                }
            }
        }
        String::new()
    }

    fn mouse_move_rel(&self, dx: i32, dy: i32) -> Result<(), String> {
        if cmd_exists("xdotool") {
            Command::new("xdotool")
                .args(["mousemove_relative", "--", &dx.to_string(), &dy.to_string()])
                .status()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
        Err("Install xdotool for mouse input on X11".to_string())
    }

    fn mouse_button(&self, button: u32, pressed: bool) -> Result<(), String> {
        if cmd_exists("xdotool") {
            let b = match button {
                1 => "3",
                2 => "2",
                _ => "1",
            };
            let act = if pressed { "mousedown" } else { "mouseup" };
            Command::new("xdotool")
                .args([act, b])
                .status()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
        Err("Install xdotool for mouse clicks on X11".to_string())
    }

    fn mouse_scroll(&self, dy: i32) -> Result<(), String> {
        if cmd_exists("xdotool") {
            let btn = if dy >= 0 { "4" } else { "5" };
            let clicks = (dy.abs() / 60).clamp(1, 5);
            for _ in 0..clicks {
                let _ = Command::new("xdotool").args(["click", btn]).status();
            }
            return Ok(());
        }
        Err("Install xdotool for scrolling on X11".to_string())
    }

    fn send_vk_key(&self, vk: u16, pressed: bool) -> Result<(), String> {
        if let Some(key) = map_vk_to_xdotool(vk) {
            if cmd_exists("xdotool") {
                let act = if pressed { "keydown" } else { "keyup" };
                Command::new("xdotool")
                    .args([act, key])
                    .status()
                    .map_err(|e| e.to_string())?;
                return Ok(());
            }
        }
        Err("Key event requires xdotool on X11".to_string())
    }

    fn send_hotkey_combo(&self, combo: &str) -> Result<(), String> {
        if !cmd_exists("xdotool") {
            return Err("Install xdotool for hotkeys on X11".to_string());
        }
        let mapped: Vec<String> = combo
            .split('+')
            .map(|p| match p.trim().to_lowercase().as_str() {
                "ctrl" | "control" => "ctrl".to_string(),
                "alt" => "alt".to_string(),
                "shift" => "shift".to_string(),
                "win" | "super" | "cmd" => "super".to_string(),
                "esc" => "Escape".to_string(),
                "period" | "." => "period".to_string(),
                other => other.to_string(),
            })
            .collect();
        Command::new("xdotool")
            .args(["key", "--clearmodifiers", &mapped.join("+")])
            .status()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}
