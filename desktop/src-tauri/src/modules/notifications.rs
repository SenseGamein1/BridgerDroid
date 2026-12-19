use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::core::config::app_data_dir;
use crate::core::diagnostics::DiagnosticsStore;
use crate::core::session::SessionManager;
use crate::platform::PlatformBackend;
use crate::proto::v1;

const MAX_NOTIFICATIONS: usize = 200;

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
    pub is_ongoing: bool,
    pub is_system: bool,
    pub app_icon_data_url: Option<String>,
    pub large_icon_data_url: Option<String>,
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
    pub updated_unix: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationPrefs {
    pub win_toasts_enabled: bool,
    pub mirror_system_notifications: bool,
    pub mirror_ongoing_notifications: bool,
    pub dnd_enabled: bool,
    pub auto_pause_media_on_call: bool,
    pub battery_alerts_enabled: bool,
    pub blocked_packages: Vec<String>,
}

impl Default for NotificationPrefs {
    fn default() -> Self {
        Self {
            win_toasts_enabled: true,
            mirror_system_notifications: true,
            mirror_ongoing_notifications: true,
            dnd_enabled: false,
            auto_pause_media_on_call: true,
            battery_alerts_enabled: true,
            blocked_packages: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct CommsSnapshotDto {
    pub notifications: Vec<NotificationRecordDto>,
    pub prefs: NotificationPrefs,
    pub active_call: Option<CallBannerDto>,
    pub sms_messages: Vec<SmsMessageDto>,
    pub telemetry: Option<PhoneTelemetryDto>,
    pub pc_media: crate::platform::MediaSnapshot,
}

struct NotifInner {
    items: VecDeque<NotificationRecordDto>,
    icon_cache: HashMap<String, String>,
    toast_dedupe: HashMap<String, Instant>,
    prefs: NotificationPrefs,
    active_call: Option<CallBannerDto>,
    auto_paused_media: bool,
    sms_messages: Vec<SmsMessageDto>,
    telemetry: Option<PhoneTelemetryDto>,
    last_battery_alert_pct: Option<u32>,
    blocked_set: HashSet<String>,
}

pub struct NotificationsModule {
    session: Arc<SessionManager>,
    platform: Arc<dyn PlatformBackend>,
    diag: Arc<DiagnosticsStore>,
    inner: Arc<Mutex<NotifInner>>,
}

impl NotificationsModule {
    pub fn new(
        session: Arc<SessionManager>,
        platform: Arc<dyn PlatformBackend>,
        diag: Arc<DiagnosticsStore>,
    ) -> Arc<Self> {
        let prefs: NotificationPrefs = std::fs::read_to_string(prefs_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let blocked_set: HashSet<String> = prefs.blocked_packages.iter().cloned().collect();
        Arc::new(Self {
            session,
            platform,
            diag,
            inner: Arc::new(Mutex::new(NotifInner {
                items: VecDeque::with_capacity(MAX_NOTIFICATIONS),
                icon_cache: HashMap::new(),
                toast_dedupe: HashMap::new(),
                prefs,
                active_call: None,
                auto_paused_media: false,
                sms_messages: Vec::new(),
                telemetry: None,
                last_battery_alert_pct: None,
                blocked_set,
            })),
        })
    }

    pub fn snapshot(&self) -> CommsSnapshotDto {
        let g = self.inner.lock().expect("notif lock");
        CommsSnapshotDto {
            notifications: g.items.iter().cloned().collect(),
            prefs: g.prefs.clone(),
            active_call: g.active_call.clone(),
            sms_messages: g.sms_messages.clone(),
            telemetry: g.telemetry.clone(),
            pc_media: self.platform.get_media_state(),
        }
    }

    pub fn update_prefs(&self, prefs: NotificationPrefs) {
        let set: HashSet<String> = prefs.blocked_packages.iter().cloned().collect();
        let dnd = prefs.dnd_enabled;
        if let Ok(json) = serde_json::to_string_pretty(&prefs) {
            let _ = std::fs::write(prefs_path(), json);
        }
        {
            let mut g = self.inner.lock().expect("notif lock");
            g.prefs = prefs;
            g.blocked_set = set;
        }
        let _ = self
            .session
            .send_payload_blocking(v1::envelope::Payload::DndSync(v1::DndSync {
                enabled: dnd,
            }));
    }

    pub fn reply_or_action(&self, key: String, action_key: String, reply_text: String) -> Result<(), String> {
        if action_key == "__dismiss__" {
            let mut g = self.inner.lock().expect("notif lock");
            g.items.retain(|n| n.key != key);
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
            let k = g.items.iter().map(|n| n.key.clone()).collect();
            g.items.clear();
            k
        };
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
                    package_name: "io.birdgerdroid.desktop".to_string(),
                    app_name: "BirdgerDroid PC".to_string(),
                    title,
                    text,
                    sub_text: String::new(),
                    group_key: "pc_alerts".to_string(),
                    is_ongoing: false,
                    app_icon_png: Vec::new(),
                    large_icon_png: Vec::new(),
                    actions: Vec::new(),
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

        // Push PC SMTC MediaState + PC CPU/RAM telemetry every 2.5s while connected
        let me_poll = Arc::clone(&self);
        tokio::spawn(async move {
            let mut last_title = String::new();
            let mut last_playing = false;
            loop {
                tokio::time::sleep(Duration::from_millis(2500)).await;
                if !me_poll.session.snapshot().connected {
                    continue;
                }
                let media = me_poll.platform.get_media_state();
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
                    }),
                );
            }
        });
    }

    fn handle_notification(&self, ev: v1::NotificationEvent) {
        let op = v1::NotificationOp::try_from(ev.op).unwrap_or(v1::NotificationOp::NotifPosted);
        if op == v1::NotificationOp::NotifRemoved {
            let mut g = self.inner.lock().expect("notif lock");
            g.items.retain(|n| n.key != ev.key);
            return;
        }

        let is_system = is_android_system_package(&ev.package_name);
        let (show_toast, allowed) = {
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

            let app_icon = if !ev.app_icon_png.is_empty() {
                let url = format!(
                    "data:image/png;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(&ev.app_icon_png)
                );
                g.icon_cache.insert(ev.package_name.clone(), url.clone());
                Some(url)
            } else {
                g.icon_cache.get(&ev.package_name).cloned()
            };

            let large_icon = if !ev.large_icon_png.is_empty() {
                Some(format!(
                    "data:image/png;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(&ev.large_icon_png)
                ))
            } else {
                None
            };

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
                is_ongoing: ev.is_ongoing,
                is_system,
                app_icon_data_url: app_icon,
                large_icon_data_url: large_icon,
                actions: ev
                    .actions
                    .into_iter()
                    .map(|a| NotificationActionDto {
                        action_key: a.action_key,
                        title: a.title,
                        supports_inline_reply: a.supports_inline_reply,
                    })
                    .collect(),
                updated_unix: chrono::Utc::now().timestamp(),
            };

            let is_new = !g.items.iter().any(|n| n.key == dto.key);
            g.items.retain(|n| n.key != dto.key);
            if g.items.len() >= MAX_NOTIFICATIONS {
                g.items.pop_back();
            }
            g.items.push_front(dto);

            // Dedupe rapid progress-bar updates for Windows Toast popups (Hub always updates!)
            let dedupe_key = format!("{}|{}|{}", ev.key, ev.title, ev.text);
            let now = Instant::now();
            let recently_toasted = g
                .toast_dedupe
                .get(&dedupe_key)
                .map(|t| now.duration_since(*t) < Duration::from_secs(4))
                .unwrap_or(false);
            let fire_toast = g.prefs.win_toasts_enabled
                && !g.prefs.dnd_enabled
                && !recently_toasted
                && (is_new || !ev.is_ongoing);
            if fire_toast {
                g.toast_dedupe.insert(dedupe_key, now);
                if g.toast_dedupe.len() > 200 {
                    g.toast_dedupe.retain(|_, v| now.duration_since(*v) < Duration::from_secs(30));
                }
            }
            (fire_toast, true)
        };

        if allowed && show_toast {
            let label = if ev.app_name.is_empty() {
                &ev.package_name
            } else {
                &ev.app_name
            };
            let title = if ev.title.is_empty() {
                label.to_string()
            } else if is_system {
                format!("[System] {} — {}", label, ev.title)
            } else {
                format!("{} — {}", label, ev.title)
            };
            let body = if ev.text.is_empty() {
                ev.sub_text.clone()
            } else {
                ev.text.clone()
            };
            self.platform.show_native_toast(&title, &body);
        }
    }

    fn handle_call(&self, ev: v1::CallEvent) {
        let status = v1::CallStatus::try_from(ev.status).unwrap_or(v1::CallStatus::CallIdle);
        let status_str = match status {
            v1::CallStatus::CallRinging => "ringing",
            v1::CallStatus::CallOffhook => "offhook",
            v1::CallStatus::CallIdle => "idle",
        };
        let (should_pause, should_resume, show_toast) = {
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
            let pause = status == v1::CallStatus::CallRinging
                && g.prefs.auto_pause_media_on_call
                && !g.auto_paused_media;
            let resume = status == v1::CallStatus::CallIdle && g.auto_paused_media;
            if pause {
                g.auto_paused_media = true;
            }
            if resume {
                g.auto_paused_media = false;
            }
            (pause, resume, status == v1::CallStatus::CallRinging)
        };

        if should_pause && self.platform.get_media_state().is_playing {
            let _ = self.platform.control_media("pause");
            self.diag.info("Calls", "Auto-paused PC media for incoming phone call");
        }
        if should_resume {
            let _ = self.platform.control_media("play");
            self.diag.info("Calls", "Resumed PC media after phone call ended");
        }
        if show_toast {
            let caller = if ev.display_name.is_empty() {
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
            g.telemetry = Some(PhoneTelemetryDto {
                battery_pct: t.battery_pct,
                is_charging: t.is_charging,
                charge_eta_min: t.charge_eta_min,
                wifi_rssi_dbm: t.wifi_rssi_dbm,
                storage_free_bytes: t.storage_free_bytes,
                storage_total_bytes: t.storage_total_bytes,
                ringer_mode: ringer.to_string(),
                updated_unix: chrono::Utc::now().timestamp(),
            });
            if !g.prefs.battery_alerts_enabled {
                None
            } else if t.is_charging && t.battery_pct >= 100 && g.last_battery_alert_pct != Some(100) {
                g.last_battery_alert_pct = Some(100);
                Some(("Phone Battery Full", "Your phone reached 100% charge."))
            } else if !t.is_charging && t.battery_pct <= 15 && g.last_battery_alert_pct != Some(15) {
                g.last_battery_alert_pct = Some(15);
                Some(("Phone Battery Low", "Your phone battery is at 15% or lower."))
            } else if t.battery_pct > 20 && t.battery_pct < 95 {
                g.last_battery_alert_pct = None;
                None
            } else {
                None
            }
        };
        if let Some((title, body)) = alert {
            self.platform.show_native_toast(title, body);
        }
    }
}

fn prefs_path() -> std::path::PathBuf {
    app_data_dir().join("notification_prefs.json")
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
}
