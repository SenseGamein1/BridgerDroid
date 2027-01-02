use std::collections::HashMap;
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
use crate::platform::{AudioMixerSnapshot, PlatformBackend, VcamStatusDto};
use tauri::{AppHandle, Emitter, Manager};

use crate::proto::v1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DockTile {
    pub id: String,
    pub label: String,
    pub icon: String,
    pub color: String,
    pub action_kind: String, // "hotkey" | "media" | "power" | "command" | "url" | "snippet" | "audio_output" | "telemetry" | "termux"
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
    pub noise_suppress: bool,
    pub route_target: String,
    pub virtual_cable_name: Option<String>,
    pub virtual_mic_input_name: Option<String>,
    pub waveout_devices: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioRelayStatusDto {
    pub active: bool,
    pub sample_rate_hz: u32,
    pub packets_sent: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeckBundle {
    pub format: String,
    pub version: u32,
    pub pages: Vec<DockPage>,
    #[serde(default)]
    pub whitelisted_commands: Vec<WhitelistedCommand>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PeripheralsSnapshotDto {
    pub dock: DockConfig,
    pub mixer: AudioMixerSnapshot,
    pub active_foreground_process: String,
    pub mirroring_active: bool,
    pub webcam_active: bool,
    pub mic: MicStatusDto,
    pub audio_relay: AudioRelayStatusDto,
    pub vcam: VcamStatusDto,
    pub latest_mirror_config: Option<StreamFrameDto>,
    pub latest_mirror_frame: Option<StreamFrameDto>,
    pub latest_camera_frame: Option<StreamFrameDto>,
    pub pc_cpu_pct: f32,
    pub pc_ram_pct: f32,
}

struct MicRnnoiseState {
    denoiser: Box<nnnoiseless::DenoiseState<'static>>,
    in_buf_48k: Vec<f32>,
}

struct DockInner {
    config: DockConfig,
    config_path: PathBuf,
    mirror_seq: u64,
    cam_seq: u64,
    mirroring_active: bool,
    webcam_active: bool,
    cam_mirror_h: bool,
    latest_mirror_config: Option<StreamFrameDto>,
    latest_mirror_keyframe: Option<StreamFrameDto>,
    latest_mirror_frame: Option<StreamFrameDto>,
    latest_camera_frame: Option<StreamFrameDto>,
    last_mirror_emit: Option<std::time::Instant>,
    last_cam_emit: Option<std::time::Instant>,
    last_fg_proc: String,
    audio_cache: HashMap<String, usize>,
    mic_packets: u64,
    mic_vu_pct: f32,
    mic_sample_rate: u32,
    mic_last_unix: i64,
    mic_monitor_enabled: bool,
    mic_noise_suppress: bool,
    mic_route_target: String,
    relay_active: bool,
    relay_sample_rate: u32,
    relay_packets_sent: Arc<std::sync::atomic::AtomicU64>,
    cached_mixer: AudioMixerSnapshot,
    cached_waveout: Vec<String>,
    cached_vcam: VcamStatusDto,
    cached_cpu_ram: (f32, f32),
    last_hw_poll: Option<std::time::Instant>,
}

type VcamSlot = Arc<(Mutex<Option<(Vec<u8>, bool)>>, std::sync::Condvar)>;

pub struct DockAndPeripheralsModule {
    session: Arc<SessionManager>,
    platform: Arc<dyn PlatformBackend>,
    diag: Arc<DiagnosticsStore>,
    inner: Arc<Mutex<DockInner>>,
    rnnoise: Arc<Mutex<MicRnnoiseState>>,
    vcam_slot: VcamSlot,
    app_handle: Mutex<Option<AppHandle>>,
    pc_screen_launcher: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
}

impl DockAndPeripheralsModule {
    pub fn new(
        session: Arc<SessionManager>,
        platform: Arc<dyn PlatformBackend>,
        diag: Arc<DiagnosticsStore>,
    ) -> Arc<Self> {
        let config_path = app_data_dir().join("dock_config.json");
        let config = crate::core::config::read_string_with_bak(&config_path)
            .and_then(|s| serde_json::from_str::<DockConfig>(&s).ok())
            .unwrap_or_else(default_dock_config);

        let vcam_slot: VcamSlot = Arc::new((Mutex::new(None), std::sync::Condvar::new()));
        let slot_bg = Arc::clone(&vcam_slot);
        let plat_bg = Arc::clone(&platform);
        std::thread::Builder::new()
            .name("bridger-vcam-push".to_string())
            .spawn(move || {
                let (lock, cvar) = &*slot_bg;
                loop {
                    let item = {
                        let mut g = lock.lock().expect("vcam slot");
                        while g.is_none() {
                            g = cvar.wait(g).expect("vcam cvar");
                        }
                        g.take()
                    };
                    if let Some((jpeg, mirror_h)) = item {
                        plat_bg.push_vcam_frame_jpeg(&jpeg, mirror_h);
                    }
                }
            })
            .ok();

        Arc::new(Self {
            session,
            platform,
            diag,
            vcam_slot,
            app_handle: Mutex::new(None),
            pc_screen_launcher: Mutex::new(None),
            inner: Arc::new(Mutex::new(DockInner {
                config,
                config_path,
                mirror_seq: 0,
                cam_seq: 0,
                mirroring_active: false,
                webcam_active: false,
                cam_mirror_h: false,
                latest_mirror_config: None,
                latest_mirror_keyframe: None,
                latest_mirror_frame: None,
                latest_camera_frame: None,
                last_mirror_emit: None,
                last_cam_emit: None,
                last_fg_proc: String::new(),
                audio_cache: HashMap::new(),
                mic_packets: 0,
                mic_vu_pct: 0.0,
                mic_sample_rate: 48000,
                mic_last_unix: 0,
                mic_monitor_enabled: false,
                mic_noise_suppress: true,
                mic_route_target: "auto".to_string(),
                relay_active: false,
                relay_sample_rate: 48000,
                relay_packets_sent: Arc::new(std::sync::atomic::AtomicU64::new(0)),
                cached_mixer: AudioMixerSnapshot::default(),
                cached_waveout: Vec::new(),
                cached_vcam: VcamStatusDto::default(),
                cached_cpu_ram: (0.0, 0.0),
                last_hw_poll: None,
            })),
            rnnoise: Arc::new(Mutex::new(MicRnnoiseState {
                denoiser: nnnoiseless::DenoiseState::new(),
                in_buf_48k: Vec::with_capacity(2048),
            })),
        })
    }

    pub fn invalidate_hw_poll(&self) {
        self.inner.lock().expect("dock lock").last_hw_poll = None;
    }

    pub fn set_pc_screen_launcher(&self, cb: Arc<dyn Fn() + Send + Sync>) {
        *self.pc_screen_launcher.lock().expect("pc_screen_launcher lock") = Some(cb);
    }

    pub fn snapshot(&self) -> PeripheralsSnapshotDto {
        self.snapshot_with_frames(false)
    }

    pub fn snapshot_with_frames(&self, include_frames: bool) -> PeripheralsSnapshotDto {
        // Cache heavy Windows COM/CoreAudio/waveOut/VCam probes for 2s so 200ms video polling stays <0.3% CPU!
        let need_poll = {
            let g = self.inner.lock().expect("dock lock");
            g.last_hw_poll
                .map(|t| t.elapsed() >= Duration::from_secs(2))
                .unwrap_or(true)
        };
        if need_poll {
            let (cpu, ram) = self.platform.system_cpu_ram_pct();
            let mixer = self.platform.get_audio_mixer();
            let waveout_devices = self.platform.list_waveout_devices();
            let vcam = self.platform.vcam_status();
            let mut g = self.inner.lock().expect("dock lock");
            g.cached_cpu_ram = (cpu, ram);
            g.cached_mixer = mixer;
            g.cached_waveout = waveout_devices;
            g.cached_vcam = vcam;
            g.last_hw_poll = Some(std::time::Instant::now());
        }
        let now = chrono::Utc::now().timestamp();
        let g = self.inner.lock().expect("dock lock");
        let mixer = g.cached_mixer.clone();
        let virtual_cable_name = mixer.outputs.iter().find_map(|o| {
            let low = o.name.to_lowercase();
            if low.contains("cable input") || low.contains("vb-audio") || low.contains("voicemeeter") || low.contains("virtual") {
                Some(o.name.clone())
            } else {
                None
            }
        });
        let virtual_mic_input_name = mixer.inputs.iter().find_map(|i| {
            let low = i.name.to_lowercase();
            if low.contains("cable output") || low.contains("vb-audio") || low.contains("voicemeeter") || low.contains("virtual") {
                Some(i.name.clone())
            } else {
                None
            }
        });
        let waveout_devices = g.cached_waveout.clone();
        let vcam = g.cached_vcam.clone();
        let (cpu, ram) = g.cached_cpu_ram;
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
                noise_suppress: g.mic_noise_suppress,
                route_target: g.mic_route_target.clone(),
                virtual_cable_name,
                virtual_mic_input_name,
                waveout_devices,
            },
            audio_relay: AudioRelayStatusDto {
                active: g.relay_active,
                sample_rate_hz: g.relay_sample_rate,
                packets_sent: g
                    .relay_packets_sent
                    .load(std::sync::atomic::Ordering::Relaxed),
            },
            vcam,
            latest_mirror_config: if include_frames { g.latest_mirror_config.clone() } else { None },
            latest_mirror_frame: if include_frames {
                g.latest_mirror_keyframe.clone().or_else(|| g.latest_mirror_frame.clone())
            } else {
                None
            },
            latest_camera_frame: if include_frames { g.latest_camera_frame.clone() } else { None },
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
            crate::core::config::atomic_write_string(&g.config_path, &json)
                .map_err(|e| format!("save dock: {e}"))?;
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
        {
            let mut g = self.inner.lock().expect("dock lock");
            g.cached_mixer = snap.clone();
            g.last_hw_poll = Some(std::time::Instant::now());
        }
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

    pub fn set_app_handle(&self, handle: AppHandle) {
        *self.app_handle.lock().expect("dock app_handle lock") = Some(handle);
    }

    pub fn request_mirror_idr(&self) {
        let (active, cfg_frame, key_frame, latest_frame) = {
            let g = self.inner.lock().expect("dock lock");
            (
                g.mirroring_active,
                g.latest_mirror_config.clone(),
                g.latest_mirror_keyframe.clone(),
                g.latest_mirror_frame.clone(),
            )
        };
        if !active {
            return;
        }
        // Emit SPS/PPS config FIRST, then latest IDR keyframe so newly opened PiP decodes instantly!
        if let Some(h) = self.app_handle.lock().expect("dock app_handle lock").as_ref() {
            for label in ["pip", "main"] {
                if let Some(win) = h.get_webview_window(label) {
                    if win.is_visible().unwrap_or(false) {
                        if let Some(ref cfg) = cfg_frame {
                            let _ = h.emit_to(label, "bridgerdroid-mirror-frame", cfg);
                        }
                        if let Some(ref kf) = key_frame.as_ref().or(latest_frame.as_ref()) {
                            let _ = h.emit_to(label, "bridgerdroid-mirror-frame", kf);
                        }
                    }
                }
            }
        }
        let _ = self.session.send_payload_blocking(v1::envelope::Payload::MirrorControl(
            v1::MirrorControl {
                start: true,
                max_dimension: 0,
                max_fps: 0,
                bitrate_bps: 0,
                codec: "h264".to_string(),
                screen_off: false,
                forward_audio: false,
                request_idr: true,
            },
        ));
    }

    #[allow(clippy::too_many_arguments)]
    pub fn control_mirror(
        &self,
        start: bool,
        max_dimension: u32,
        max_fps: u32,
        bitrate_bps: u32,
        screen_off: bool,
        forward_audio: bool,
        codec: Option<String>,
    ) -> Result<(), String> {
        let chosen_codec = match codec.as_deref().map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            Some("jpeg") => "jpeg".to_string(),
            _ => "h264".to_string(),
        };
        if !start {
            self.platform.stop_phone_audio_playback();
            self.platform.release_stuck_modifiers();
        }
        let send_res = self.session.send_payload_blocking(v1::envelope::Payload::MirrorControl(
            v1::MirrorControl {
                start,
                max_dimension,
                max_fps,
                bitrate_bps,
                codec: chosen_codec,
                screen_off,
                forward_audio,
                request_idr: start,
            },
        ));
        if send_res.is_ok() || !start {
            let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            g.mirroring_active = start && send_res.is_ok();
            if !start || send_res.is_err() {
                g.latest_mirror_config = None;
                g.latest_mirror_keyframe = None;
                g.latest_mirror_frame = None;
                g.last_mirror_emit = None;
            }
        }
        send_res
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
        zoom_ratio: f32,
        filter: String,
    ) -> Result<(), String> {
        if start {
            match self.platform.start_vcam_session() {
                Ok(msg) => {
                    self.diag.info("VCam", msg);
                    let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                    g.cached_vcam.session_active = true;
                }
                Err(err) => self.diag.warn("VCam", err),
            }
        } else {
            if let Ok(mut slot) = self.vcam_slot.0.lock() {
                *slot = None;
            }
            self.platform.stop_vcam_session();
            let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            g.cached_vcam.session_active = false;
        }
        let send_res = self.session.send_payload_blocking(v1::envelope::Payload::CameraControl(
            v1::CameraControl {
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
                zoom_ratio: zoom_ratio.clamp(1.0, 5.0),
                filter,
            },
        ));
        if send_res.is_ok() {
            let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            g.webcam_active = start;
            g.cam_mirror_h = mirror_horizontal;
            g.last_hw_poll = None;
            if !start {
                g.latest_camera_frame = None;
            }
        } else if start {
            // Roll back VCam session if phone command failed (disconnected).
            if let Ok(mut slot) = self.vcam_slot.0.lock() {
                *slot = None;
            }
            self.platform.stop_vcam_session();
            let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            g.webcam_active = false;
            g.cached_vcam.session_active = false;
            g.latest_camera_frame = None;
        }
        send_res
    }

    pub fn set_mic_route_target(&self, target: String) {
        let cleaned = if target.trim().is_empty() {
            "auto".to_string()
        } else {
            target.trim().to_string()
        };
        self.inner.lock().expect("dock lock").mic_route_target = cleaned.clone();
        self.diag.info("Mic", format!("Mic output route set to '{cleaned}'"));
    }

    pub fn set_mic_noise_suppress(&self, enabled: bool) {
        self.inner.lock().expect("dock lock").mic_noise_suppress = enabled;
        self.diag.info(
            "Mic",
            format!("RNNoise cancellation {}", if enabled { "enabled" } else { "disabled" }),
        );
    }

    pub fn set_audio_relay(&self, start: bool, sample_rate: u32) -> Result<(), String> {
        let sr = sample_rate.max(16000);
        if !start {
            self.platform.stop_pc_audio_loopback();
            self.inner.lock().expect("dock lock").relay_active = false;
            let _ = self
                .session
                .send_payload_blocking(v1::envelope::Payload::AudioControl(
                    v1::AudioStreamControl {
                        direction: v1::AudioStreamDirection::AudioPcSysToPhone as i32,
                        start: false,
                        sample_rate: sr,
                        channels: 1,
                        gain: 1.0,
                        mute: false,
                        noise_suppress: false,
                    },
                ));
            self.diag.info("AudioRelay", "Stopped PC Audio -> Phone stream");
            return Ok(());
        }
        let sent_counter = {
            let mut g = self.inner.lock().expect("dock lock");
            g.relay_sample_rate = sr;
            g.relay_packets_sent
                .store(0, std::sync::atomic::Ordering::Relaxed);
            Arc::clone(&g.relay_packets_sent)
        };
        let session = Arc::clone(&self.session);
        let seq = Arc::new(std::sync::atomic::AtomicU64::new(1));
        self.platform.start_pc_audio_loopback(
            sr,
            Arc::new(move |pcm_bytes: Vec<u8>| {
                if !session.snapshot().connected {
                    return;
                }
                let s = seq.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                if session
                    .send_payload_blocking(v1::envelope::Payload::AudioPacket(
                        v1::AudioStreamPacket {
                            direction: v1::AudioStreamDirection::AudioPcSysToPhone as i32,
                            seq: s,
                            opus_frame: pcm_bytes,
                        },
                    ))
                    .is_ok()
                {
                    sent_counter.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                }
            }),
        )?;
        self.inner.lock().expect("dock lock").relay_active = true;
        let _ = self
            .session
            .send_payload_blocking(v1::envelope::Payload::AudioControl(
                v1::AudioStreamControl {
                    direction: v1::AudioStreamDirection::AudioPcSysToPhone as i32,
                    start: true,
                    sample_rate: sr,
                    channels: 1,
                    gain: 1.0,
                    mute: false,
                    noise_suppress: false,
                },
            ));
        self.diag.info("AudioRelay", format!("Started PC Audio -> Phone loopback ({sr} Hz mono PCM16)"));
        Ok(())
    }

    pub fn export_deck_json(&self, page_id: Option<&str>) -> Result<String, String> {
        let g = self.inner.lock().expect("dock lock");
        let pages: Vec<DockPage> = match page_id {
            Some(pid) => g.config.pages.iter().filter(|p| p.id == pid).cloned().collect(),
            None => g.config.pages.clone(),
        };
        if pages.is_empty() {
            return Err("Deck page not found".to_string());
        }
        let bundle = DeckBundle {
            format: "bridgerdroid.deck".to_string(),
            version: 1,
            pages,
            whitelisted_commands: if page_id.is_none() {
                g.config.whitelisted_commands.clone()
            } else {
                Vec::new()
            },
        };
        serde_json::to_string_pretty(&bundle).map_err(|e| format!("export .bdeck: {e}"))
    }

    pub fn import_deck_json(&self, raw_json: &str) -> Result<DockConfig, String> {
        let (pages, cmds) = if let Ok(bundle) = serde_json::from_str::<DeckBundle>(raw_json) {
            (bundle.pages, bundle.whitelisted_commands)
        } else if let Ok(full) = serde_json::from_str::<DockConfig>(raw_json) {
            (full.pages, full.whitelisted_commands)
        } else if let Ok(single) = serde_json::from_str::<DockPage>(raw_json) {
            (vec![single], Vec::new())
        } else {
            return Err("Invalid .bdeck file format".to_string());
        };
        if pages.is_empty() {
            return Err("Deck file contains no pages".to_string());
        }
        let next = {
            let mut next_cfg = self.inner.lock().expect("dock lock").config.clone();
            let stamp = chrono::Utc::now().timestamp_millis();
            for (idx, mut p) in pages.into_iter().enumerate() {
                p.id = format!("{}_{}_{}", p.id, stamp, idx);
                next_cfg.pages.push(p);
            }
            for c in cmds {
                if !next_cfg.whitelisted_commands.iter().any(|x| x.id == c.id) {
                    next_cfg.whitelisted_commands.push(c);
                }
            }
            next_cfg
        };
        self.save_dock_config(next.clone())?;
        Ok(next)
    }

    pub fn send_termux_command(
        &self,
        script_path: String,
        arguments: String,
        label: String,
        background: bool,
    ) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::TermuxCmd(v1::TermuxCommand {
                script_path,
                arguments,
                label,
                background,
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
                            let (dto, should_emit) = {
                                let mut g = me.inner.lock().expect("dock lock");
                                if !g.mirroring_active {
                                    continue;
                                }
                                g.mirror_seq += 1;
                                let is_jpeg_frame = frame.nal_data.len() >= 2
                                    && frame.nal_data[0] == 0xFF
                                    && frame.nal_data[1] == 0xD8;
                                let d = StreamFrameDto {
                                    seq: g.mirror_seq,
                                    pts_us: frame.pts_us,
                                    is_keyframe: frame.is_keyframe,
                                    is_config: frame.is_config,
                                    width: frame.width,
                                    height: frame.height,
                                    nal_b64: base64::engine::general_purpose::STANDARD.encode(&frame.nal_data),
                                };
                                if d.is_config {
                                    g.latest_mirror_config = Some(d.clone());
                                }
                                if d.is_keyframe {
                                    g.latest_mirror_keyframe = Some(d.clone());
                                }
                                g.latest_mirror_frame = Some(d.clone());
                                let must = d.is_config || d.is_keyframe;
                                let now = std::time::Instant::now();
                                // Never drop H.264 P-frames (breaks GOP reference decoding!).
                                // Throttle only independent JPEG compatibility frames.
                                let allow = if is_jpeg_frame {
                                    g.last_mirror_emit
                                        .map(|t| now.duration_since(t) >= Duration::from_millis(33))
                                        .unwrap_or(true)
                                } else {
                                    must || true
                                };
                                if allow {
                                    g.last_mirror_emit = Some(now);
                                }
                                (d, allow)
                            };
                            if should_emit {
                                if let Some(h) = me.app_handle.lock().expect("dock app_handle lock").as_ref() {
                                    // Emit strictly to visible main/pip windows so hidden/flyout windows never clog the Win32 UI thread!
                                    for label in ["pip", "main"] {
                                        if let Some(win) = h.get_webview_window(label) {
                                            if win.is_visible().unwrap_or(false) {
                                                let _ = h.emit_to(label, "bridgerdroid-mirror-frame", &dto);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        Some(v1::envelope::Payload::CameraVideo(frame)) => {
                            let (dto, mirror_h, push_shm, should_emit) = {
                                let mut g = me.inner.lock().expect("dock lock");
                                if !g.webcam_active {
                                    continue;
                                }
                                g.cam_seq += 1;
                                let d = StreamFrameDto {
                                    seq: g.cam_seq,
                                    pts_us: frame.pts_us,
                                    is_keyframe: frame.is_keyframe,
                                    is_config: frame.is_config,
                                    width: frame.width,
                                    height: frame.height,
                                    nal_b64: base64::engine::general_purpose::STANDARD.encode(&frame.nal_data),
                                };
                                g.latest_camera_frame = Some(d.clone());
                                let now = std::time::Instant::now();
                                let allow = d.is_config
                                    || d.is_keyframe
                                    || g.last_cam_emit
                                        .map(|t| now.duration_since(t) >= Duration::from_millis(33))
                                        .unwrap_or(true);
                                if allow {
                                    g.last_cam_emit = Some(now);
                                }
                                (d, g.cam_mirror_h, g.cached_vcam.session_active, allow)
                            };
                            if should_emit {
                                if let Some(h) = me.app_handle.lock().expect("dock app_handle lock").as_ref() {
                                    for label in ["pip", "main"] {
                                        if let Some(win) = h.get_webview_window(label) {
                                            if win.is_visible().unwrap_or(false) {
                                                let _ = h.emit_to(label, "bridgerdroid-camera-frame", &dto);
                                            }
                                        }
                                    }
                                }
                            }
                            if push_shm && !frame.nal_data.is_empty() {
                                if let Ok(mut slot) = me.vcam_slot.0.lock() {
                                    *slot = Some((frame.nal_data, mirror_h));
                                    me.vcam_slot.1.notify_one();
                                }
                            }
                        }
                        Some(v1::envelope::Payload::TabHandoff(tab)) => {
                            if tab.url.starts_with("http://") || tab.url.starts_with("https://") {
                                let _ = open_url(&tab.url);
                                me.diag.info("TabHandoff", format!("Opened URL from phone: {}", crate::core::diagnostics::redact_pii(&tab.url)));
                            }
                        }
                        Some(v1::envelope::Payload::LinkNotice(notice)) => {
                            if notice.kind == "camera_state" {
                                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&notice.body) {
                                    if let Some(active) = v.get("active").and_then(|x| x.as_bool()) {
                                        let mut g = me.inner.lock().expect("dock lock");
                                        g.webcam_active = active;
                                        if !active {
                                            g.latest_camera_frame = None;
                                        }
                                    }
                                    if let Some(h) = me.app_handle.lock().expect("dock app_handle lock").as_ref() {
                                        for label in ["main", "pip"] {
                                            if let Some(win) = h.get_webview_window(label) {
                                                if win.is_visible().unwrap_or(false) {
                                                    let _ = h.emit_to(label, "bridgerdroid-camera-state", &v);
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        Some(v1::envelope::Payload::AudioPacket(pkt)) => {
                            let is_mic = pkt.direction == v1::AudioStreamDirection::AudioPhoneMicToPc as i32;
                            let is_phone_sys = pkt.direction == v1::AudioStreamDirection::AudioPhoneSysToPc as i32;
                            if is_phone_sys && !pkt.opus_frame.is_empty() {
                                me.platform.play_phone_audio_pcm(48000, &pkt.opus_frame);
                            } else if is_mic && !pkt.opus_frame.is_empty() {
                                let (monitor, sr, denoise, route) = {
                                    let g = me.inner.lock().expect("dock lock");
                                    (
                                        g.mic_monitor_enabled,
                                        g.mic_sample_rate.max(16000),
                                        g.mic_noise_suppress,
                                        g.mic_route_target.clone(),
                                    )
                                };
                                let processed = if denoise {
                                    let mut rn = me.rnnoise.lock().expect("rnnoise lock");
                                    denoise_pcm16_mono(&mut rn, sr, &pkt.opus_frame)
                                } else {
                                    pkt.opus_frame.clone()
                                };
                                let vu = compute_pcm16_vu_pct(&processed);
                                let now = chrono::Utc::now().timestamp();
                                {
                                    let mut g = me.inner.lock().expect("dock lock");
                                    *g.audio_cache.entry(format!("{:?}", pkt.direction)).or_insert(0) += 1;
                                    g.mic_packets += 1;
                                    g.mic_vu_pct = vu;
                                    g.mic_last_unix = now;
                                }
                                if !processed.is_empty() {
                                    // Always route to VB-Cable ("cable input") when available & route is auto/virtual_cable,
                                    // and NEVER spill onto default speakers unless Monitor is explicitly ON!
                                    let target_substr = match route.as_str() {
                                        "auto" | "virtual_cable" => {
                                            let devs = me.platform.list_waveout_devices();
                                            if devs.iter().any(|d| d.to_lowercase().contains("cable input")) {
                                                Some("cable input".to_string())
                                            } else if devs.iter().any(|d| d.to_lowercase().contains("vb-audio")) {
                                                Some("vb-audio".to_string())
                                            } else if devs.iter().any(|d| d.to_lowercase().contains("voicemeeter")) {
                                                Some("voicemeeter".to_string())
                                            } else {
                                                None
                                            }
                                        }
                                        "speakers" => None,
                                        custom => Some(custom.to_string()),
                                    };
                                    if target_substr.is_some() || monitor {
                                        me.platform.play_mic_pcm_to(sr, &processed, target_substr.as_deref());
                                    }
                                }
                            }
                        }
                        _ => {}
                    },
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });

        // Foreground app context-aware Dock auto-switcher + gentle mixer sync (pauses in Game Mode!)
        let me_ctx = Arc::clone(&self);
        tokio::spawn(async move {
            let mut ticks = 0u64;
            loop {
                let in_game = me_ctx.platform.is_fullscreen_game_active();
                tokio::time::sleep(Duration::from_millis(if in_game { 8000 } else { 3000 })).await;
                if in_game {
                    continue;
                }
                let proc_name = me_ctx.platform.foreground_process_name();
                let proc_low = proc_name.to_lowercase();
                // Ignore our own window so clicking inside BridgerDroid keeps the last real app's deck active
                if proc_low.is_empty()
                    || proc_low.contains("bridgerdroid")
                    || proc_low == "applicationframehost"
                {
                    continue;
                }
                let switch_page = {
                    let mut g = me_ctx.inner.lock().expect("dock lock");
                    if proc_name != g.last_fg_proc {
                        g.last_fg_proc = proc_name.clone();
                        if g.config.context_auto_switch {
                            g.config.pages.iter().find_map(|p| {
                                p.match_process
                                    .as_deref()
                                    .filter(|m| !m.is_empty() && proc_low.contains(&m.to_lowercase()))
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
                    if ticks.is_multiple_of(5) {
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
            "scene" => self.run_workspace_scene(&trig.payload_json),
            "sync_mixer" => {
                self.push_audio_mixer();
                Ok(())
            }
            "pc_screen_start" => {
                if let Some(cb) = self.pc_screen_launcher.lock().expect("pc_screen_launcher lock").clone() {
                    cb();
                    Ok(())
                } else {
                    Err("PC Second Screen module not initialized".to_string())
                }
            }
            _ => Err(format!("Unsupported action: {}", trig.action_kind)),
        };
        if let Err(e) = res {
            self.diag.warn("Dock", e);
        }
    }

    pub fn run_workspace_scene(&self, scene_json: &str) -> Result<(), String> {
        // Scene JSON: { "steps": [{ "kind": "audio_output"|"volume"|"hotkey"|"url"|"dnd"|"media", "target": "...", "value": ... }] }
        let val: serde_json::Value =
            serde_json::from_str(scene_json).map_err(|e| format!("invalid scene JSON: {e}"))?;
        let Some(steps) = val.get("steps").and_then(|v| v.as_array()) else {
            return Err("scene missing 'steps' array".to_string());
        };
        for step in steps {
            let kind = step.get("kind").and_then(|v| v.as_str()).unwrap_or("");
            let target = step.get("target").and_then(|v| v.as_str()).unwrap_or("");
            match kind {
                "audio_output" => {
                    let mixer = self.platform.get_audio_mixer();
                    if let Some(ep) = mixer.outputs.iter().find(|o| o.name.to_lowercase().contains(&target.to_lowercase())) {
                        let _ = self.platform.set_default_audio_output(&ep.endpoint_id);
                    }
                }
                "volume" => {
                    let vol = step.get("value").and_then(|v| v.as_f64()).map(|f| f as f32);
                    if target == "__master__" || target.is_empty() {
                        let _ = self.platform.set_audio_session_volume("__master__", vol, None);
                    } else {
                        let mixer = self.platform.get_audio_mixer();
                        if let Some(sess) = mixer.sessions.iter().find(|s| s.app_name.to_lowercase().contains(&target.to_lowercase())) {
                            let _ = self.platform.set_audio_session_volume(&sess.session_id, vol, None);
                        }
                    }
                }
                "hotkey" => { let _ = self.platform.send_hotkey_combo(target); }
                "url" => { let _ = open_url(target); }
                "media" => { let _ = self.platform.control_media(target); }
                "dnd" => {
                    let enabled = step.get("value").and_then(|v| v.as_bool()).unwrap_or(true);
                    let _ = self.session.send_payload_blocking(v1::envelope::Payload::DndSync(v1::DndSync { enabled }));
                }
                _ => {}
            }
        }
        self.push_audio_mixer();
        self.diag.info("Scene", format!("Executed workspace scene ({} step(s))", steps.len()));
        Ok(())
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

fn denoise_pcm16_mono(state: &mut MicRnnoiseState, sample_rate: u32, pcm_le16: &[u8]) -> Vec<u8> {
    // Convert PCM16 LE -> f32 scaled to RNNoise's expected [-32768.0, 32768.0] range
    let mut i = 0usize;
    let mut samples_in = Vec::with_capacity(pcm_le16.len() / 2);
    while i + 1 < pcm_le16.len() {
        samples_in.push(i16::from_le_bytes([pcm_le16[i], pcm_le16[i + 1]]) as f32);
        i += 2;
    }
    if samples_in.is_empty() {
        return Vec::new();
    }
    let ratio = if sample_rate == 16000 { 3 } else { 1 };
    if ratio == 3 {
        for w in 0..samples_in.len() {
            let a = samples_in[w];
            let b = samples_in.get(w + 1).copied().unwrap_or(a);
            state.in_buf_48k.push(a);
            state.in_buf_48k.push(a + (b - a) / 3.0);
            state.in_buf_48k.push(a + 2.0 * (b - a) / 3.0);
        }
    } else {
        state.in_buf_48k.extend_from_slice(&samples_in);
    }

    const FRAME_SZ: usize = 480;
    let mut out_48k = Vec::with_capacity(state.in_buf_48k.len());
    let mut out_frame = [0.0f32; FRAME_SZ];
    let mut consumed = 0usize;
    while consumed + FRAME_SZ <= state.in_buf_48k.len() {
        state
            .denoiser
            .process_frame(&mut out_frame, &state.in_buf_48k[consumed..consumed + FRAME_SZ]);
        out_48k.extend_from_slice(&out_frame);
        consumed += FRAME_SZ;
    }
    if consumed > 0 {
        state.in_buf_48k.drain(0..consumed);
    }
    let mut out_bytes = Vec::with_capacity((out_48k.len() / ratio) * 2);
    let mut k = 0usize;
    while k < out_48k.len() {
        let clamped = out_48k[k].clamp(-32768.0, 32767.0) as i16;
        out_bytes.extend_from_slice(&clamped.to_le_bytes());
        k += ratio;
    }
    // Never return raw un-denoised samples while buffering — prevents duplicated/echoing frames.
    out_bytes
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
    crate::platform::open_url_safe(url, &["http", "https"])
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
