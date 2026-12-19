use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::core::config::app_data_dir;
use crate::core::diagnostics::DiagnosticsStore;
use crate::core::session::SessionManager;
use crate::platform::{AudioMixerSnapshot, PlatformBackend};
use crate::proto::v1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DockTile {
    pub id: String,
    pub label: String,
    pub icon: String,
    pub color: String,
    pub action_kind: String, // "hotkey" | "media" | "power" | "command" | "url" | "snippet" | "audio_output" | "telemetry"
    pub payload: String,
    pub confirm: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DockPage {
    pub id: String,
    pub name: String,
    pub match_process: Option<String>,
    pub cols: u32,
    pub tiles: Vec<DockTile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WhitelistedCommand {
    pub id: String,
    pub label: String,
    pub command: String,
    pub confirm: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DockConfig {
    pub revision: u64,
    pub context_auto_switch: bool,
    pub pages: Vec<DockPage>,
    pub whitelisted_commands: Vec<WhitelistedCommand>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StreamFrameDto {
    pub seq: u64,
    pub pts_us: u64,
    pub is_keyframe: bool,
    pub is_config: bool,
    pub width: u32,
    pub height: u32,
    pub nal_b64: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MicStatusDto {
    pub active: bool,
    pub sample_rate_hz: u32,
    pub vu_level_pct: f32,
    pub packets_received: u64,
    pub last_packet_unix: i64,
    pub monitor_enabled: bool,
    pub virtual_cable_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PeripheralsSnapshotDto {
    pub dock: DockConfig,
    pub mixer: AudioMixerSnapshot,
    pub active_foreground_process: String,
    pub mirroring_active: bool,
    pub webcam_active: bool,
    pub mic: MicStatusDto,
    pub latest_mirror_frame: Option<StreamFrameDto>,
    pub latest_camera_frame: Option<StreamFrameDto>,
    pub pc_cpu_pct: f32,
    pub pc_ram_pct: f32,
}

struct DockInner {
    config: DockConfig,
    config_path: PathBuf,
    mirror_seq: u64,
    cam_seq: u64,
    mirroring_active: bool,
    webcam_active: bool,
    latest_mirror_frame: Option<StreamFrameDto>,
    latest_camera_frame: Option<StreamFrameDto>,
    last_fg_proc: String,
    audio_cache: HashMap<String, usize>,
    mic_packets: u64,
    mic_vu_pct: f32,
    mic_sample_rate: u32,
    mic_last_unix: i64,
    mic_monitor_enabled: bool,
}

pub struct DockAndPeripheralsModule {
    session: Arc<SessionManager>,
    platform: Arc<dyn PlatformBackend>,
    diag: Arc<DiagnosticsStore>,
    inner: Arc<Mutex<DockInner>>,
}

impl DockAndPeripheralsModule {
    pub fn new(
        session: Arc<SessionManager>,
        platform: Arc<dyn PlatformBackend>,
        diag: Arc<DiagnosticsStore>,
    ) -> Arc<Self> {
        let config_path = app_data_dir().join("dock_config.json");
        let config = fs::read_to_string(&config_path)
            .ok()
            .and_then(|s| serde_json::from_str::<DockConfig>(&s).ok())
            .unwrap_or_else(default_dock_config);

        Arc::new(Self {
            session,
            platform,
            diag,
            inner: Arc::new(Mutex::new(DockInner {
                config,
                config_path,
                mirror_seq: 0,
                cam_seq: 0,
                mirroring_active: false,
                webcam_active: false,
                latest_mirror_frame: None,
                latest_camera_frame: None,
                last_fg_proc: String::new(),
                audio_cache: HashMap::new(),
                mic_packets: 0,
                mic_vu_pct: 0.0,
                mic_sample_rate: 16000,
                mic_last_unix: 0,
                mic_monitor_enabled: false,
            })),
        })
    }

    pub fn snapshot(&self) -> PeripheralsSnapshotDto {
        let (cpu, ram) = self.platform.system_cpu_ram_pct();
        let mixer = self.platform.get_audio_mixer();
        let virtual_cable_name = mixer.outputs.iter().find_map(|o| {
            let low = o.name.to_lowercase();
            if low.contains("cable") || low.contains("voicemeeter") || low.contains("virtual") {
                Some(o.name.clone())
            } else {
                None
            }
        });
        let now = chrono::Utc::now().timestamp();
        let g = self.inner.lock().expect("dock lock");
        let mic_active = g.mic_last_unix > 0 && now - g.mic_last_unix <= 3;
        PeripheralsSnapshotDto {
            dock: g.config.clone(),
            mixer,
            active_foreground_process: g.last_fg_proc.clone(),
            mirroring_active: g.mirroring_active,
            webcam_active: g.webcam_active,
            mic: MicStatusDto {
                active: mic_active,
                sample_rate_hz: g.mic_sample_rate,
                vu_level_pct: if mic_active { g.mic_vu_pct } else { 0.0 },
                packets_received: g.mic_packets,
                last_packet_unix: g.mic_last_unix,
                monitor_enabled: g.mic_monitor_enabled,
                virtual_cable_name,
            },
            latest_mirror_frame: g.latest_mirror_frame.clone(),
            latest_camera_frame: g.latest_camera_frame.clone(),
            pc_cpu_pct: cpu,
            pc_ram_pct: ram,
        }
    }

    pub fn save_dock_config(&self, mut next: DockConfig) -> Result<(), String> {
        let json = {
            let mut g = self.inner.lock().expect("dock lock");
            next.revision = g.config.revision + 1;
            let json = serde_json::to_string_pretty(&next)
                .map_err(|e| format!("serialize dock: {e}"))?;
            fs::write(&g.config_path, &json).map_err(|e| format!("save dock: {e}"))?;
            g.config = next.clone();
            json
        };
        let _ = self
            .session
            .send_payload_blocking(v1::envelope::Payload::DockLayout(v1::DockLayoutSync {
                json_config: json,
                revision: next.revision,
            }));
        self.diag.info("Dock", "Saved and synced custom PC Dock layout");
        Ok(())
    }

    pub fn push_dock_to_phone(&self) -> Result<(), String> {
        let (json, rev) = {
            let g = self.inner.lock().expect("dock lock");
            (
                serde_json::to_string(&g.config).map_err(|e| format!("json: {e}"))?,
                g.config.revision,
            )
        };
        self.session
            .send_payload_blocking(v1::envelope::Payload::DockLayout(v1::DockLayoutSync {
                json_config: json,
                revision: rev,
            }))
    }

    pub fn set_audio_volume(&self, target_id: String, volume: Option<f32>, muted: Option<bool>, set_default_output: bool) -> Result<(), String> {
        if set_default_output {
            self.platform.set_default_audio_output(&target_id)?;
        } else {
            self.platform.set_audio_session_volume(&target_id, volume, muted)?;
        }
        self.push_audio_mixer();
        Ok(())
    }

    pub fn push_audio_mixer(&self) {
        let snap = self.platform.get_audio_mixer();
        let _ = self
            .session
            .send_payload_blocking(v1::envelope::Payload::AudioMixerState(
                v1::AudioMixerState {
                    master_volume: snap.master_volume,
                    master_muted: snap.master_muted,
                    sessions: snap
                        .sessions
                        .into_iter()
                        .map(|s| v1::AudioSessionInfo {
                            session_id: s.session_id,
                            pid: s.pid,
                            app_name: s.app_name,
                            volume: s.volume,
                            muted: s.muted,
                        })
                        .collect(),
                    outputs: snap
                        .outputs
                        .into_iter()
                        .map(|o| v1::AudioEndpointInfo {
                            endpoint_id: o.endpoint_id,
                            name: o.name,
                            is_default: o.is_default,
                        })
                        .collect(),
                },
            ));
    }

    pub fn execute_power_action(&self, action: &str, command_id: Option<&str>) -> Result<(), String> {
        if action == "command" {
            let cid = command_id.unwrap_or("");
            let cmd_str = self
                .inner
                .lock()
                .expect("dock lock")
                .config
                .whitelisted_commands
                .iter()
                .find(|c| c.id == cid)
                .map(|c| c.command.clone())
                .ok_or_else(|| "Command is not in the approved whitelist".to_string())?;
            return run_whitelisted_command(&cmd_str);
        }
        self.platform.execute_power_action(action)
    }

    pub fn control_mirror(
        &self,
        start: bool,
        max_dimension: u32,
        max_fps: u32,
        bitrate_bps: u32,
        screen_off: bool,
        forward_audio: bool,
    ) -> Result<(), String> {
        self.inner.lock().expect("dock lock").mirroring_active = start;
        self.session
            .send_payload_blocking(v1::envelope::Payload::MirrorControl(v1::MirrorControl {
                start,
                max_dimension,
                max_fps,
                bitrate_bps,
                codec: "h264".to_string(),
                screen_off,
                forward_audio,
                request_idr: start,
            }))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn control_camera(
        &self,
        start: bool,
        lens: String,
        width: u32,
        height: u32,
        fps: u32,
        torch: bool,
        rotation_deg: u32,
        mirror_horizontal: bool,
    ) -> Result<(), String> {
        self.inner.lock().expect("dock lock").webcam_active = start;
        self.session
            .send_payload_blocking(v1::envelope::Payload::CameraControl(v1::CameraControl {
                start,
                lens,
                width,
                height,
                fps,
                bitrate_bps: 3_000_000,
                torch,
                exposure_comp: 0,
                rotation_deg,
                mirror_horizontal,
            }))
    }

    pub fn set_mic_monitor(&self, enabled: bool) {
        self.inner.lock().expect("dock lock").mic_monitor_enabled = enabled;
        if !enabled {
            self.platform.stop_mic_playback();
        }
    }

    pub fn control_mic(&self, start: bool, sample_rate: u32, gain: f32, mute: bool) -> Result<(), String> {
        {
            let mut g = self.inner.lock().expect("dock lock");
            if sample_rate > 0 {
                g.mic_sample_rate = sample_rate;
            }
            if !start {
                g.mic_last_unix = 0;
                g.mic_vu_pct = 0.0;
            }
        }
        if !start {
            self.platform.stop_mic_playback();
        }
        self.session
            .send_payload_blocking(v1::envelope::Payload::AudioControl(
                v1::AudioStreamControl {
                    direction: v1::AudioStreamDirection::AudioPhoneMicToPc as i32,
                    start,
                    sample_rate: sample_rate.max(16000),
                    channels: 1,
                    gain: gain.clamp(0.2, 4.0),
                    mute,
                    noise_suppress: true,
                },
            ))
    }

    pub fn send_input_to_phone(&self, kind: i32, dx: f32, dy: f32, button_or_key: u32, pressed: bool, text: String) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::InputEvent(v1::InputEvent {
                kind,
                dx,
                dy,
                button_or_key,
                pressed,
                text,
                pointer_id: 0,
                screen_w: 0,
                screen_h: 0,
            }))
    }

    pub fn start(self: Arc<Self>) {
        // Inbound commands from phone
        let me = Arc::clone(&self);
        let mut rx = self.session.subscribe_inbound();
        tokio::spawn(async move {
            loop {
                match rx.recv().await {
                    Ok(env) => match env.payload {
                        Some(v1::envelope::Payload::DockTrigger(trig)) => {
                            me.handle_dock_trigger(trig);
                        }
                        Some(v1::envelope::Payload::InputEvent(ev)) => {
                            me.handle_input_from_phone(ev);
                        }
                        Some(v1::envelope::Payload::AudioMixerCmd(cmd)) => {
                            let _ = me.set_audio_volume(
                                cmd.target_id,
                                cmd.volume,
                                cmd.muted,
                                cmd.set_default_output,
                            );
                        }
                        Some(v1::envelope::Payload::PowerCmd(cmd)) => {
                            let act = match v1::PowerAction::try_from(cmd.action) {
                                Ok(v1::PowerAction::PowerLock) => "lock",
                                Ok(v1::PowerAction::PowerSleep) => "sleep",
                                Ok(v1::PowerAction::PowerHibernate) => "hibernate",
                                Ok(v1::PowerAction::PowerRestart) => "restart",
                                Ok(v1::PowerAction::PowerShutdown) => "shutdown",
                                Ok(v1::PowerAction::PowerMonitorOff) => "monitor_off",
                                Ok(v1::PowerAction::PowerWakeScreen) => "wake",
                                Ok(v1::PowerAction::PowerRunWhitelistedCmd) => "command",
                                Err(_) => "lock",
                            };
                            let res = me.execute_power_action(act, Some(&cmd.command_id));
                            if let Err(e) = res {
                                me.diag.warn("Power", e);
                            }
                        }
                        Some(v1::envelope::Payload::MirrorVideo(frame)) => {
                            let mut g = me.inner.lock().expect("dock lock");
                            g.mirror_seq += 1;
                            let seq = g.mirror_seq;
                            g.latest_mirror_frame = Some(StreamFrameDto {
                                seq,
                                pts_us: frame.pts_us,
                                is_keyframe: frame.is_keyframe,
                                is_config: frame.is_config,
                                width: frame.width,
                                height: frame.height,
                                nal_b64: base64::engine::general_purpose::STANDARD.encode(frame.nal_data),
                            });
                        }
                        Some(v1::envelope::Payload::CameraVideo(frame)) => {
                            let mut g = me.inner.lock().expect("dock lock");
                            g.cam_seq += 1;
                            let seq = g.cam_seq;
                            g.latest_camera_frame = Some(StreamFrameDto {
                                seq,
                                pts_us: frame.pts_us,
                                is_keyframe: frame.is_keyframe,
                                is_config: frame.is_config,
                                width: frame.width,
                                height: frame.height,
                                nal_b64: base64::engine::general_purpose::STANDARD.encode(frame.nal_data),
                            });
                        }
                        Some(v1::envelope::Payload::TabHandoff(tab)) => {
                            if tab.url.starts_with("http://") || tab.url.starts_with("https://") {
                                let _ = open_url(&tab.url);
                                me.diag.info("TabHandoff", format!("Opened URL from phone: {}", tab.url));
                            }
                        }
                        Some(v1::envelope::Payload::AudioPacket(pkt)) => {
                            let is_mic = pkt.direction == v1::AudioStreamDirection::AudioPhoneMicToPc as i32;
                            let vu = if is_mic { compute_pcm16_vu_pct(&pkt.opus_frame) } else { 0.0 };
                            let now = chrono::Utc::now().timestamp();
                            let (monitor, sr) = {
                                let mut g = me.inner.lock().expect("dock lock");
                                *g.audio_cache.entry(format!("{:?}", pkt.direction)).or_insert(0) += 1;
                                if is_mic {
                                    g.mic_packets += 1;
                                    g.mic_vu_pct = vu;
                                    g.mic_last_unix = now;
                                }
                                (g.mic_monitor_enabled, g.mic_sample_rate)
                            };
                            if is_mic && monitor && !pkt.opus_frame.is_empty() {
                                me.platform.play_mic_pcm(sr.max(16000), &pkt.opus_frame);
                            }
                        }
                        _ => {}
                    },
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });

        // Foreground app context-aware Dock auto-switcher + mixer sync
        let me_ctx = Arc::clone(&self);
        tokio::spawn(async move {
            let mut ticks = 0u64;
            loop {
                tokio::time::sleep(Duration::from_millis(1200)).await;
                let proc_name = me_ctx.platform.foreground_process_name();
                let switch_page = {
                    let mut g = me_ctx.inner.lock().expect("dock lock");
                    if !proc_name.is_empty() && proc_name != g.last_fg_proc {
                        g.last_fg_proc = proc_name.clone();
                        if g.config.context_auto_switch {
                            let lower = proc_name.to_lowercase();
                            g.config.pages.iter().find_map(|p| {
                                p.match_process
                                    .as_deref()
                                    .filter(|m| !m.is_empty() && lower.contains(&m.to_lowercase()))
                                    .map(|_| p.id.clone())
                            })
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                };
                if me_ctx.session.snapshot().connected {
                    if let Some(page_id) = switch_page {
                        let _ = me_ctx.session.send_payload_blocking(
                            v1::envelope::Payload::DockContext(v1::DockContextSwitch {
                                active_process: proc_name,
                                matched_page_id: page_id,
                            }),
                        );
                    }
                    ticks += 1;
                    if ticks.is_multiple_of(4) {
                        me_ctx.push_audio_mixer();
                    }
                }
            }
        });
    }

    fn handle_dock_trigger(&self, trig: v1::DockTrigger) {
        self.diag.info(
            "Dock",
            format!("Tile '{}' ({})", trig.tile_id, trig.action_kind),
        );
        let res = match trig.action_kind.as_str() {
            "hotkey" => self.platform.send_hotkey_combo(&trig.payload_json),
            "media" => self.platform.control_media(&trig.payload_json),
            "power" => self.platform.execute_power_action(&trig.payload_json),
            "url" => open_url(&trig.payload_json),
            "snippet" => self.platform.send_unicode_text(&trig.payload_json),
            "audio_output" => self.platform.set_default_audio_output(&trig.payload_json),
            "command" => self.execute_power_action("command", Some(&trig.payload_json)),
            "sync_mixer" => {
                self.push_audio_mixer();
                Ok(())
            }
            _ => Err(format!("Unsupported action: {}", trig.action_kind)),
        };
        if let Err(e) = res {
            self.diag.warn("Dock", e);
        }
    }

    fn handle_input_from_phone(&self, ev: v1::InputEvent) {
        match v1::InputKind::try_from(ev.kind) {
            Ok(v1::InputKind::InputMouseMoveRel) => {
                let _ = self.platform.mouse_move_rel(ev.dx as i32, ev.dy as i32);
            }
            Ok(v1::InputKind::InputMouseButton) => {
                let _ = self.platform.mouse_button(ev.button_or_key, ev.pressed);
            }
            Ok(v1::InputKind::InputMouseScroll) => {
                let _ = self.platform.mouse_scroll(ev.dy as i32);
            }
            Ok(v1::InputKind::InputKeyEvent) => {
                let _ = self.platform.send_vk_key(ev.button_or_key as u16, ev.pressed);
            }
            Ok(v1::InputKind::InputTextUtf8) => {
                let _ = self.platform.send_unicode_text(&ev.text);
            }
            Ok(v1::InputKind::InputGesture) => {
                match ev.text.as_str() {
                    "task_view" => { let _ = self.platform.send_hotkey_combo("Win+Tab"); }
                    "desktop_left" => { let _ = self.platform.send_hotkey_combo("Ctrl+Win+Left"); }
                    "desktop_right" => { let _ = self.platform.send_hotkey_combo("Ctrl+Win+Right"); }
                    "copy" => { let _ = self.platform.send_hotkey_combo("Ctrl+C"); }
                    "paste" => { let _ = self.platform.send_hotkey_combo("Ctrl+V"); }
                    "next_slide" => { let _ = self.platform.send_hotkey_combo("Right"); }
                    "prev_slide" => { let _ = self.platform.send_hotkey_combo("Left"); }
                    "blank_screen" => { let _ = self.platform.send_hotkey_combo("B"); }
                    _ => {}
                }
            }
            _ => {}
        }
    }
}

fn compute_pcm16_vu_pct(bytes: &[u8]) -> f32 {
    if bytes.len() < 2 {
        return 0.0;
    }
    let mut sum_sq = 0.0f64;
    let mut count = 0usize;
    let mut i = 0usize;
    while i + 1 < bytes.len() {
        let s = i16::from_le_bytes([bytes[i], bytes[i + 1]]) as f64 / 32768.0;
        sum_sq += s * s;
        count += 1;
        i += 2;
    }
    if count == 0 {
        0.0
    } else {
        ((sum_sq / count as f64).sqrt() * 240.0).clamp(0.0, 100.0) as f32
    }
}

fn open_url(url: &str) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http/https URLs allowed".to_string());
    }
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| format!("open url: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(url).spawn().map_err(|e| format!("open url: {e}"))?;
        return Ok(());
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        Command::new("xdg-open").arg(url).spawn().map_err(|e| format!("open url: {e}"))?;
        Ok(())
    }
}

fn run_whitelisted_command(cmd_line: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", cmd_line])
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| format!("run command: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Command::new("sh")
            .args(["-c", cmd_line])
            .spawn()
            .map_err(|e| format!("run command: {e}"))?;
        Ok(())
    }
}

pub fn default_dock_config() -> DockConfig {
    DockConfig {
        revision: 1,
        context_auto_switch: true,
        pages: vec![
            DockPage {
                id: "essentials".to_string(),
                name: "Windows Essentials".to_string(),
                match_process: None,
                cols: 3,
                tiles: vec![
                    DockTile { id: "snip".into(), label: "Snipping Tool".into(), icon: "crop".into(), color: "#4F5DE8".into(), action_kind: "hotkey".into(), payload: "Win+Shift+S".into(), confirm: false },
                    DockTile { id: "lock".into(), label: "Lock PC".into(), icon: "lock".into(), color: "#DC2626".into(), action_kind: "power".into(), payload: "lock".into(), confirm: false },
                    DockTile { id: "mon_off".into(), label: "Monitor Off".into(), icon: "monitor".into(), color: "#334155".into(), action_kind: "power".into(), payload: "monitor_off".into(), confirm: false },
                    DockTile { id: "taskmgr".into(), label: "Task Manager".into(), icon: "activity".into(), color: "#0284C7".into(), action_kind: "hotkey".into(), payload: "Ctrl+Shift+Esc".into(), confirm: false },
                    DockTile { id: "emoji".into(), label: "Emoji Picker".into(), icon: "smile".into(), color: "#D97706".into(), action_kind: "hotkey".into(), payload: "Win+.".into(), confirm: false },
                    DockTile { id: "clip".into(), label: "Win Clipboard".into(), icon: "clipboard".into(), color: "#0D9488".into(), action_kind: "hotkey".into(), payload: "Win+V".into(), confirm: false },
                ],
            },
            DockPage {
                id: "media".to_string(),
                name: "Media & Audio".to_string(),
                match_process: Some("Spotify".to_string()),
                cols: 3,
                tiles: vec![
                    DockTile { id: "prev".into(), label: "Previous".into(), icon: "skip-back".into(), color: "#475569".into(), action_kind: "media".into(), payload: "prev".into(), confirm: false },
                    DockTile { id: "play".into(), label: "Play / Pause".into(), icon: "play".into(), color: "#16A34A".into(), action_kind: "media".into(), payload: "play_pause".into(), confirm: false },
                    DockTile { id: "next".into(), label: "Next Track".into(), icon: "skip-forward".into(), color: "#475569".into(), action_kind: "media".into(), payload: "next".into(), confirm: false },
                    DockTile { id: "mute".into(), label: "Mute PC".into(), icon: "volume-x".into(), color: "#B91C1C".into(), action_kind: "hotkey".into(), payload: "VolMute".into(), confirm: false },
                    DockTile { id: "vol_dn".into(), label: "Volume -".into(), icon: "volume-1".into(), color: "#1D4ED8".into(), action_kind: "hotkey".into(), payload: "VolDown".into(), confirm: false },
                    DockTile { id: "vol_up".into(), label: "Volume +".into(), icon: "volume-2".into(), color: "#1D4ED8".into(), action_kind: "hotkey".into(), payload: "VolUp".into(), confirm: false },
                ],
            },
            DockPage {
                id: "browser".to_string(),
                name: "Browser & Productivity".to_string(),
                match_process: Some("chrome".to_string()),
                cols: 3,
                tiles: vec![
                    DockTile { id: "new_tab".into(), label: "New Tab".into(), icon: "plus".into(), color: "#2563EB".into(), action_kind: "hotkey".into(), payload: "Ctrl+T".into(), confirm: false },
                    DockTile { id: "close_tab".into(), label: "Close Tab".into(), icon: "x".into(), color: "#DC2626".into(), action_kind: "hotkey".into(), payload: "Ctrl+W".into(), confirm: false },
                    DockTile { id: "reopen".into(), label: "Reopen Tab".into(), icon: "rotate-ccw".into(), color: "#7C3AED".into(), action_kind: "hotkey".into(), payload: "Ctrl+Shift+T".into(), confirm: false },
                    DockTile { id: "snap_l".into(), label: "Snap Left".into(), icon: "arrow-left".into(), color: "#0284C7".into(), action_kind: "hotkey".into(), payload: "Win+Left".into(), confirm: false },
                    DockTile { id: "snap_r".into(), label: "Snap Right".into(), icon: "arrow-right".into(), color: "#0284C7".into(), action_kind: "hotkey".into(), payload: "Win+Right".into(), confirm: false },
                    DockTile { id: "desk_r".into(), label: "Next Desktop".into(), icon: "layers".into(), color: "#0D9488".into(), action_kind: "hotkey".into(), payload: "Ctrl+Win+Right".into(), confirm: false },
                ],
            },
            DockPage {
                id: "meetings".to_string(),
                name: "Meetings & Calls".to_string(),
                match_process: Some("Teams".to_string()),
                cols: 3,
                tiles: vec![
                    DockTile { id: "mic_mute".into(), label: "Mute Mic".into(), icon: "mic-off".into(), color: "#DC2626".into(), action_kind: "hotkey".into(), payload: "Ctrl+Shift+M".into(), confirm: false },
                    DockTile { id: "cam_tog".into(), label: "Toggle Cam".into(), icon: "video".into(), color: "#2563EB".into(), action_kind: "hotkey".into(), payload: "Ctrl+Shift+O".into(), confirm: false },
                    DockTile { id: "hand".into(), label: "Raise Hand".into(), icon: "hand".into(), color: "#D97706".into(), action_kind: "hotkey".into(), payload: "Ctrl+Shift+K".into(), confirm: false },
                ],
            },
            DockPage {
                id: "dev".to_string(),
                name: "Developer & Creator".to_string(),
                match_process: Some("Code".to_string()),
                cols: 3,
                tiles: vec![
                    DockTile { id: "term".into(), label: "Terminal".into(), icon: "terminal".into(), color: "#0F172A".into(), action_kind: "hotkey".into(), payload: "Ctrl+`".into(), confirm: false },
                    DockTile { id: "comment".into(), label: "Toggle Comment".into(), icon: "code".into(), color: "#6366F1".into(), action_kind: "hotkey".into(), payload: "Ctrl+/".into(), confirm: false },
                    DockTile { id: "format".into(), label: "Format Doc".into(), icon: "wand".into(), color: "#059669".into(), action_kind: "hotkey".into(), payload: "Shift+Alt+F".into(), confirm: false },
                    DockTile { id: "undo".into(), label: "Undo".into(), icon: "undo".into(), color: "#475569".into(), action_kind: "hotkey".into(), payload: "Ctrl+Z".into(), confirm: false },
                    DockTile { id: "redo".into(), label: "Redo".into(), icon: "redo".into(), color: "#475569".into(), action_kind: "hotkey".into(), payload: "Ctrl+Y".into(), confirm: false },
                    DockTile { id: "save".into(), label: "Save All".into(), icon: "save".into(), color: "#2563EB".into(), action_kind: "hotkey".into(), payload: "Ctrl+K".into(), confirm: false },
                ],
            },
        ],
        whitelisted_commands: vec![
            WhitelistedCommand {
                id: "open_downloads".to_string(),
                label: "Open Downloads Folder".to_string(),
                command: "explorer.exe shell:Downloads".to_string(),
                confirm: false,
            },
            WhitelistedCommand {
                id: "open_wt".to_string(),
                label: "Launch Windows Terminal".to_string(),
                command: "wt.exe".to_string(),
                confirm: false,
            },
        ],
    }
}
