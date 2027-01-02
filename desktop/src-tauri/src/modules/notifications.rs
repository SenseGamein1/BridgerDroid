use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use chrono::Timelike;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::core::config::app_data_dir;
use crate::core::diagnostics::DiagnosticsStore;
use crate::core::session::SessionManager;
use crate::platform::{PlatformBackend, RichToastAction, RichToastPayload};
use crate::proto::v1;

const MAX_NOTIFICATIONS: usize = 80;
const MAX_HISTORY: usize = 80;

#[derive(Debug, Clone, Serialize)]
pub struct NotificationActionDto {
    pub action_key: String,
    pub title: String,
    pub supports_inline_reply: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct NotificationRecordDto {
    pub key: String,
    pub package_name: String,
    pub app_name: String,
    pub title: String,
    pub text: String,
    pub sub_text: String,
    pub group_key: String,
    pub category: String,
    pub channel_name: String,
    pub is_ongoing: bool,
    pub is_system: bool,
    pub is_silent: bool,
    pub is_clearable: bool,
    pub is_group_summary: bool,
    pub badge_count: u32,
    pub priority: i32,
    pub accent_color_hex: Option<String>,
    pub progress_max: i32,
    pub progress_current: i32,
    pub progress_indeterminate: bool,
    pub message_lines: Vec<String>,
    pub post_time_ms: i64,
    pub app_icon_data_url: Option<String>,
    pub small_icon_data_url: Option<String>,
    pub large_icon_data_url: Option<String>,
    pub big_picture_data_url: Option<String>,
    pub actions: Vec<NotificationActionDto>,
    pub updated_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct CallBannerDto {
    pub status: String, // "idle" | "ringing" | "offhook"
    pub phone_number: String,
    pub display_name: String,
    pub updated_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SmsMessageDto {
    pub id: u64,
    pub thread_id: u64,
    pub address: String,
    pub contact_name: String,
    pub body: String,
    pub timestamp_ms: i64,
    pub is_outgoing: bool,
    pub is_read: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PhoneTelemetryDto {
    pub battery_pct: u32,
    pub is_charging: bool,
    pub charge_eta_min: u32,
    pub wifi_rssi_dbm: i32,
    pub storage_free_bytes: u64,
    pub storage_total_bytes: u64,
    pub ringer_mode: String, // "normal" | "vibrate" | "silent"
    pub wallpaper_seed_hex: String,
    pub battery_temp_c: f32,
    pub updated_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct WhisperPillDto {
    pub id: u64,
    pub app_name: String,
    pub title: String,
    pub body: String,
    pub icon_data_url: Option<String>,
    pub width_px: u32,
    pub expires_unix_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct NotificationPrefs {
    pub win_toasts_enabled: bool,
    pub mirror_system_notifications: bool,
    pub mirror_ongoing_notifications: bool,
    pub mirror_silent_notifications: bool,
    pub filter_input_method_notifications: bool,
    pub show_images_in_toasts: bool,
    pub show_big_picture_in_hub: bool,
    pub inline_reply_in_toasts: bool,
    pub privacy_hide_body_in_toasts: bool,
    pub ultra_privacy_mode: bool,
    pub privacy_hide_logo: bool,
    pub privacy_show_app_name: bool,
    pub privacy_show_sender: bool,
    pub privacy_show_snippet: bool,
    pub privacy_snippet_chars: u32,
    pub toast_privacy_style: String, // "concise" | "balanced" | "rich" | "private" | "whisper"
    pub toast_show_source_icon: bool,
    pub toast_show_attribution: bool,
    pub toast_show_actions: bool,
    pub toast_silent: bool,
    pub toast_pill_width_px: u32,
    pub toast_pill_timeout_sec: u32,
    pub quiet_hours_enabled: bool,
    pub quiet_hours_start_hour: u32,
    pub quiet_hours_end_hour: u32,
    pub dnd_enabled: bool,
    pub dnd_sync_to_phone: bool,
    pub suppress_popups_fullscreen: bool,
    pub suppress_popups_when_focused: bool,
    pub suppress_popups_quiet_hours: bool,
    pub suppress_popups_screen_share: bool,
    pub auto_pause_media_on_call: bool,
    pub auto_resume_media_after_call: bool,
    pub battery_alerts_enabled: bool,
    pub noise_keywords: Vec<String>,
    pub blocked_packages: Vec<String>,
    pub muted_toast_packages: Vec<String>,
    pub priority_packages: Vec<String>,
}

impl Default for NotificationPrefs {
    fn default() -> Self {
        Self {
            win_toasts_enabled: true,
            mirror_system_notifications: true,
            mirror_ongoing_notifications: true,
            mirror_silent_notifications: true,
            filter_input_method_notifications: true,
            show_images_in_toasts: false,
            show_big_picture_in_hub: true,
            inline_reply_in_toasts: true,
            privacy_hide_body_in_toasts: false,
            ultra_privacy_mode: false,
            privacy_hide_logo: false,
            privacy_show_app_name: false,
            privacy_show_sender: false,
            privacy_show_snippet: true,
            privacy_snippet_chars: 24,
            toast_privacy_style: "concise".to_string(),
            toast_show_source_icon: true,
            toast_show_attribution: false,
            toast_show_actions: true,
            toast_silent: false,
            toast_pill_width_px: 280,
            toast_pill_timeout_sec: 4,
            quiet_hours_enabled: false,
            quiet_hours_start_hour: 23,
            quiet_hours_end_hour: 7,
            dnd_enabled: false,
            dnd_sync_to_phone: false,
            suppress_popups_fullscreen: false,
            suppress_popups_when_focused: false,
            suppress_popups_quiet_hours: false,
            suppress_popups_screen_share: false,
            auto_pause_media_on_call: true,
            auto_resume_media_after_call: true,
            battery_alerts_enabled: true,
            noise_keywords: default_noise_keywords(),
            blocked_packages: Vec::new(),
            muted_toast_packages: Vec::new(),
            priority_packages: Vec::new(),
        }
    }
}

fn default_noise_keywords() -> Vec<String> {
    vec![
        "select keyboard",
        "choose input method",
        "virtual keyboard",
        "change keyboard",
        "samsung keyboard",
        "input method",
        "keyboard layout",
        "physical keyboard",
        "usb charging this device",
        "charging this device via usb",
    ]
    .into_iter()
    .map(String::from)
    .collect()
}

#[derive(Debug, Clone, Serialize)]
pub struct CommsSnapshotDto {
    pub notifications: Vec<NotificationRecordDto>,
    pub history: Vec<NotificationRecordDto>,
    pub prefs: NotificationPrefs,
    pub active_call: Option<CallBannerDto>,
    pub sms_messages: Vec<SmsMessageDto>,
    pub telemetry: Option<PhoneTelemetryDto>,
    pub pc_media: crate::platform::MediaSnapshot,
    pub whisper_pill: Option<WhisperPillDto>,
    pub auto_privacy_app: Option<String>,
}

struct NotifInner {
    items: VecDeque<NotificationRecordDto>,
    history: VecDeque<NotificationRecordDto>,
    app_icon_cache: HashMap<String, String>,
    app_icon_file_cache: HashMap<String, String>,
    large_icon_cache: HashMap<String, (String, String)>, // key -> (data_url, temp_file_path)
    big_pic_cache: HashMap<String, (String, String)>,    // key -> (data_url, temp_file_path)
    toast_dedupe: HashMap<String, Instant>,
    content_dedupe: HashMap<String, Instant>,
    seen_toast_keys: HashSet<String>,
    prefs: NotificationPrefs,
    active_call: Option<CallBannerDto>,
    auto_paused_media: bool,
    sms_messages: Vec<SmsMessageDto>,
    telemetry: Option<PhoneTelemetryDto>,
    battery_limit_alert_sent: bool,
    battery_full_alert_sent: bool,
    battery_low_alert_sent: bool,
    overheat_alert_sent: bool,
    last_overheat_alert_unix: i64,
    last_call_toast_active: bool,
    battery_limit_pct: u32,
    battery_overheat_c: f32,
    game_mode_active: bool,
    app_focused: bool,
    blocked_set: HashSet<String>,
    muted_toast_set: HashSet<String>,
    priority_set: HashSet<String>,
    whisper_seq: u64,
    whisper_pill: Option<WhisperPillDto>,
    auto_privacy_app: Option<String>,
    pc_media: crate::platform::MediaSnapshot,
}

pub struct NotificationsModule {
    session: Arc<SessionManager>,
    platform: Arc<dyn PlatformBackend>,
    diag: Arc<DiagnosticsStore>,
    media_dir: PathBuf,
    inner: Arc<Mutex<NotifInner>>,
}

impl NotificationsModule {
    pub fn new(
        session: Arc<SessionManager>,
        platform: Arc<dyn PlatformBackend>,
        diag: Arc<DiagnosticsStore>,
    ) -> Arc<Self> {
        let media_dir = app_data_dir().join("notif_icons");
        let _ = fs::create_dir_all(&media_dir);
        let prefs: NotificationPrefs = crate::core::config::read_string_with_bak(&prefs_path())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let blocked_set: HashSet<String> = prefs.blocked_packages.iter().cloned().collect();
        let muted_toast_set: HashSet<String> = prefs.muted_toast_packages.iter().cloned().collect();
        let priority_set: HashSet<String> = prefs.priority_packages.iter().cloned().collect();

        Arc::new(Self {
            session,
            platform,
            diag,
            media_dir,
            inner: Arc::new(Mutex::new(NotifInner {
                items: VecDeque::with_capacity(MAX_NOTIFICATIONS),
                history: VecDeque::with_capacity(MAX_HISTORY),
                app_icon_cache: HashMap::new(),
                app_icon_file_cache: HashMap::new(),
                large_icon_cache: HashMap::new(),
                big_pic_cache: HashMap::new(),
                toast_dedupe: HashMap::new(),
                content_dedupe: HashMap::new(),
                seen_toast_keys: HashSet::new(),
                prefs,
                active_call: None,
                auto_paused_media: false,
                sms_messages: Vec::new(),
                telemetry: None,
                battery_limit_alert_sent: false,
                battery_full_alert_sent: false,
                battery_low_alert_sent: false,
                overheat_alert_sent: false,
                last_overheat_alert_unix: 0,
                last_call_toast_active: false,
                battery_limit_pct: 85,
                battery_overheat_c: 42.0,
                game_mode_active: false,
                app_focused: false,
                blocked_set,
                muted_toast_set,
                priority_set,
                whisper_seq: 1,
                whisper_pill: None,
                auto_privacy_app: None,
                pc_media: crate::platform::MediaSnapshot::default(),
            })),
        })
    }

    pub fn snapshot(&self) -> CommsSnapshotDto {
        let mut g = self.inner.lock().expect("notif lock");
        let now_ms = chrono::Utc::now().timestamp_millis();
        if let Some(pill) = &g.whisper_pill {
            if pill.expires_unix_ms <= now_ms {
                g.whisper_pill = None;
            }
        }
        CommsSnapshotDto {
            notifications: g.items.iter().cloned().collect(),
            history: g.history.iter().cloned().collect(),
            prefs: g.prefs.clone(),
            active_call: g.active_call.clone(),
            sms_messages: g.sms_messages.clone(),
            telemetry: g.telemetry.clone(),
            pc_media: g.pc_media.clone(),
            whisper_pill: g.whisper_pill.clone(),
            auto_privacy_app: g.auto_privacy_app.clone(),
        }
    }

    pub fn set_auto_privacy_app(&self, app: Option<String>) {
        let mut g = self.inner.lock().expect("notif lock");
        g.auto_privacy_app = app;
    }

    pub fn is_auto_privacy_active(&self) -> bool {
        self.inner.lock().expect("notif lock").auto_privacy_app.is_some()
    }

    pub fn set_battery_guardian(&self, limit_pct: u32, overheat_c: f32) {
        let mut g = self.inner.lock().expect("notif lock");
        g.battery_limit_pct = limit_pct;
        g.battery_overheat_c = overheat_c;
    }

    pub fn set_game_mode(&self, active: bool) {
        self.inner.lock().expect("notif lock").game_mode_active = active;
    }

    pub fn set_app_focused(&self, focused: bool) {
        self.inner.lock().expect("notif lock").app_focused = focused;
    }

    pub fn wants_fullscreen_probe(&self) -> bool {
        self.inner.lock().expect("notif lock").prefs.suppress_popups_fullscreen
    }

    pub fn can_show_system_toast(&self) -> bool {
        let g = self.inner.lock().expect("notif lock");
        g.prefs.win_toasts_enabled && !g.prefs.dnd_enabled
    }

    pub fn trim_memory_caches(&self) {
        let mut g = self.inner.lock().expect("notif lock");
        g.big_pic_cache.clear();
        g.large_icon_cache.clear();
        for item in &mut g.history {
            item.big_picture_data_url = None;
            item.large_icon_data_url = None;
        }
    }

    pub fn send_test_toast(&self, style_override: Option<String>) {
        let p = self.inner.lock().expect("notif lock").prefs.clone();
        let style = style_override.unwrap_or_else(|| p.toast_privacy_style.clone());
        let (title, body, no_logo) = if p.ultra_privacy_mode {
            let t = if p.privacy_show_app_name {
                "WhatsApp · 1 new notification".to_string()
            } else {
                "1 new notification".to_string()
            };
            let parts: Vec<String> = [
                if p.privacy_show_sender { Some("Alex".to_string()) } else { None },
                if p.privacy_show_snippet && p.privacy_snippet_chars > 0 {
                    Some(truncate_chars("Are we still on for 7 PM tonight?", p.privacy_snippet_chars as usize))
                } else {
                    None
                },
            ]
            .into_iter()
            .flatten()
            .collect();
            (t, parts.join(": "), true)
        } else {
            let (t, b) = match style.as_str() {
                "private" => ("1 new notification".to_string(), if p.privacy_show_app_name { "WhatsApp".to_string() } else { "New message".to_string() }),
                "concise" | "compact" => ("WhatsApp · Alex".to_string(), "Hey, are we still on for 7 PM?".to_string()),
                "rich" | "full" => (
                    "Alex · Group Chat".to_string(),
                    "Hey, are we still on for 7 PM?\nShared 2 photos in the thread.".to_string(),
                ),
                "whisper" => {
                    let mut g = self.inner.lock().expect("notif lock");
                    let seq = g.whisper_seq;
                    g.whisper_seq += 1;
                    g.whisper_pill = Some(WhisperPillDto {
                        id: seq,
                        app_name: "WhatsApp".to_string(),
                        title: if p.privacy_show_sender || !p.privacy_hide_body_in_toasts { "Alex".to_string() } else { "1 new notification".to_string() },
                        body: if p.privacy_hide_body_in_toasts { "New alert".to_string() } else { "Still on for 7 PM?".to_string() },
                        icon_data_url: None,
                        width_px: g.prefs.toast_pill_width_px.clamp(200, 420),
                        expires_unix_ms: chrono::Utc::now().timestamp_millis() + 4500,
                    });
                    return;
                }
                _ => ("WhatsApp · Alex".to_string(), "Test alert preview".to_string()),
            };
            (t, b, p.privacy_hide_logo)
        };
        self.platform.show_rich_toast(
            RichToastPayload {
                notif_key: format!("test_{}", chrono::Utc::now().timestamp_millis()),
                tag: "bd_test".to_string(),
                group: "bd_test".to_string(),
                attribution: if !p.ultra_privacy_mode && (style == "rich" || style == "full") { "WhatsApp · Messages".to_string() } else { String::new() },
                title,
                body,
                silent: p.toast_silent,
                is_phone_notification: !no_logo,
                ..Default::default()
            },
            None,
        );
    }

    pub fn update_prefs(&self, prefs: NotificationPrefs) {
        let blocked_set: HashSet<String> = prefs.blocked_packages.iter().cloned().collect();
        let muted_toast_set: HashSet<String> = prefs.muted_toast_packages.iter().cloned().collect();
        let priority_set: HashSet<String> = prefs.priority_packages.iter().cloned().collect();
        let dnd = prefs.dnd_enabled;
        let sync_dnd = prefs.dnd_sync_to_phone;
        let prev_synced = {
            let g = self.inner.lock().expect("notif lock");
            g.prefs.dnd_sync_to_phone && g.prefs.dnd_enabled
        };
        if let Ok(json) = serde_json::to_string_pretty(&prefs) {
            let _ = crate::core::config::atomic_write_string(&prefs_path(), &json);
        }
        {
            let mut g = self.inner.lock().expect("notif lock");
            g.prefs = prefs;
            g.blocked_set = blocked_set;
            g.muted_toast_set = muted_toast_set;
            g.priority_set = priority_set;
        }
        if sync_dnd || prev_synced {
            let _ = self
                .session
                .send_payload_blocking(v1::envelope::Payload::DndSync(v1::DndSync {
                    enabled: sync_dnd && dnd,
                }));
        }
    }

    pub fn request_sync_all(&self) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::NotificationEvent(
                v1::NotificationEvent {
                    key: String::new(),
                    op: v1::NotificationOp::NotifSyncAll as i32,
                    ..Default::default()
                },
            ))
    }

    pub fn clear_history(&self) {
        self.inner.lock().expect("notif lock").history.clear();
    }

    pub fn export_history_json(&self) -> Result<String, String> {
        let g = self.inner.lock().expect("notif lock");
        let combined: Vec<&NotificationRecordDto> = g.items.iter().chain(g.history.iter()).collect();
        serde_json::to_string_pretty(&combined).map_err(|e| format!("export: {e}"))
    }

    pub fn copy_image_to_clipboard(&self, key: &str) -> Result<(), String> {
        let path = self.cached_image_path(key)?;
        let img = image::open(&path).map_err(|e| format!("decode image: {e}"))?.to_rgba8();
        let (w, h) = img.dimensions();
        let mut cb = arboard::Clipboard::new().map_err(|e| format!("clipboard: {e}"))?;
        cb.set_image(arboard::ImageData {
            width: w as usize,
            height: h as usize,
            bytes: img.into_raw().into(),
        })
        .map_err(|e| format!("set_image: {e}"))?;
        self.diag.info("Notif", "Copied notification image to Windows clipboard");
        Ok(())
    }

    pub fn image_temp_path(&self, key: &str) -> Result<String, String> {
        self.cached_image_path(key)
    }

    fn cached_image_path(&self, key: &str) -> Result<String, String> {
        let g = self.inner.lock().expect("notif lock");
        g.big_pic_cache
            .get(key)
            .map(|(_, p)| p.clone())
            .or_else(|| g.large_icon_cache.get(key).map(|(_, p)| p.clone()))
            .filter(|p| PathBuf::from(p).exists())
            .ok_or_else(|| "No image cached for this notification".to_string())
    }

    pub fn reply_or_action(
        &self,
        key: String,
        action_key: String,
        reply_text: String,
    ) -> Result<(), String> {
        if action_key == "__dismiss__" {
            let pkg_opt = {
                let mut g = self.inner.lock().expect("notif lock");
                let removed = g
                    .items
                    .iter()
                    .find(|n| n.key == key)
                    .cloned();
                g.items.retain(|n| n.key != key);
                if let Some(rec) = removed {
                    let pkg = rec.package_name.clone();
                    push_history(&mut g.history, rec);
                    Some(pkg)
                } else {
                    None
                }
            };
            if let Some(pkg) = pkg_opt {
                self.platform.remove_toast(&toast_tag(&key), &toast_group(&pkg));
            }
        }
        self.session
            .send_payload_blocking(v1::envelope::Payload::NotificationAction(
                v1::NotificationAction {
                    key,
                    action_key,
                    reply_text,
                },
            ))
    }

    pub fn dismiss_all(&self) {
        let keys: Vec<String> = {
            let mut g = self.inner.lock().expect("notif lock");
            let k: Vec<String> = g.items.iter().map(|n| n.key.clone()).collect();
            let drained: Vec<NotificationRecordDto> = g.items.drain(..).collect();
            for rec in drained {
                push_history(&mut g.history, rec);
            }
            k
        };
        self.platform.clear_all_toasts();
        for key in keys {
            let _ = self
                .session
                .send_payload_blocking(v1::envelope::Payload::NotificationAction(
                    v1::NotificationAction {
                        key,
                        action_key: "__dismiss__".to_string(),
                        reply_text: String::new(),
                    },
                ));
        }
    }

    pub fn send_reverse_alert(&self, title: String, text: String) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::NotificationEvent(
                v1::NotificationEvent {
                    key: format!("pc-{}", chrono::Utc::now().timestamp_millis()),
                    op: v1::NotificationOp::NotifPosted as i32,
                    package_name: "io.bridgerdroid.desktop".to_string(),
                    app_name: "BridgerDroid PC".to_string(),
                    title,
                    text,
                    group_key: "pc_alerts".to_string(),
                    ..Default::default()
                },
            ))
    }

    pub fn request_sms_sync(&self, limit: u32) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::SmsSyncReq(v1::SmsSyncRequest {
                thread_id: 0,
                limit,
            }))
    }

    pub fn send_sms(&self, address: String, body: String) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::SmsSend(v1::SmsSendRequest {
                address,
                body,
                subscription_id: 0,
            }))
    }

    pub fn send_call_command(&self, action: &str, quick_sms: String) -> Result<(), String> {
        let act = match action {
            "accept" => v1::CallAction::CallAccept,
            "reject" => v1::CallAction::CallReject,
            "hangup" => v1::CallAction::CallHangup,
            "quick_sms" => v1::CallAction::CallQuickSms,
            _ => return Err(format!("Unknown call action: {action}")),
        };
        self.session
            .send_payload_blocking(v1::envelope::Payload::CallCommand(v1::CallCommand {
                action: act as i32,
                quick_sms_text: quick_sms,
            }))
    }

    pub fn find_device(&self, ring_start: bool, ringer_mode: Option<&str>) -> Result<(), String> {
        let set_ringer = ringer_mode.map(|m| match m {
            "vibrate" => v1::RingerMode::RingerVibrate as i32,
            "silent" => v1::RingerMode::RingerSilent as i32,
            _ => v1::RingerMode::RingerNormal as i32,
        });
        self.session
            .send_payload_blocking(v1::envelope::Payload::FindDevice(v1::FindDeviceCommand {
                ring_start,
                set_ringer,
            }))
    }

    pub fn send_media_command(&self, action: &str) -> Result<(), String> {
        self.platform.control_media(action)
    }

    pub fn start(self: Arc<Self>) {
        // Inbound phone events
        let me = Arc::clone(&self);
        let mut rx = self.session.subscribe_inbound();
        tokio::spawn(async move {
            loop {
                match rx.recv().await {
                    Ok(env) => match env.payload {
                        Some(v1::envelope::Payload::NotificationEvent(ev)) => {
                            me.handle_notification(ev);
                        }
                        Some(v1::envelope::Payload::CallEvent(ev)) => {
                            me.handle_call(ev);
                        }
                        Some(v1::envelope::Payload::SmsThreads(list)) => {
                            me.handle_sms(list);
                        }
                        Some(v1::envelope::Payload::Telemetry(t)) => {
                            me.handle_telemetry(t);
                        }
                        Some(v1::envelope::Payload::MediaCommand(cmd)) => {
                            let act = match v1::MediaAction::try_from(cmd.action) {
                                Ok(v1::MediaAction::MediaNext) => "next",
                                Ok(v1::MediaAction::MediaPrev) => "prev",
                                Ok(v1::MediaAction::MediaStop) => "stop",
                                _ => "play_pause",
                            };
                            let _ = me.platform.control_media(act);
                        }
                        Some(v1::envelope::Payload::DndSync(d)) => {
                            me.inner.lock().expect("notif lock").prefs.dnd_enabled = d.enabled;
                        }
                        _ => {}
                    },
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });

        // Push PC SMTC MediaState + PC CPU/RAM telemetry off the UI/STA thread every 4s
        let me_poll = Arc::clone(&self);
        tokio::spawn(async move {
            let mut last_title = String::new();
            let mut last_playing = false;
            let mut first = true;
            loop {
                if !first {
                    tokio::time::sleep(Duration::from_millis(4000)).await;
                }
                first = false;
                let plat_media = Arc::clone(&me_poll.platform);
                let media = tokio::task::spawn_blocking(move || plat_media.get_media_state())
                    .await
                    .unwrap_or_default();
                {
                    me_poll.inner.lock().expect("notif lock").pc_media = media.clone();
                }
                if !me_poll.session.snapshot().connected {
                    continue;
                }
                if media.title != last_title || media.is_playing != last_playing {
                    last_title = media.title.clone();
                    last_playing = media.is_playing;
                    let _ = me_poll.session.send_payload_blocking(
                        v1::envelope::Payload::MediaState(v1::MediaState {
                            is_playing: media.is_playing,
                            title: media.title,
                            artist: media.artist,
                            album: media.album,
                            source_app: media.source_app,
                            album_art_png: Vec::new(),
                            position_ms: 0,
                            duration_ms: 0,
                        }),
                    );
                }
                let (cpu, ram) = me_poll.platform.system_cpu_ram_pct();
                let _ = me_poll.session.send_payload_blocking(
                    v1::envelope::Payload::Telemetry(v1::TelemetrySnapshot {
                        battery_pct: 0,
                        is_charging: false,
                        charge_eta_min: 0,
                        wifi_rssi_dbm: 0,
                        storage_free_bytes: 0,
                        storage_total_bytes: 0,
                        ringer_mode: 0,
                        pc_cpu_pct: cpu,
                        pc_ram_pct: ram,
                        ..Default::default()
                    }),
                );
            }
        });
    }

    fn save_temp_media(&self, prefix: &str, id: &str, bytes: &[u8]) -> Option<String> {
        let ext = detect_image_ext(bytes);
        let file_name = format!("{prefix}_{}.{ext}", short_hash(id));
        let path = self.media_dir.join(file_name);
        if fs::write(&path, bytes).is_ok() {
            Some(path.to_string_lossy().to_string())
        } else {
            None
        }
    }

    fn handle_notification(self: &Arc<Self>, ev: v1::NotificationEvent) {
        let op = v1::NotificationOp::try_from(ev.op).unwrap_or(v1::NotificationOp::NotifPosted);
        if op == v1::NotificationOp::NotifRemoved {
            let pkg_opt = {
                let mut g = self.inner.lock().expect("notif lock");
                let removed = g.items.iter().find(|n| n.key == ev.key).cloned();
                g.items.retain(|n| n.key != ev.key);
                g.large_icon_cache.remove(&ev.key);
                g.big_pic_cache.remove(&ev.key);
                removed.map(|rec| {
                    let pkg = rec.package_name.clone();
                    push_history(&mut g.history, rec);
                    pkg
                })
            };
            if let Some(pkg) = pkg_opt {
                self.platform
                    .remove_toast(&toast_tag(&ev.key), &toast_group(&pkg));
            }
            return;
        }

        let is_system = is_android_system_package(&ev.package_name);
        let toast_payload_opt = {
            let mut g = self.inner.lock().expect("notif lock");
            if g.blocked_set.contains(&ev.package_name) {
                return;
            }
            if is_system && !g.prefs.mirror_system_notifications {
                return;
            }
            if ev.is_ongoing && !g.prefs.mirror_ongoing_notifications {
                return;
            }
            if ev.is_silent && !g.prefs.mirror_silent_notifications {
                return;
            }
            if g.prefs.filter_input_method_notifications
                && is_noise_notification(
                    &ev.package_name,
                    &ev.channel_name,
                    &ev.title,
                    &ev.text,
                    &g.prefs.noise_keywords,
                )
            {
                return;
            }

            // App launcher icon (cached per package)
            let (app_icon, app_icon_path) = if !ev.app_icon_png.is_empty() {
                let url = bytes_to_data_url(&ev.app_icon_png);
                let path = self.save_temp_media("app", &ev.package_name, &ev.app_icon_png);
                g.app_icon_cache.insert(ev.package_name.clone(), url.clone());
                if let Some(p) = &path {
                    g.app_icon_file_cache.insert(ev.package_name.clone(), p.clone());
                }
                (Some(url), path)
            } else {
                (
                    g.app_icon_cache.get(&ev.package_name).cloned(),
                    g.app_icon_file_cache.get(&ev.package_name).cloned(),
                )
            };

            let small_icon = if !ev.small_icon_png.is_empty() {
                Some(bytes_to_data_url(&ev.small_icon_png))
            } else {
                None
            };

            // Large icon (avatar, album art, sender photo) — preserved across text-only updates
            let (large_icon, large_icon_path) = if !ev.large_icon_png.is_empty() {
                let url = bytes_to_data_url(&ev.large_icon_png);
                let path = self
                    .save_temp_media("lg", &ev.key, &ev.large_icon_png)
                    .unwrap_or_default();
                g.large_icon_cache
                    .insert(ev.key.clone(), (url.clone(), path.clone()));
                (Some(url), if path.is_empty() { None } else { Some(path) })
            } else if let Some((url, path)) = g.large_icon_cache.get(&ev.key) {
                (Some(url.clone()), if path.is_empty() { None } else { Some(path.clone()) })
            } else {
                (None, None)
            };

            // BigPicture image (WhatsApp photo, screenshot, news preview) — preserved across updates
            let (big_pic, big_pic_path) = if !ev.big_picture_png.is_empty() {
                let url = bytes_to_data_url(&ev.big_picture_png);
                let path = self
                    .save_temp_media("bp", &ev.key, &ev.big_picture_png)
                    .unwrap_or_default();
                g.big_pic_cache
                    .insert(ev.key.clone(), (url.clone(), path.clone()));
                (Some(url), if path.is_empty() { None } else { Some(path) })
            } else if let Some((url, path)) = g.big_pic_cache.get(&ev.key) {
                (Some(url.clone()), if path.is_empty() { None } else { Some(path.clone()) })
            } else {
                (None, None)
            };

            let accent_hex = if ev.accent_color_argb != 0 {
                let r = (ev.accent_color_argb >> 16) & 0xFF;
                let gr = (ev.accent_color_argb >> 8) & 0xFF;
                let b = ev.accent_color_argb & 0xFF;
                Some(format!("#{r:02x}{gr:02x}{b:02x}"))
            } else {
                None
            };

            let actions_dto: Vec<NotificationActionDto> = ev
                .actions
                .iter()
                .map(|a| NotificationActionDto {
                    action_key: a.action_key.clone(),
                    title: a.title.clone(),
                    supports_inline_reply: a.supports_inline_reply,
                })
                .collect();

            let dto = NotificationRecordDto {
                key: ev.key.clone(),
                package_name: ev.package_name.clone(),
                app_name: if ev.app_name.is_empty() {
                    ev.package_name.clone()
                } else {
                    ev.app_name.clone()
                },
                title: ev.title.clone(),
                text: ev.text.clone(),
                sub_text: ev.sub_text.clone(),
                group_key: ev.group_key.clone(),
                category: ev.category.clone(),
                channel_name: ev.channel_name.clone(),
                is_ongoing: ev.is_ongoing,
                is_system,
                is_silent: ev.is_silent,
                is_clearable: ev.is_clearable,
                is_group_summary: ev.is_group_summary,
                badge_count: ev.badge_count,
                priority: ev.priority,
                accent_color_hex: accent_hex,
                progress_max: ev.progress_max,
                progress_current: ev.progress_current,
                progress_indeterminate: ev.progress_indeterminate,
                message_lines: ev.message_lines.clone(),
                post_time_ms: if ev.post_time_ms > 0 {
                    ev.post_time_ms
                } else {
                    chrono::Utc::now().timestamp_millis()
                },
                app_icon_data_url: app_icon,
                small_icon_data_url: small_icon,
                large_icon_data_url: large_icon,
                big_picture_data_url: big_pic,
                actions: actions_dto,
                updated_unix: chrono::Utc::now().timestamp(),
            };

            let existing_snapshot = g
                .items
                .iter()
                .find(|n| n.key == dto.key)
                .map(|n| (n.title.clone(), n.text.clone(), n.message_lines.clone()));
            let is_new = existing_snapshot.is_none();
            let content_changed = match existing_snapshot {
                Some((ot, ox, om)) => {
                    ot != dto.title || ox != dto.text || om != dto.message_lines
                }
                None => true,
            };
            g.items.retain(|n| n.key != dto.key);
            if g.items.len() >= MAX_NOTIFICATIONS {
                if let Some(old) = g.items.pop_back() {
                    push_history(&mut g.history, old);
                }
            }
            g.items.push_front(dto.clone());

            let is_priority = g.priority_set.contains(&ev.package_name);
            let is_muted_toast = g.muted_toast_set.contains(&ev.package_name);
            let in_quiet = g.prefs.quiet_hours_enabled
                && is_hour_in_quiet_window(
                    chrono::Local::now().hour(),
                    g.prefs.quiet_hours_start_hour,
                    g.prefs.quiet_hours_end_hour,
                );

            let dedupe_key = format!("{}|{}|{}", ev.key, ev.title, ev.text);
            // Cross-key content dedupe kills WhatsApp/Telegram child+summary duplicate twins permanently!
            let content_key = format!(
                "{}|{}|{}",
                ev.package_name.to_lowercase(),
                ev.title.trim().to_lowercase(),
                ev.text.trim().to_lowercase()
            );
            let now = Instant::now();
            let now_ms = chrono::Utc::now().timestamp_millis();
            let is_stale_reconnect_item = ev.post_time_ms > 0
                && (now_ms - ev.post_time_ms) > 20_000
                && (ev.is_silent || ev.is_ongoing);
            let already_toasted_before = g.seen_toast_keys.contains(&dedupe_key);
            let recently_toasted = g
                .toast_dedupe
                .get(&dedupe_key)
                .map(|t| now.duration_since(*t) < Duration::from_secs(12))
                .unwrap_or(false)
                || g.content_dedupe
                    .get(&content_key)
                    .map(|t| now.duration_since(*t) < Duration::from_secs(30))
                    .unwrap_or(false);

            let suppressed_by_user_rule = (g.prefs.suppress_popups_fullscreen && g.game_mode_active)
                || (g.prefs.suppress_popups_when_focused && g.app_focused)
                || (g.prefs.suppress_popups_screen_share && g.auto_privacy_app.is_some())
                || (g.prefs.suppress_popups_quiet_hours && in_quiet && !is_priority);

            let fire_toast = g.prefs.win_toasts_enabled
                && !suppressed_by_user_rule
                && !ev.is_group_summary
                && !ev.is_silent
                && !is_stale_reconnect_item
                && !already_toasted_before
                && (!g.prefs.dnd_enabled || is_priority)
                && !is_muted_toast
                && !recently_toasted
                && (is_new || (content_changed && !ev.is_ongoing));

            if fire_toast {
                if g.seen_toast_keys.len() > 600 {
                    // Drop oldest half rather than clearing all keys at once (prevents re-toast flood).
                    let keep_from: Vec<String> = g.seen_toast_keys.iter().take(300).cloned().collect();
                    for k in keep_from {
                        g.seen_toast_keys.remove(&k);
                    }
                }
                g.seen_toast_keys.insert(dedupe_key.clone());
                g.toast_dedupe.insert(dedupe_key, now);
                g.content_dedupe.insert(content_key, now);
                if g.toast_dedupe.len() > 200 {
                    g.toast_dedupe
                        .retain(|_, v| now.duration_since(*v) < Duration::from_secs(60));
                }
                if g.content_dedupe.len() > 200 {
                    g.content_dedupe
                        .retain(|_, v| now.duration_since(*v) < Duration::from_secs(90));
                }

                // Normalize legacy mode names -> 4 strict mutually exclusive Style Modes
                let raw_style = g.prefs.toast_privacy_style.as_str();
                let style = match raw_style {
                    "full" | "rich" => "rich",
                    "balanced" => "balanced",
                    "discreet" | "private" => "private",
                    "whisper" => "whisper",
                    _ => "concise",
                };
                let app_label = if ev.app_name.is_empty() {
                    &ev.package_name
                } else {
                    &ev.app_name
                };
                // Attribution only in Rich mode
                let attribution = if style == "rich" && g.prefs.toast_show_attribution {
                    if is_system {
                        if ev.channel_name.is_empty() {
                            app_label.to_string()
                        } else {
                            ev.channel_name.clone()
                        }
                    } else if ev.channel_name.is_empty() {
                        app_label.to_string()
                    } else {
                        format!("{app_label} · {}", ev.channel_name)
                    }
                } else {
                    String::new()
                };

                let raw_title = if ev.title.is_empty() {
                    app_label.to_string()
                } else {
                    ev.title.clone()
                };
                let raw_body = if !ev.message_lines.is_empty() {
                    if style == "rich" {
                        ev.message_lines.iter().rev().take(2).rev().cloned().collect::<Vec<_>>().join("\n")
                    } else {
                        ev.message_lines.last().cloned().unwrap_or_default()
                    }
                } else if ev.text.is_empty() {
                    ev.sub_text.clone()
                } else {
                    ev.text.clone()
                };

                let ultra_priv = g.prefs.ultra_privacy_mode;
                let hide_content = (g.prefs.privacy_hide_body_in_toasts || g.auto_privacy_app.is_some()) && !is_priority;
                let (title, body) = if ultra_priv {
                    let t = if g.prefs.privacy_show_app_name {
                        format!("{app_label} · 1 new notification")
                    } else {
                        "1 new notification".to_string()
                    };
                    let parts: Vec<String> = [
                        if g.prefs.privacy_show_sender && !raw_title.is_empty() && raw_title != *app_label {
                            Some(truncate_chars(&raw_title, 24))
                        } else {
                            None
                        },
                        if g.prefs.privacy_show_snippet && g.prefs.privacy_snippet_chars > 0 && !hide_content {
                            let first_line = raw_body.lines().next().unwrap_or("").trim();
                            if !first_line.is_empty() {
                                Some(truncate_chars(first_line, g.prefs.privacy_snippet_chars as usize))
                            } else {
                                None
                            }
                        } else {
                            None
                        },
                    ]
                    .into_iter()
                    .flatten()
                    .collect();
                    (t, parts.join(": "))
                } else {
                    match style {
                    "private" => (
                        if g.prefs.privacy_show_app_name { app_label.to_string() } else { "1 new notification".to_string() },
                        "New notification".to_string(),
                    ),
                    "whisper" => {
                        let w_title = if hide_content || !g.prefs.privacy_show_sender {
                            if g.prefs.privacy_show_app_name { app_label.to_string() } else { "1 new notification".to_string() }
                        } else {
                            truncate_chars(&raw_title, 28)
                        };
                        let w_body = if hide_content {
                            "New alert".to_string()
                        } else {
                            truncate_chars(&raw_body, 42)
                        };
                        let seq = g.whisper_seq;
                        g.whisper_seq += 1;
                        let timeout_ms = (g.prefs.toast_pill_timeout_sec.clamp(2, 12) as i64) * 1000;
                        g.whisper_pill = Some(WhisperPillDto {
                            id: seq,
                            app_name: app_label.to_string(),
                            title: w_title,
                            body: w_body,
                            icon_data_url: if g.prefs.toast_show_source_icon && !g.prefs.privacy_hide_logo {
                                dto.app_icon_data_url.clone().or_else(|| dto.small_icon_data_url.clone())
                            } else {
                                None
                            },
                            width_px: g.prefs.toast_pill_width_px.clamp(200, 420),
                            expires_unix_ms: chrono::Utc::now().timestamp_millis() + timeout_ms,
                        });
                        return;
                    }
                    "concise" => {
                        let t = if raw_title == *app_label {
                            truncate_chars(&raw_title, 40)
                        } else {
                            truncate_chars(&format!("{app_label} · {raw_title}"), 50)
                        };
                        let b = if hide_content {
                            "Hidden".to_string()
                        } else {
                            truncate_chars(raw_body.lines().next().unwrap_or(""), 68)
                        };
                        (t, b)
                    }
                    "balanced" => (
                        truncate_chars(&raw_title, 64),
                        if hide_content {
                            "Content hidden".to_string()
                        } else {
                            truncate_chars(&raw_body, 120)
                        },
                    ),
                    _ => (
                        truncate_chars(&raw_title, 76),
                        if hide_content {
                            "Content hidden".to_string()
                        } else {
                            truncate_chars(&raw_body, 180)
                        },
                    ),
                    }
                };

                let progress_value = if ultra_priv || style == "private" || style == "concise" {
                    None
                } else if ev.progress_max > 0 {
                    Some(ev.progress_current as f32 / ev.progress_max as f32)
                } else {
                    None
                };
                let toast_actions = if ultra_priv || !g.prefs.toast_show_actions || style == "private" || style == "concise" {
                    Vec::new()
                } else if g.prefs.inline_reply_in_toasts {
                    ev.actions
                        .into_iter()
                        .take(2)
                        .map(|a| RichToastAction {
                            action_key: a.action_key,
                            title: a.title,
                            supports_inline_reply: a.supports_inline_reply,
                        })
                        .collect()
                } else {
                    ev.actions
                        .into_iter()
                        .filter(|a| !a.supports_inline_reply)
                        .take(2)
                        .map(|a| RichToastAction {
                            action_key: a.action_key,
                            title: a.title,
                            supports_inline_reply: false,
                        })
                        .collect()
                };

                // Strictly remove ALL logos when Ultra-Private or Hide Logo is ON!
                let logo_choice = if !ultra_priv && !g.prefs.privacy_hide_logo && g.prefs.toast_show_source_icon {
                    if style == "concise" || style == "private" {
                        app_icon_path.or(large_icon_path)
                    } else {
                        large_icon_path.or(app_icon_path)
                    }
                } else {
                    None
                };

                Some(RichToastPayload {
                    notif_key: ev.key.clone(),
                    tag: toast_tag(&ev.key),
                    group: toast_group(&ev.package_name),
                    attribution: if ultra_priv { String::new() } else { attribution },
                    title,
                    body,
                    app_logo_path: logo_choice,
                    hero_image_path: if !ultra_priv
                        && style == "rich"
                        && g.prefs.show_images_in_toasts
                        && !hide_content
                    {
                        big_pic_path
                    } else {
                        None
                    },
                    silent: g.prefs.toast_silent || ev.is_silent || ev.is_ongoing || (in_quiet && !is_priority),
                    progress_title: if !ultra_priv && (progress_value.is_some() || ev.progress_indeterminate) {
                        Some(if ev.sub_text.is_empty() {
                            app_label.to_string()
                        } else {
                            ev.sub_text.clone()
                        })
                    } else {
                        None
                    },
                    progress_value,
                    progress_indeterminate: !ultra_priv && ev.progress_indeterminate,
                    actions: toast_actions,
                    is_phone_notification: !ultra_priv && !g.prefs.privacy_hide_logo,
                    show_open_action: false,
                })
            } else {
                None
            }
        };

        if let Some(payload) = toast_payload_opt {
            let me = Arc::clone(self);
            let cb = Arc::new(move |key: String, action_key: String, reply_text: String| {
                if let Err(e) = me.reply_or_action(key, action_key, reply_text) {
                    me.diag.warn("NotifToast", format!("Toast action failed: {e}"));
                }
            });
            self.platform.show_rich_toast(payload, Some(cb));
        }
    }

    fn handle_call(&self, ev: v1::CallEvent) {
        let status = v1::CallStatus::try_from(ev.status).unwrap_or(v1::CallStatus::CallIdle);
        let status_str = match status {
            v1::CallStatus::CallRinging => "ringing",
            v1::CallStatus::CallOffhook => "offhook",
            v1::CallStatus::CallIdle => "idle",
        };
        let (should_try_pause, should_resume, show_toast, hide_caller) = {
            let mut g = self.inner.lock().expect("notif lock");
            g.active_call = if status == v1::CallStatus::CallIdle {
                None
            } else {
                Some(CallBannerDto {
                    status: status_str.to_string(),
                    phone_number: ev.phone_number.clone(),
                    display_name: ev.display_name.clone(),
                    updated_unix: chrono::Utc::now().timestamp(),
                })
            };
            let try_pause = (status == v1::CallStatus::CallRinging
                || status == v1::CallStatus::CallOffhook)
                && g.prefs.auto_pause_media_on_call
                && !g.auto_paused_media;
            let resume = status == v1::CallStatus::CallIdle
                && g.auto_paused_media
                && g.prefs.auto_resume_media_after_call;
            if status == v1::CallStatus::CallIdle {
                // Always clear auto_paused_media on call end so stale state never plays media later
                g.auto_paused_media = false;
                g.last_call_toast_active = false;
            } else if status == v1::CallStatus::CallOffhook {
                g.last_call_toast_active = false;
            }
            let in_quiet = g.prefs.quiet_hours_enabled
                && is_hour_in_quiet_window(
                    chrono::Local::now().hour(),
                    g.prefs.quiet_hours_start_hour,
                    g.prefs.quiet_hours_end_hour,
                );
            let call_suppressed = (g.prefs.suppress_popups_fullscreen && g.game_mode_active)
                || (g.prefs.suppress_popups_screen_share && g.auto_privacy_app.is_some())
                || (g.prefs.suppress_popups_quiet_hours && in_quiet);
            let hide_caller = g.prefs.ultra_privacy_mode && !g.prefs.privacy_show_sender;
            let fire_call_toast = if status == v1::CallStatus::CallRinging {
                if !g.last_call_toast_active {
                    g.last_call_toast_active = true;
                    g.prefs.win_toasts_enabled && !g.prefs.dnd_enabled && !call_suppressed
                } else {
                    false
                }
            } else {
                false
            };
            (try_pause, resume, fire_call_toast, hide_caller)
        };

        // Check actual playback state BEFORE marking auto_paused_media = true!
        // Fixes the bug where declining a call started playing previously-paused videos/music.
        if should_try_pause
            && self.platform.get_media_state().is_playing
            && self.platform.control_media("pause").is_ok()
        {
            self.inner.lock().unwrap_or_else(|e| e.into_inner()).auto_paused_media = true;
            self.diag
                .info("Calls", "Auto-paused actively playing PC media for call");
        }
        if should_resume {
            let _ = self.platform.control_media("play");
            self.diag
                .info("Calls", "Resumed PC media that BridgerDroid paused during the call");
        }
        if show_toast {
            let caller = if hide_caller {
                "1 incoming call".to_string()
            } else if ev.display_name.is_empty() {
                ev.phone_number
            } else {
                format!("{} ({})", ev.display_name, ev.phone_number)
            };
            self.platform.show_native_toast("Incoming Phone Call", &caller);
        }
    }

    fn handle_sms(&self, list: v1::SmsThreadList) {
        let mut g = self.inner.lock().expect("notif lock");
        g.sms_messages = list
            .messages
            .into_iter()
            .map(|m| SmsMessageDto {
                id: m.id,
                thread_id: m.thread_id,
                address: m.address,
                contact_name: m.contact_name,
                body: m.body,
                timestamp_ms: m.timestamp_ms,
                is_outgoing: m.is_outgoing,
                is_read: m.is_read,
            })
            .collect();
    }

    fn handle_telemetry(&self, t: v1::TelemetrySnapshot) {
        if t.battery_pct == 0 && t.storage_total_bytes == 0 {
            return;
        }
        let ringer = match v1::RingerMode::try_from(t.ringer_mode) {
            Ok(v1::RingerMode::RingerVibrate) => "vibrate",
            Ok(v1::RingerMode::RingerSilent) => "silent",
            _ => "normal",
        };
        let alert = {
            let mut g = self.inner.lock().expect("notif lock");
            let prev_seed = g.telemetry.as_ref().map(|x| x.wallpaper_seed_hex.clone()).unwrap_or_default();
            let seed = if t.wallpaper_seed_hex.is_empty() { prev_seed } else { t.wallpaper_seed_hex.clone() };
            g.telemetry = Some(PhoneTelemetryDto {
                battery_pct: t.battery_pct,
                is_charging: t.is_charging,
                charge_eta_min: t.charge_eta_min,
                wifi_rssi_dbm: t.wifi_rssi_dbm,
                storage_free_bytes: t.storage_free_bytes,
                storage_total_bytes: t.storage_total_bytes,
                ringer_mode: ringer.to_string(),
                wallpaper_seed_hex: seed,
                battery_temp_c: t.battery_temp_c,
                updated_unix: chrono::Utc::now().timestamp(),
            });
            // Reset independent battery alert latches based on charging state and hysteresis
            if !t.is_charging {
                g.battery_limit_alert_sent = false;
                g.battery_full_alert_sent = false;
            } else {
                if g.battery_limit_pct > 0 && t.battery_pct < g.battery_limit_pct.saturating_sub(5) {
                    g.battery_limit_alert_sent = false;
                }
                if t.battery_pct < 95 {
                    g.battery_full_alert_sent = false;
                }
            }
            if t.is_charging || t.battery_pct > 20 {
                g.battery_low_alert_sent = false;
            }
            if t.battery_temp_c < g.battery_overheat_c - 2.0 {
                g.overheat_alert_sent = false;
            }

            let now_unix = chrono::Utc::now().timestamp();
            if !g.prefs.battery_alerts_enabled
                || !g.prefs.win_toasts_enabled
                || g.prefs.dnd_enabled
                || (g.prefs.suppress_popups_fullscreen && g.game_mode_active)
                || (g.prefs.suppress_popups_screen_share && g.auto_privacy_app.is_some())
            {
                None
            } else if t.battery_temp_c >= g.battery_overheat_c
                && g.battery_overheat_c > 30.0
                && !g.overheat_alert_sent
                && now_unix - g.last_overheat_alert_unix > 600
            {
                g.overheat_alert_sent = true;
                g.last_overheat_alert_unix = now_unix;
                Some((
                    "Phone Overheating Warning",
                    format!("Battery temperature reached {:.1}°C — unplug or pause streaming.", t.battery_temp_c),
                ))
            } else if t.is_charging && t.battery_pct >= 100 && !g.battery_full_alert_sent {
                // Check >= 100 BEFORE >= limit and latch both so the limit toast never fires at 100%
                g.battery_full_alert_sent = true;
                g.battery_limit_alert_sent = true;
                Some(("Phone Battery Full", "Your phone reached 100% charge.".to_string()))
            } else if g.battery_limit_pct > 0
                && t.is_charging
                && t.battery_pct >= g.battery_limit_pct
                && !g.battery_limit_alert_sent
            {
                g.battery_limit_alert_sent = true;
                Some((
                    "Battery Guardian Limit Reached",
                    format!("Phone reached {}% charge — unplug to preserve battery health.", t.battery_pct),
                ))
            } else if !t.is_charging && t.battery_pct <= 15 && !g.battery_low_alert_sent {
                g.battery_low_alert_sent = true;
                Some(("Phone Battery Low", "Your phone battery is at 15% or lower.".to_string()))
            } else {
                None
            }
        };
        if let Some((title, body)) = alert {
            self.platform.show_native_toast(title, &body);
        }
    }
}

fn push_history(history: &mut VecDeque<NotificationRecordDto>, mut rec: NotificationRecordDto) {
    // Strip heavy base64 images from history to keep idle Rust heap RAM tiny (<45 MB target!)
    rec.big_picture_data_url = None;
    rec.large_icon_data_url = None;
    history.retain(|h| h.key != rec.key);
    if history.len() >= MAX_HISTORY {
        history.pop_back();
    }
    history.push_front(rec);
}

fn prefs_path() -> PathBuf {
    app_data_dir().join("notification_prefs.json")
}

fn short_hash(s: &str) -> String {
    let mut h = Sha256::new();
    h.update(s.as_bytes());
    hex::encode(h.finalize())[..12].to_string()
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let clean = s.replace('\r', "");
    let mut chars = clean.chars();
    let head: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{head}…")
    } else {
        head
    }
}

fn toast_tag(key: &str) -> String {
    short_hash(key)
}

fn toast_group(pkg: &str) -> String {
    format!("bd_{}", short_hash(pkg))
}

fn detect_image_ext(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(b"RIFF") && bytes.len() >= 12 && &bytes[8..12] == b"WEBP" {
        "webp"
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "jpg"
    } else {
        "png"
    }
}

fn bytes_to_data_url(bytes: &[u8]) -> String {
    let mime = match detect_image_ext(bytes) {
        "webp" => "image/webp",
        "jpg" => "image/jpeg",
        _ => "image/png",
    };
    format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

pub fn is_hour_in_quiet_window(hour: u32, start: u32, end: u32) -> bool {
    if start == end {
        return false;
    }
    if start < end {
        hour >= start && hour < end
    } else {
        hour >= start || hour < end
    }
}

pub fn is_noise_notification(
    pkg: &str,
    channel: &str,
    title: &str,
    text: &str,
    keywords: &[String],
) -> bool {
    let pkg_low = pkg.to_lowercase();
    if pkg_low.contains("inputmethod") || pkg_low.contains("honeyboard") && title.to_lowercase().contains("keyboard") {
        return true;
    }
    let hay = format!("{channel} {title} {text}").to_lowercase();
    keywords
        .iter()
        .map(|k| k.trim().to_lowercase())
        .filter(|k| !k.is_empty())
        .any(|k| hay.contains(&k))
}

pub fn is_android_system_package(pkg: &str) -> bool {
    pkg == "android"
        || pkg.starts_with("com.android.")
        || pkg.starts_with("com.google.android.gms")
        || pkg.starts_with("com.samsung.android.")
        || pkg.starts_with("com.sec.android.")
        || pkg.starts_with("com.oneui.")
        || pkg.contains("systemui")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifies_android_and_samsung_system_packages() {
        assert!(is_android_system_package("android"));
        assert!(is_android_system_package("com.android.systemui"));
        assert!(is_android_system_package("com.samsung.android.app.smartcapture"));
        assert!(!is_android_system_package("com.whatsapp"));
    }

    #[test]
    fn detects_image_mime_and_quiet_hours() {
        assert_eq!(detect_image_ext(b"RIFF\x00\x00\x00\x00WEBP"), "webp");
        assert_eq!(detect_image_ext(&[0xFF, 0xD8, 0xFF, 0xE0]), "jpg");
        assert_eq!(detect_image_ext(&[0x89, 0x50, 0x4E, 0x47]), "png");
        assert!(is_hour_in_quiet_window(23, 23, 7));
        assert!(is_hour_in_quiet_window(3, 23, 7));
        assert!(!is_hour_in_quiet_window(12, 23, 7));
        assert!(is_hour_in_quiet_window(14, 13, 17));
        let kws = default_noise_keywords();
        assert!(is_noise_notification("android", "Virtual keyboard", "Choose input method", "Samsung Keyboard", &kws));
        assert!(is_noise_notification("com.android.systemui", "Input", "Select keyboard", "", &kws));
        assert!(!is_noise_notification("android", "USB connection", "Transferring media files via USB", "", &kws));
        assert!(!is_noise_notification("com.termux", "Termux App", "1 session", "", &kws));
    }
}
