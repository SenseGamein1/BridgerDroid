use std::collections::VecDeque;
use std::io::Cursor;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use arboard::{Clipboard, ImageData};
use base64::Engine;
use image::{DynamicImage, ImageFormat, RgbaImage};
use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::core::config::AppSettings;
use crate::core::diagnostics::DiagnosticsStore;
use crate::core::session::SessionManager;
use crate::proto::v1;

const MAX_HISTORY_ITEMS: usize = 80;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipboardHistoryItem {
    pub id: String,
    pub kind: String, // "text" | "image"
    pub text: String,
    pub image_data_url: Option<String>,
    pub content_hash: String,
    pub source: String, // "pc" | "phone"
    pub pinned: bool,
    pub is_sensitive: bool,
    pub created_unix: i64,
    pub expires_unix: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OtpAlertState {
    pub id: String,
    pub code: String,
    pub sender: String,
    pub preview: String,
    pub received_unix: i64,
    pub expires_unix: i64,
}

struct ClipboardInner {
    history: VecDeque<ClipboardHistoryItem>,
    latest_otp: Option<OtpAlertState>,
    last_local_hash: String,
    suppress_hashes: VecDeque<(String, Instant)>,
    auto_sync_enabled: bool,
    history_retention_sec: u32,
    sensitive_expiry_sec: u32,
    otp_auto_copy: bool,
    max_image_bytes: usize,
    paste_stack_cursor: usize,
}

pub struct ClipboardModule {
    device_id: String,
    session: Arc<SessionManager>,
    diag: Arc<DiagnosticsStore>,
    wake_tx: std::sync::mpsc::SyncSender<()>,
    wake_rx: Mutex<Option<std::sync::mpsc::Receiver<()>>>,
    inner: Arc<Mutex<ClipboardInner>>,
}

impl ClipboardModule {
    pub fn new(
        device_id: String,
        session: Arc<SessionManager>,
        diag: Arc<DiagnosticsStore>,
        settings: &AppSettings,
    ) -> Arc<Self> {
        let (wake_tx, wake_rx) = std::sync::mpsc::sync_channel(4);
        Arc::new(Self {
            device_id,
            session,
            diag,
            wake_tx,
            wake_rx: Mutex::new(Some(wake_rx)),
            inner: Arc::new(Mutex::new(ClipboardInner {
                history: VecDeque::with_capacity(MAX_HISTORY_ITEMS),
                latest_otp: None,
                last_local_hash: String::new(),
                suppress_hashes: VecDeque::with_capacity(16),
                auto_sync_enabled: settings.clipboard_auto_sync,
                history_retention_sec: settings.clipboard_history_retention_sec,
                sensitive_expiry_sec: settings.clipboard_sensitive_expiry_sec,
                otp_auto_copy: settings.otp_auto_copy,
                max_image_bytes: (settings.clipboard_max_image_mb.clamp(1, 20) as usize) * 1024 * 1024,
                paste_stack_cursor: 0,
            })),
        })
    }

    pub fn notify_os_clipboard_changed(&self) {
        let _ = self.wake_tx.try_send(());
    }

    pub fn next_paste_stack_item(&self) -> Option<String> {
        let mut g = self.inner.lock().expect("clipboard lock");
        let text_items: Vec<String> = g
            .history
            .iter()
            .filter(|i| i.kind == "text" && !i.text.is_empty())
            .take(5)
            .map(|i| i.text.clone())
            .collect();
        if text_items.is_empty() {
            return None;
        }
        let idx = g.paste_stack_cursor % text_items.len();
        g.paste_stack_cursor = (idx + 1) % text_items.len();
        Some(text_items[idx].clone())
    }

    pub fn update_preferences(&self, settings: &AppSettings) {
        let mut g = self.inner.lock().expect("clipboard lock");
        g.auto_sync_enabled = settings.clipboard_auto_sync;
        g.history_retention_sec = settings.clipboard_history_retention_sec;
        g.sensitive_expiry_sec = settings.clipboard_sensitive_expiry_sec;
        g.otp_auto_copy = settings.otp_auto_copy;
        g.max_image_bytes = (settings.clipboard_max_image_mb.clamp(1, 20) as usize) * 1024 * 1024;
    }

    pub fn list_history(&self) -> Vec<ClipboardHistoryItem> {
        let mut g = self.inner.lock().expect("clipboard lock");
        let now = chrono::Utc::now().timestamp();
        g.history.retain(|item| keeps_history_item(item, now));
        g.history.iter().cloned().collect()
    }

    pub fn latest_otp(&self) -> Option<OtpAlertState> {
        let mut g = self.inner.lock().expect("clipboard lock");
        let now = chrono::Utc::now().timestamp();
        if let Some(otp) = &g.latest_otp {
            if otp.expires_unix <= now {
                g.latest_otp = None;
            }
        }
        g.latest_otp.clone()
    }

    pub fn dismiss_otp(&self) {
        self.inner.lock().expect("clipboard lock").latest_otp = None;
    }

    pub fn toggle_pin(&self, id: &str) {
        let mut g = self.inner.lock().expect("clipboard lock");
        if let Some(item) = g.history.iter_mut().find(|i| i.id == id) {
            item.pinned = !item.pinned;
            if item.pinned && !item.is_sensitive {
                item.expires_unix = None;
            }
        }
    }

    pub fn delete_item(&self, id: &str) -> Option<ClipboardHistoryItem> {
        let mut g = self.inner.lock().expect("clipboard lock");
        if let Some(pos) = g.history.iter().position(|i| i.id == id) {
            return g.history.remove(pos);
        }
        None
    }

    pub fn restore_item(&self, item: ClipboardHistoryItem) {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.history.retain(|i| i.id != item.id && i.content_hash != item.content_hash);
        while g.history.len() >= MAX_HISTORY_ITEMS {
            if let Some(pos) = g.history.iter().rposition(|i| !i.pinned) {
                g.history.remove(pos);
            } else {
                g.history.pop_back();
            }
        }
        g.history.push_front(item);
    }

    pub fn clear_unpinned(&self) {
        let mut g = self.inner.lock().expect("clipboard lock");
        g.history.retain(|i| i.pinned);
    }

    pub fn copy_history_item_to_pc(&self, id: &str) -> Result<(), String> {
        let item = {
            let g = self.inner.lock().expect("clipboard lock");
            g.history
                .iter()
                .find(|i| i.id == id)
                .cloned()
                .ok_or_else(|| "Clipboard item expired or removed".to_string())?
        };
        let mut cb = Clipboard::new().map_err(|e| format!("Clipboard open failed: {e}"))?;
        if item.kind == "image" {
            if let Some(data_url) = &item.image_data_url {
                let b64 = data_url.split(',').nth(1).unwrap_or("");
                let png = base64::engine::general_purpose::STANDARD
                    .decode(b64)
                    .map_err(|e| format!("decode image: {e}"))?;
                let dyn_img = image::load_from_memory(&png)
                    .map_err(|e| format!("load image: {e}"))?;
                let rgba = dyn_img.to_rgba8();
                let (w, h) = rgba.dimensions();
                let img = ImageData {
                    width: w as usize,
                    height: h as usize,
                    bytes: rgba.into_raw().into(),
                };
                cb.set_image(img).map_err(|e| format!("set_image: {e}"))?;
            }
        } else {
            cb.set_text(item.text.clone())
                .map_err(|e| format!("set_text: {e}"))?;
        }
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.suppress_hashes.retain(|(_, t)| *t > Instant::now());
        g.suppress_hashes.push_back((item.content_hash, Instant::now() + Duration::from_millis(1800)));
        while g.suppress_hashes.len() > 24 {
            g.suppress_hashes.pop_front();
        }
        Ok(())
    }

    pub fn push_text_to_phone(&self, text: String, sensitive: bool) -> Result<(), String> {
        if text.is_empty() {
            return Err("Text cannot be empty".to_string());
        }
        let hash = sha256_hex(text.as_bytes());
        let expiry = {
            let g = self.inner.lock().expect("clipboard lock");
            if sensitive { g.sensitive_expiry_sec } else { 0 }
        };
        self.record_item(
            "text",
            text.clone(),
            None,
            hash.clone(),
            "pc",
            sensitive,
            expiry,
        );
        self.session
            .send_payload_blocking(v1::envelope::Payload::ClipboardSync(v1::ClipboardSync {
                item_id: Uuid::new_v4().to_string(),
                kind: v1::ClipboardKind::ClipText as i32,
                text,
                html: String::new(),
                binary_data: Vec::new(),
                content_hash: hash,
                source_device_id: self.device_id.clone(),
                is_sensitive: sensitive,
                auto_expire_sec: expiry,
            }))
    }

    pub fn start(self: Arc<Self>) {
        // 1. Inbound Protobuf listener (Phone -> PC Clipboard & OTP)
        let mod_in = Arc::clone(&self);
        let mut rx = self.session.subscribe_inbound();
        tokio::spawn(async move {
            loop {
                match rx.recv().await {
                    Ok(env) => match env.payload {
                        Some(v1::envelope::Payload::ClipboardSync(sync)) => {
                            mod_in.handle_remote_clipboard(sync);
                        }
                        Some(v1::envelope::Payload::OtpAlert(otp)) => {
                            mod_in.handle_remote_otp(otp);
                        }
                        _ => {}
                    },
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });

        // 2. Event-driven Local PC Clipboard watcher (woken by WM_CLIPBOARDUPDATE — 0% idle CPU!)
        let mod_watch = Arc::clone(&self);
        let rx_opt = self.wake_rx.lock().expect("clip rx lock").take();
        std::thread::spawn(move || {
            let mut cb = match Clipboard::new() {
                Ok(c) => c,
                Err(e) => {
                    mod_watch
                        .diag
                        .warn("Clipboard", format!("Could not open OS clipboard: {e}"));
                    return;
                }
            };
            if let Ok(text) = cb.get_text() {
                let mut g = mod_watch.inner.lock().expect("clipboard lock");
                g.last_local_hash = sha256_hex(text.as_bytes());
            }

            loop {
                // Sleep cleanly until WM_CLIPBOARDUPDATE fires (Windows) or 2s poll (Linux/macOS where OS listener is unavailable)
                let woken_by_change = if cfg!(windows) {
                    match &rx_opt {
                        Some(rx) => rx.recv_timeout(Duration::from_secs(10)).is_ok(),
                        None => {
                            std::thread::sleep(Duration::from_secs(2));
                            true
                        }
                    }
                } else {
                    std::thread::sleep(Duration::from_secs(2));
                    true
                };

                mod_watch.purge_expired(&mut cb);

                if !woken_by_change {
                    continue;
                }

                let (enabled, connected, expiry_sec) = {
                    let g = mod_watch.inner.lock().expect("clipboard lock");
                    (
                        g.auto_sync_enabled,
                        mod_watch.session.snapshot().connected,
                        g.sensitive_expiry_sec,
                    )
                };
                if !enabled || !connected {
                    continue;
                }

                // Prefer text first; only fetch image bytes when OS actually signals a clipboard change!
                if let Ok(text) = cb.get_text() {
                    if !text.is_empty() {
                        let hash = sha256_hex(text.as_bytes());
                        if mod_watch.should_emit_local(&hash) {
                            let sensitive = is_sensitive_text(&text);
                            let exp = if sensitive { expiry_sec } else { 0 };
                            mod_watch.record_item(
                                "text",
                                text.clone(),
                                None,
                                hash.clone(),
                                "pc",
                                sensitive,
                                exp,
                            );
                            let res = mod_watch.session.send_payload_blocking(
                                v1::envelope::Payload::ClipboardSync(v1::ClipboardSync {
                                    item_id: Uuid::new_v4().to_string(),
                                    kind: v1::ClipboardKind::ClipText as i32,
                                    text,
                                    html: String::new(),
                                    binary_data: Vec::new(),
                                    content_hash: hash,
                                    source_device_id: mod_watch.device_id.clone(),
                                    is_sensitive: sensitive,
                                    auto_expire_sec: exp,
                                }),
                            );
                            if res.is_ok() {
                                mod_watch.diag.info("Clipboard", "Synced PC text -> Phone");
                            }
                        }
                        continue;
                    }
                }

                if let Ok(img) = cb.get_image() {
                    let hash = sha256_hex(&img.bytes);
                    let max_img_bytes = mod_watch.inner.lock().expect("clipboard lock").max_image_bytes;
                    if mod_watch.should_emit_local(&hash) {
                        if let Ok(png_bytes) = encode_rgba_to_png(&img) {
                            if png_bytes.len() <= max_img_bytes {
                                let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
                                let data_url = format!("data:image/png;base64,{b64}");
                                mod_watch.record_item(
                                    "image",
                                    format!("Image {}×{}", img.width, img.height),
                                    Some(data_url),
                                    hash.clone(),
                                    "pc",
                                    false,
                                    0,
                                );
                                let res = mod_watch.session.send_payload_blocking(
                                    v1::envelope::Payload::ClipboardSync(v1::ClipboardSync {
                                        item_id: Uuid::new_v4().to_string(),
                                        kind: v1::ClipboardKind::ClipImagePng as i32,
                                        text: String::new(),
                                        html: String::new(),
                                        binary_data: png_bytes,
                                        content_hash: hash,
                                        source_device_id: mod_watch.device_id.clone(),
                                        is_sensitive: false,
                                        auto_expire_sec: 0,
                                    }),
                                );
                                if res.is_ok() {
                                    mod_watch.diag.info("Clipboard", "Synced PC image -> Phone");
                                }
                            }
                        }
                    }
                }
            }
        });
    }

    fn should_emit_local(&self, hash: &str) -> bool {
        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        g.suppress_hashes.retain(|(_, t)| *t > now);
        if g.suppress_hashes.iter().any(|(sup, _)| sup == hash) {
            g.last_local_hash = hash.to_string();
            return false;
        }
        if g.last_local_hash == hash {
            return false;
        }
        g.last_local_hash = hash.to_string();
        true
    }

    fn handle_remote_clipboard(&self, sync: v1::ClipboardSync) {
        if sync.source_device_id == self.device_id {
            return;
        }
        let kind = v1::ClipboardKind::try_from(sync.kind).unwrap_or(v1::ClipboardKind::ClipText);
        match kind {
            v1::ClipboardKind::ClipImagePng | v1::ClipboardKind::ClipImageWebp => {
                let raw = sync.binary_data;
                let max_img_bytes = self.inner.lock().expect("clipboard lock").max_image_bytes;
                if raw.is_empty() || raw.len() > max_img_bytes {
                    return;
                }
                if let Ok(dyn_img) = image::load_from_memory(&raw) {
                    let rgba = dyn_img.to_rgba8();
                    let (w, h) = rgba.dimensions();
                    // Always hash canonical raw RGBA bytes so WM_CLIPBOARDUPDATE never echoes Phone -> PC -> Phone!
                    let rgba_hash = sha256_hex(rgba.as_raw());
                    let mut png_out = Vec::new();
                    let _ = DynamicImage::ImageRgba8(rgba.clone())
                        .write_to(&mut Cursor::new(&mut png_out), ImageFormat::Png);
                    let data_url = format!(
                        "data:image/png;base64,{}",
                        base64::engine::general_purpose::STANDARD.encode(&png_out)
                    );

                    {
                        let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                        let exp_at = Instant::now() + Duration::from_millis(2200);
                        g.suppress_hashes.retain(|(_, t)| *t > Instant::now());
                        g.suppress_hashes.push_back((rgba_hash.clone(), exp_at));
                        if !sync.content_hash.is_empty() && sync.content_hash != rgba_hash {
                            g.suppress_hashes.push_back((sync.content_hash.clone(), exp_at));
                        }
                        while g.suppress_hashes.len() > 24 {
                            g.suppress_hashes.pop_front();
                        }
                        g.last_local_hash = rgba_hash.clone();
                    }

                    if let Ok(mut cb) = Clipboard::new() {
                        let _ = cb.set_image(ImageData {
                            width: w as usize,
                            height: h as usize,
                            bytes: rgba.into_raw().into(),
                        });
                    }
                    self.record_item(
                        "image",
                        format!("Phone Image {w}×{h}"),
                        Some(data_url),
                        rgba_hash,
                        "phone",
                        false,
                        0,
                    );
                    self.diag.info("Clipboard", format!("Received image ({w}×{h}) from Phone"));
                }
            }
            _ => {
                if sync.text.is_empty() {
                    return;
                }
                let hash = if sync.content_hash.is_empty() {
                    sha256_hex(sync.text.as_bytes())
                } else {
                    sync.content_hash.clone()
                };
                {
                    let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                    g.suppress_hashes.retain(|(_, t)| *t > Instant::now());
                    g.suppress_hashes.push_back((hash.clone(), Instant::now() + Duration::from_millis(2200)));
                    while g.suppress_hashes.len() > 24 {
                        g.suppress_hashes.pop_front();
                    }
                    g.last_local_hash = hash.clone();
                }
                if let Ok(mut cb) = Clipboard::new() {
                    let _ = cb.set_text(sync.text.clone());
                }
                let exp = if sync.is_sensitive {
                    if sync.auto_expire_sec > 0 {
                        sync.auto_expire_sec
                    } else {
                        self.inner.lock().expect("clipboard lock").sensitive_expiry_sec
                    }
                } else {
                    0
                };
                self.record_item(
                    "text",
                    sync.text,
                    None,
                    hash,
                    "phone",
                    sync.is_sensitive,
                    exp,
                );
                self.diag.info("Clipboard", "Received text from Phone -> PC clipboard");
            }
        }
    }

    fn handle_remote_otp(&self, otp: v1::OtpAlert) {
        if otp.code.is_empty() {
            return;
        }
        let now = chrono::Utc::now().timestamp();
        let ttl = if otp.auto_expire_sec > 0 {
            otp.auto_expire_sec
        } else {
            self.inner.lock().expect("clipboard lock").sensitive_expiry_sec
        };
        let hash = sha256_hex(otp.code.as_bytes());
        let auto_copy = {
            let mut g = self.inner.lock().expect("clipboard lock");
            g.latest_otp = Some(OtpAlertState {
                id: otp.id.clone(),
                code: otp.code.clone(),
                sender: otp.sender.clone(),
                preview: otp.preview.clone(),
                received_unix: now,
                expires_unix: now + ttl as i64,
            });
            if g.otp_auto_copy {
                g.suppress_hashes.retain(|(_, t)| *t > Instant::now());
                g.suppress_hashes.push_back((hash.clone(), Instant::now() + Duration::from_millis(2200)));
                while g.suppress_hashes.len() > 24 {
                    g.suppress_hashes.pop_front();
                }
                g.last_local_hash = hash.clone();
            }
            g.otp_auto_copy
        };

        if auto_copy {
            if let Ok(mut cb) = Clipboard::new() {
                let _ = cb.set_text(otp.code.clone());
            }
            self.record_item(
                "text",
                otp.code.clone(),
                None,
                hash,
                "phone",
                true,
                ttl,
            );
        }
        self.diag.info(
            "OTP",
            format!("OTP detected from {} (auto-expires in {}s)", otp.sender, ttl),
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn record_item(
        &self,
        kind: &str,
        text: String,
        image_data_url: Option<String>,
        content_hash: String,
        source: &str,
        is_sensitive: bool,
        expiry_sec: u32,
    ) {
        let now = chrono::Utc::now().timestamp();
        let mut g = self.inner.lock().expect("clipboard lock");
        let effective_expiry = if is_sensitive {
            expiry_sec
        } else {
            g.history_retention_sec
        };
        let expires_unix = if effective_expiry > 0 {
            Some(now + effective_expiry as i64)
        } else {
            None
        };
        // Deduplicate consecutive identical hashes
        g.history.retain(|item| item.content_hash != content_hash);
        if g.history.len() >= MAX_HISTORY_ITEMS {
            if let Some(pos) = g.history.iter().rposition(|i| !i.pinned) {
                g.history.remove(pos);
            } else {
                g.history.pop_back();
            }
        }
        g.history.push_front(ClipboardHistoryItem {
            id: Uuid::new_v4().to_string(),
            kind: kind.to_string(),
            text,
            image_data_url,
            content_hash,
            source: source.to_string(),
            pinned: false,
            is_sensitive,
            created_unix: now,
            expires_unix,
        });
    }

    fn purge_expired(&self, cb: &mut Clipboard) {
        let now = chrono::Utc::now().timestamp();
        let mut expired_hashes = Vec::new();
        {
            let mut g = self.inner.lock().expect("clipboard lock");
            g.history.retain(|item| {
                let keep = keeps_history_item(item, now);
                if !keep {
                    expired_hashes.push(item.content_hash.clone());
                }
                keep
            });
            if let Some(otp) = &g.latest_otp {
                if otp.expires_unix <= now {
                    g.latest_otp = None;
                }
            }
        }
        if !expired_hashes.is_empty() {
            if let Ok(cur) = cb.get_text() {
                let cur_hash = sha256_hex(cur.as_bytes());
                if expired_hashes.contains(&cur_hash) {
                    let _ = cb.clear();
                    self.diag.info("Clipboard", "Auto-purged expired sensitive item from Windows clipboard");
                }
            }
        }
    }
}

fn keeps_history_item(item: &ClipboardHistoryItem, now: i64) -> bool {
    // expires_unix == None means "Never auto-delete" (both normal & sensitive if configured to 0)
    if item.pinned {
        return true;
    }
    item.expires_unix.map(|exp| exp > now).unwrap_or(true)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

fn encode_rgba_to_png(img: &ImageData<'_>) -> Result<Vec<u8>, String> {
    let rgba = RgbaImage::from_raw(img.width as u32, img.height as u32, img.bytes.to_vec())
        .ok_or_else(|| "invalid RGBA buffer".to_string())?;
    let mut out = Vec::new();
    DynamicImage::ImageRgba8(rgba)
        .write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
        .map_err(|e| format!("png encode: {e}"))?;
    Ok(out)
}

pub fn is_sensitive_text(text: &str) -> bool {
    static OTP_RE: std::sync::OnceLock<Option<Regex>> = std::sync::OnceLock::new();
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.len() > 4096 {
        return false;
    }
    let lower = trimmed.to_lowercase();
    if lower.starts_with("sk-")
        || lower.starts_with("ghp_")
        || lower.starts_with("github_pat_")
        || lower.starts_with("akia")
        || lower.starts_with("xoxb-")
        || lower.starts_with("aiza")
        || lower.starts_with("glpat-")
        || lower.starts_with("hf_")
        || lower.starts_with("npm_")
        || lower.starts_with("eyj")
        || trimmed.contains("-----BEGIN ")
    {
        return true;
    }
    if trimmed.len() <= 256 {
        if let Some(re) = OTP_RE.get_or_init(|| {
            Regex::new(r"(?i)\b(otp|one[- ]time|verification code|passcode|2fa)\b").ok()
        }) {
            if re.is_match(trimmed) {
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_sensitive_tokens_and_otps() {
        assert!(is_sensitive_text("Your OTP is 482910"));
        assert!(is_sensitive_text("ghp_1234567890abcdef"));
        assert!(!is_sensitive_text("https://example.com/docs/getting-started"));
    }
}
