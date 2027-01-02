use serde::Serialize;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::{sleep, Duration};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

use super::diagnostics::DiagnosticsStore;

#[derive(Debug, Clone, Serialize)]
pub struct AdbDevice {
    pub serial: String,
    pub state: String,
    pub model: Option<String>,
    pub reverse_active: bool,
    pub is_wireless: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct WirelessAdbService {
    pub name: String,
    pub kind: String, // "pairing" | "connect"
    pub endpoint: String,
}

pub fn is_wireless_serial(serial: &str) -> bool {
    serial.contains(':') || serial.contains("_adb-tls-connect")
}

struct PersistentInputShell {
    serial: String,
    child: Child,
    stdin: ChildStdin,
}

pub struct AdbManager {
    pub adb_path: Option<PathBuf>,
    devices: Arc<Mutex<Vec<AdbDevice>>>,
    screen_sizes: Arc<Mutex<std::collections::HashMap<String, (u32, u32)>>>,
    input_shell: Mutex<Option<PersistentInputShell>>,
    diag: Arc<DiagnosticsStore>,
}

impl AdbManager {
    pub fn new(diag: Arc<DiagnosticsStore>) -> Self {
        let adb_path = find_adb_binary();
        if let Some(p) = &adb_path {
            diag.info("ADB", format!("Detected adb binary at {}", p.display()));
        } else {
            diag.warn("ADB", "adb binary not found on PATH or standard SDK locations; USB auto-tunnel disabled until installed");
        }
        Self {
            adb_path,
            devices: Arc::new(Mutex::new(Vec::new())),
            screen_sizes: Arc::new(Mutex::new(std::collections::HashMap::new())),
            input_shell: Mutex::new(None),
            diag,
        }
    }

    pub fn get_screen_size(&self, serial: Option<&str>) -> Option<(u32, u32)> {
        let adb = self.adb_path.as_ref()?;
        let target_serial = self.first_serial(serial).ok()?;
        if let Some(sz) = self.screen_sizes.lock().expect("screen_sizes lock").get(&target_serial).copied() {
            return Some(sz);
        }
        let mut cmd = Command::new(adb);
        cmd.args(["-s", &target_serial, "shell", "wm", "size"]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output().ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        // Prefer "Override size:" if present, else "Physical size:"
        let mut found: Option<(u32, u32)> = None;
        for line in text.lines() {
            if let Some(rhs) = line.split(':').nth(1) {
                let parts: Vec<&str> = rhs.trim().split('x').collect();
                if parts.len() == 2 {
                    if let (Ok(w), Ok(h)) = (parts[0].trim().parse::<u32>(), parts[1].trim().parse::<u32>()) {
                        if w >= 240 && h >= 240 {
                            found = Some((w, h));
                        }
                    }
                }
            }
        }
        if let Some(sz) = found {
            self.screen_sizes.lock().expect("screen_sizes lock").insert(target_serial, sz);
        }
        found
    }

    pub fn devices_snapshot(&self) -> Vec<AdbDevice> {
        self.devices.lock().expect("adb devices lock").clone()
    }

    /// Returns true only when at least one authorized ADB device is attached AND all of them
    /// use wireless debugging (`ip:port` or `_adb-tls-connect`) rather than a physical USB cable.
    pub fn active_devices_are_wireless_only(&self) -> bool {
        let g = self.devices.lock().expect("adb devices lock");
        let active: Vec<&AdbDevice> = g.iter().filter(|d| d.state == "device").collect();
        !active.is_empty() && active.iter().all(|d| d.is_wireless)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn inject_input(
        &self,
        serial: Option<&str>,
        kind: &str,
        x: i32,
        y: i32,
        x2: i32,
        y2: i32,
        text: &str,
        keycode: u32,
    ) -> Result<(), String> {
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found on PC".to_string())?;
        let target_serial = match serial {
            Some(s) if !s.trim().is_empty() => s.trim().to_string(),
            _ => self
                .devices
                .lock()
                .expect("adb devices lock")
                .iter()
                .find(|d| d.state == "device")
                .map(|d| d.serial.clone())
                .ok_or_else(|| "No authorized ADB device connected for Multi Control".to_string())?,
        };
        let shell_line = match kind {
            "tap" => format!("input tap {x} {y}\n"),
            "long_press" => format!("input swipe {x} {y} {x} {y} 520\n"),
            "swipe" => format!("input swipe {x} {y} {x2} {y2} 140\n"),
            "key" | "keyevent" => format!("input keyevent {keycode}\n"),
            "text" => {
                if text.is_empty() {
                    return Ok(());
                }
                // ADB `input text` only handles printable ASCII reliably; escape shell metacharacters.
                let mut escaped = String::with_capacity(text.len() * 2);
                for c in text.chars() {
                    if c == ' ' {
                        escaped.push_str("%s");
                    } else if c == '%' {
                        // ADB `input text` treats `%s` as space; avoid literal `%` expansion via fallback
                        continue;
                    } else if c.is_ascii_graphic() {
                        if matches!(c, '\\' | '\'' | '"' | ';' | '&' | '|' | '`' | '$' | '(' | ')' | '<' | '>' | '*' | '?' | '[' | ']' | '{' | '}' | '#' | '~' | '!') {
                            escaped.push('\\');
                        }
                        escaped.push(c);
                    }
                }
                if escaped.is_empty() {
                    return Err("Non-ASCII text requires clipboard paste on phone".to_string());
                }
                format!("input text {escaped}\n")
            }
            _ => return Err(format!("Unsupported Multi Control action: {kind}")),
        };

        let mut guard = self.input_shell.lock().expect("adb input_shell lock");
        let needs_spawn = match guard.as_mut() {
            Some(sh) if sh.serial == target_serial => {
                sh.child.try_wait().ok().flatten().is_some()
            }
            _ => true,
        };
        if needs_spawn {
            if let Some(mut old) = guard.take() {
                let _ = old.child.kill();
                let _ = old.child.wait();
            }
            let mut cmd = Command::new(adb);
            cmd.args(["-s", &target_serial, "shell"])
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            let mut child = cmd.spawn().map_err(|e| format!("adb shell spawn failed: {e}"))?;
            let stdin = child
                .stdin
                .take()
                .ok_or_else(|| "adb shell stdin unavailable".to_string())?;
            *guard = Some(PersistentInputShell {
                serial: target_serial.clone(),
                child,
                stdin,
            });
        }
        if let Some(sh) = guard.as_mut() {
            if sh.stdin.write_all(shell_line.as_bytes()).is_ok() && sh.stdin.flush().is_ok() {
                return Ok(());
            }
        }
        // Pipe broke — clear so next call respawns cleanly
        if let Some(mut old) = guard.take() {
            let _ = old.child.kill();
            let _ = old.child.wait();
        }
        Err("adb persistent input pipe closed — retrying on next event".to_string())
    }

    pub fn install_apk(&self, serial: Option<&str>, apk_path: &str) -> Result<String, String> {
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found on PC".to_string())?;
        let p = PathBuf::from(apk_path);
        if !p.exists() {
            return Err(format!("APK file not found: {apk_path}"));
        }
        let target_serial = self.first_serial(serial)?;
        let mut cmd = Command::new(adb);
        cmd.args(["-s", &target_serial, "install", "-r", apk_path]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output().map_err(|e| format!("adb install failed: {e}"))?;
        let combined = format!(
            "{} {}",
            String::from_utf8_lossy(&out.stdout).trim(),
            String::from_utf8_lossy(&out.stderr).trim()
        )
        .trim()
        .to_string();
        if out.status.success() && combined.contains("Success") {
            self.diag.info("APK", format!("Sideloaded {apk_path} onto {target_serial}"));
            Ok(format!("Installed {}", p.file_name().unwrap_or_default().to_string_lossy()))
        } else {
            Err(format!("APK install failed: {combined}"))
        }
    }

    pub fn list_user_packages(&self, serial: Option<&str>) -> Result<Vec<String>, String> {
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found on PC".to_string())?;
        let target_serial = self.first_serial(serial)?;
        let mut cmd = Command::new(adb);
        cmd.args(["-s", &target_serial, "shell", "pm", "list", "packages", "-3"]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output().map_err(|e| format!("pm list packages failed: {e}"))?;
        if !out.status.success() {
            return Err("Could not list installed apps via ADB".to_string());
        }
        let mut pkgs: Vec<String> = String::from_utf8_lossy(&out.stdout)
            .lines()
            .filter_map(|l| l.trim().strip_prefix("package:").map(|s| s.to_string()))
            .collect();
        pkgs.sort();
        Ok(pkgs)
    }

    pub fn pull_app_apk(&self, serial: Option<&str>, package: &str, dest_dir: &PathBuf) -> Result<String, String> {
        let pkg = package.trim();
        if !is_valid_android_package(pkg) {
            return Err(format!("Invalid Android package name: {pkg}"));
        }
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found on PC".to_string())?;
        let target_serial = self.first_serial(serial)?;
        let mut path_cmd = Command::new(adb);
        path_cmd.args(["-s", &target_serial, "shell", "pm", "path", pkg]);
        #[cfg(windows)]
        path_cmd.creation_flags(CREATE_NO_WINDOW);
        let out = path_cmd.output().map_err(|e| format!("pm path failed: {e}"))?;
        let remote_apk = String::from_utf8_lossy(&out.stdout)
            .lines()
            .find_map(|l| l.trim().strip_prefix("package:"))
            .map(|s| s.to_string())
            .ok_or_else(|| format!("No APK path returned for {pkg}"))?;

        let _ = std::fs::create_dir_all(dest_dir);
        let dest_file = dest_dir.join(format!("{pkg}.apk"));
        let mut pull_cmd = Command::new(adb);
        pull_cmd.args(["-s", &target_serial, "pull", &remote_apk, &dest_file.to_string_lossy()]);
        #[cfg(windows)]
        pull_cmd.creation_flags(CREATE_NO_WINDOW);
        let p_out = pull_cmd.output().map_err(|e| format!("adb pull failed: {e}"))?;
        if p_out.status.success() && dest_file.exists() {
            let dest_str = dest_file.to_string_lossy().to_string();
            self.diag.info("APK", format!("Backed up {package} -> {dest_str}"));
            Ok(dest_str)
        } else {
            Err(format!("APK backup failed: {}", String::from_utf8_lossy(&p_out.stderr)))
        }
    }

    fn first_serial(&self, serial: Option<&str>) -> Result<String, String> {
        match serial {
            Some(s) if !s.trim().is_empty() => Ok(s.trim().to_string()),
            _ => self
                .devices
                .lock()
                .expect("adb devices lock")
                .iter()
                .find(|d| d.state == "device")
                .map(|d| d.serial.clone())
                .ok_or_else(|| "No authorized ADB device connected".to_string()),
        }
    }

    pub fn discover_wireless_adb(&self) -> Result<Vec<WirelessAdbService>, String> {
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found on PC; install Android platform-tools".to_string())?;
        let mut cmd = Command::new(adb);
        cmd.args(["mdns", "services"]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output().map_err(|e| format!("adb mdns services failed: {e}"))?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                "adb mdns discovery unavailable on this ADB version".to_string()
            } else {
                stderr
            });
        }
        Ok(parse_adb_mdns_services(&stdout))
    }

    pub fn pair_wireless_adb(&self, host_port: &str, pairing_code: &str) -> Result<String, String> {
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found on PC; install Android platform-tools".to_string())?;
        let ep = host_port.trim();
        let code: String = pairing_code.chars().filter(|c| c.is_ascii_digit()).collect();
        if !ep.contains(':') || ep.contains(char::is_whitespace) {
            return Err("Enter a valid IP:Port from Android Wireless Debugging (e.g. 192.168.1.42:37123)".to_string());
        }
        if code.len() != 6 {
            return Err("Enter the 6-digit Wi-Fi pairing code shown on your phone".to_string());
        }
        let mut cmd = Command::new(adb);
        cmd.args(["pair", ep, &code]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output().map_err(|e| format!("adb pair failed: {e}"))?;
        let combined = format!(
            "{} {}",
            String::from_utf8_lossy(&out.stdout).trim(),
            String::from_utf8_lossy(&out.stderr).trim()
        )
        .trim()
        .to_string();
        if out.status.success() && combined.to_lowercase().contains("successfully paired") {
            self.diag.info("ADB", format!("Wireless ADB paired with {ep}"));
            Ok(combined)
        } else {
            Err(if combined.is_empty() {
                format!("Failed to pair with {ep}")
            } else {
                combined
            })
        }
    }

    pub fn connect_wireless_adb(&self, host_port: &str, listen_port: u16) -> Result<String, String> {
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found on PC; install Android platform-tools".to_string())?;
        let ep = host_port.trim();
        if !ep.contains(':') || ep.contains(char::is_whitespace) {
            return Err("Enter a valid IP:Port from the Wireless Debugging screen (e.g. 192.168.1.42:41234)".to_string());
        }
        let mut cmd = Command::new(adb);
        cmd.args(["connect", ep]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output().map_err(|e| format!("adb connect failed: {e}"))?;
        let combined = format!(
            "{} {}",
            String::from_utf8_lossy(&out.stdout).trim(),
            String::from_utf8_lossy(&out.stderr).trim()
        )
        .trim()
        .to_string();
        let low = combined.to_lowercase();
        if out.status.success() && (low.contains("connected to") || low.contains("already connected")) {
            self.diag.info("ADB", format!("Wireless ADB connected to {ep}"));
            let _ = self.probe_and_setup_tunnels(listen_port);
            Ok(combined)
        } else {
            Err(if combined.is_empty() {
                format!("Failed to connect to {ep}")
            } else {
                combined
            })
        }
    }

    pub fn probe_and_setup_tunnels(&self, port: u16) -> Vec<AdbDevice> {
        let Some(adb) = &self.adb_path else {
            return Vec::new();
        };
        let mut cmd = Command::new(adb);
        cmd.args(["devices", "-l"]);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd.output();
        let Ok(res) = out else {
            return Vec::new();
        };
        let parsed = parse_adb_devices_l(&String::from_utf8_lossy(&res.stdout));
        let mut updated = Vec::with_capacity(parsed.len());
        for mut dev in parsed {
            if dev.state == "device" {
                dev.reverse_active = setup_reverse_tunnel(adb, &dev.serial, port, &self.diag);
            }
            updated.push(dev);
        }
        *self.devices.lock().expect("adb devices lock") = updated.clone();
        updated
    }

    pub fn boost_permissions(&self, serial: Option<&str>) -> Result<Vec<String>, String> {
        let adb = self
            .adb_path
            .as_ref()
            .ok_or_else(|| "adb binary not found; install platform-tools or connect via USB".to_string())?;
        let target_serial = match serial {
            Some(s) if !s.trim().is_empty() => s.to_string(),
            _ => self
                .devices_snapshot()
                .into_iter()
                .find(|d| d.state == "device")
                .map(|d| d.serial)
                .ok_or_else(|| "No authorized USB Android device connected".to_string())?,
        };

        let cmds: &[(&str, &[&str])] = &[
            ("READ_CLIPBOARD appop", &["shell", "appops", "set", "io.bridgerdroid.app", "READ_CLIPBOARD", "allow"]),
            ("SYSTEM_ALERT_WINDOW appop", &["shell", "appops", "set", "io.bridgerdroid.app", "SYSTEM_ALERT_WINDOW", "allow"]),
            ("READ_LOGS permission", &["shell", "pm", "grant", "io.bridgerdroid.app", "android.permission.READ_LOGS"]),
            ("POST_NOTIFICATIONS permission", &["shell", "pm", "grant", "io.bridgerdroid.app", "android.permission.POST_NOTIFICATIONS"]),
            ("NotificationListener", &["shell", "cmd", "notification", "allow_listener", "io.bridgerdroid.app/io.bridgerdroid.app.modules.BridgeNotificationListener"]),
            ("Battery Unrestricted (Doze whitelist)", &["shell", "dumpsys", "deviceidle", "whitelist", "+io.bridgerdroid.app"]),
        ];

        let mut report = Vec::with_capacity(cmds.len());
        for (label, args) in cmds {
            let mut cmd = Command::new(adb);
            cmd.arg("-s").arg(&target_serial).args(*args);
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            match cmd.output() {
                Ok(out) if out.status.success() => {
                    let msg = format!("{label}: OK");
                    self.diag.info("ADB Booster", &msg);
                    report.push(msg);
                }
                Ok(out) => {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    let msg = format!("{label}: skipped ({err})");
                    self.diag.warn("ADB Booster", &msg);
                    report.push(msg);
                }
                Err(e) => {
                    let msg = format!("{label}: failed ({e})");
                    self.diag.warn("ADB Booster", &msg);
                    report.push(msg);
                }
            }
        }
        Ok(report)
    }

    pub fn start_tracker(self: Arc<Self>, port: u16) {
        tokio::spawn(async move {
            loop {
                if let Some(adb) = &self.adb_path {
                    // Only invoke `adb start-server` if 127.0.0.1:5037 is not already reachable,
                    // and detach stdio so adb's background daemon never holds pipe handles open.
                    if TcpStream::connect("127.0.0.1:5037").await.is_err() {
                        let adb_bin = adb.clone();
                        let _ = tokio::task::spawn_blocking(move || {
                            let mut cmd = Command::new(adb_bin);
                            cmd.arg("start-server")
                                .stdin(Stdio::null())
                                .stdout(Stdio::null())
                                .stderr(Stdio::null());
                            #[cfg(windows)]
                            cmd.creation_flags(CREATE_NO_WINDOW);
                            let _ = cmd.status();
                        })
                        .await;
                    }
                } else {
                    sleep(Duration::from_secs(10)).await;
                    continue;
                }

                match track_devices_loop(Arc::clone(&self), port).await {
                    Ok(()) => {}
                    Err(err) => {
                        self.diag.warn("ADB", format!("ADB track-devices disconnected: {err}; retrying in 3s"));
                    }
                }
                sleep(Duration::from_secs(3)).await;
            }
        });
    }
}

async fn track_devices_loop(mgr: Arc<AdbManager>, port: u16) -> Result<(), String> {
    let mut stream = TcpStream::connect("127.0.0.1:5037")
        .await
        .map_err(|e| format!("connect 127.0.0.1:5037: {e}"))?;

    let cmd = b"0012host:track-devices";
    stream
        .write_all(cmd)
        .await
        .map_err(|e| format!("write track-devices: {e}"))?;

    let mut status = [0u8; 4];
    stream
        .read_exact(&mut status)
        .await
        .map_err(|e| format!("read status: {e}"))?;
    if &status != b"OKAY" {
        return Err(format!("ADB rejected track-devices: {}", String::from_utf8_lossy(&status)));
    }

    mgr.diag.info("ADB", "Connected to local ADB daemon (host:track-devices)");

    loop {
        let mut len_hex = [0u8; 4];
        stream
            .read_exact(&mut len_hex)
            .await
            .map_err(|e| format!("read frame len: {e}"))?;
        let len_str = std::str::from_utf8(&len_hex).map_err(|_| "invalid hex len")?;
        let len = usize::from_str_radix(len_str, 16).map_err(|_| "bad hex len")?;
        if len > 65536 {
            return Err(format!("ADB track payload too large ({len} bytes)"));
        }
        let mut payload = vec![0u8; len];
        if len > 0 {
            stream
                .read_exact(&mut payload)
                .await
                .map_err(|e| format!("read payload: {e}"))?;
        }
        let text = String::from_utf8_lossy(&payload);
        let parsed = parse_adb_track_payload(&text);
        let adb_bin = mgr.adb_path.clone();
        let diag = mgr.diag.clone();
        let resolved = tokio::task::spawn_blocking(move || {
            let mut list = Vec::with_capacity(parsed.len());
            for mut dev in parsed {
                if dev.state == "device" {
                    if let Some(adb) = &adb_bin {
                        dev.reverse_active = setup_reverse_tunnel(adb, &dev.serial, port, &diag);
                    }
                }
                list.push(dev);
            }
            list
        })
        .await
        .unwrap_or_default();

        *mgr.devices.lock().expect("adb devices lock") = resolved;
    }
}

fn setup_reverse_tunnel(adb: &PathBuf, serial: &str, port: u16, diag: &DiagnosticsStore) -> bool {
    let spec = format!("tcp:{port}");
    let mut cmd = Command::new(adb);
    cmd.args(["-s", serial, "reverse", &spec, &spec]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let out = cmd.output();
    match out {
        Ok(res) if res.status.success() => {
            diag.info("ADB", format!("USB tunnel active: adb -s {serial} reverse {spec} -> {spec}"));
            true
        }
        Ok(res) => {
            let err = String::from_utf8_lossy(&res.stderr).trim().to_string();
            diag.warn("ADB", format!("adb reverse failed for {serial}: {err}"));
            false
        }
        Err(e) => {
            diag.warn("ADB", format!("adb reverse exec failed: {e}"));
            false
        }
    }
}

pub fn find_adb_binary() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join("adb.exe");
            if bundled.exists() {
                return Some(bundled);
            }
        }
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(if cfg!(windows) { "adb.exe" } else { "adb" });
            if candidate.exists() {
                return Some(candidate);
            }
        }
    }
    let mut candidates = Vec::new();
    #[cfg(windows)]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(format!(r"{local}\Android\Sdk\platform-tools\adb.exe"));
        }
        if let Ok(prof) = std::env::var("USERPROFILE") {
            candidates.push(format!(r"{prof}\AppData\Local\Android\Sdk\platform-tools\adb.exe"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            candidates.push(format!("{home}/Library/Android/sdk/platform-tools/adb"));
        }
        candidates.push("/opt/homebrew/bin/adb".to_string());
        candidates.push("/usr/local/bin/adb".to_string());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(home) = std::env::var("HOME") {
            candidates.push(format!("{home}/Android/Sdk/platform-tools/adb"));
        }
        candidates.push("/usr/bin/adb".to_string());
    }
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

pub fn is_valid_android_package(pkg: &str) -> bool {
    if pkg.is_empty() || pkg.len() > 160 {
        return false;
    }
    let parts: Vec<&str> = pkg.split('.').collect();
    if parts.len() < 2 {
        return false;
    }
    parts.iter().enumerate().all(|(i, seg)| {
        if seg.is_empty() {
            return false;
        }
        let first = seg.as_bytes()[0];
        let valid_first = if i == 0 {
            first.is_ascii_alphabetic()
        } else {
            first.is_ascii_alphanumeric() || first == b'_'
        };
        valid_first && seg.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    })
}

pub fn parse_adb_track_payload(text: &str) -> Vec<AdbDevice> {
    text.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let mut parts = trimmed.split_whitespace();
            let serial = parts.next()?.to_string();
            let state = parts.next()?.to_string();
            Some(AdbDevice {
                is_wireless: is_wireless_serial(&serial),
                serial,
                state,
                model: None,
                reverse_active: false,
            })
        })
        .collect()
}

pub fn parse_adb_devices_l(text: &str) -> Vec<AdbDevice> {
    text.lines()
        .skip(1)
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                return None;
            }
            let mut parts = trimmed.split_whitespace();
            let serial = parts.next()?.to_string();
            let state = parts.next()?.to_string();
            let model = parts
                .find(|p| p.starts_with("model:"))
                .map(|p| p.trim_start_matches("model:").to_string());
            Some(AdbDevice {
                is_wireless: is_wireless_serial(&serial),
                serial,
                state,
                model,
                reverse_active: false,
            })
        })
        .collect()
}

pub fn parse_adb_mdns_services(text: &str) -> Vec<WirelessAdbService> {
    text.lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with("List of discovered") {
                return None;
            }
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() < 3 {
                return None;
            }
            let name = parts[0].to_string();
            let svc = parts[1];
            let endpoint = parts[2].to_string();
            let kind = if svc.contains("_adb-tls-pairing") {
                "pairing"
            } else if svc.contains("_adb-tls-connect") {
                "connect"
            } else {
                return None;
            };
            if !endpoint.contains(':') {
                return None;
            }
            Some(WirelessAdbService {
                name,
                kind: kind.to_string(),
                endpoint,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_adb_devices_output() {
        let sample = "List of devices attached\nTEST_SERIAL_001            device product:f42xdd model:SM_E426B device:f42x transport_id:2\n";
        let list = parse_adb_devices_l(sample);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].serial, "TEST_SERIAL_001");
        assert_eq!(list[0].state, "device");
        assert_eq!(list[0].model.as_deref(), Some("SM_E426B"));
    }

    #[test]
    fn parses_mdns_wireless_adb_services() {
        let sample = "List of discovered mdns services\nadb-R9ZR90Q3WPD-rrWTtW\t_adb-tls-connect._tcp\t192.168.1.42:40123\nstudio-pair-123\t_adb-tls-pairing._tcp\t192.168.1.42:37891\nignored\t_adb._tcp\t192.168.1.42:5555\n";
        let list = parse_adb_mdns_services(sample);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].kind, "connect");
        assert_eq!(list[0].endpoint, "192.168.1.42:40123");
        assert_eq!(list[1].kind, "pairing");
        assert_eq!(list[1].endpoint, "192.168.1.42:37891");
    }
}
