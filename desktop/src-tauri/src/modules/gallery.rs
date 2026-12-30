use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine;
use serde::Serialize;
use uuid::Uuid;

use crate::core::config::app_data_dir;
use crate::core::diagnostics::DiagnosticsStore;
use crate::core::session::SessionManager;
use crate::proto::v1;

const DEFAULT_CACHE_CAP_BYTES: u64 = 250 * 1024 * 1024; // 250 MB

#[derive(Debug, Clone, Serialize)]
pub struct GalleryAlbumDto {
    pub bucket_id: String,
    pub name: String,
    pub item_count: u32,
    pub cover_media_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GalleryItemDto {
    pub media_id: String,
    pub filename: String,
    pub mime_type: String,
    pub kind: String, // "image" | "video"
    pub size_bytes: u64,
    pub width: u32,
    pub height: u32,
    pub duration_ms: u64,
    pub date_modified_sec: i64,
    pub bucket_id: String,
    pub bucket_name: String,
    pub thumb_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScreenshotBannerDto {
    pub item: GalleryItemDto,
    pub preview_data_url: Option<String>,
    pub received_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct GallerySnapshotDto {
    pub items: Vec<GalleryItemDto>,
    pub albums: Vec<GalleryAlbumDto>,
    pub total_count: u32,
    pub cache_size_bytes: u64,
    pub latest_screenshot: Option<ScreenshotBannerDto>,
    pub staged_files: HashMap<String, String>,
    pub last_action_msg: Option<String>,
}

struct GalleryInner {
    items: Vec<GalleryItemDto>,
    albums: Vec<GalleryAlbumDto>,
    total_count: u32,
    thumbs_b64: HashMap<String, String>,
    lru_order: VecDeque<String>,
    latest_screenshot: Option<ScreenshotBannerDto>,
    staged_files: HashMap<String, String>, // media_id -> local full-res path
    pending_drag_media_ids: HashMap<String, String>, // transfer_id -> media_id
    in_flight_fetches: HashMap<String, std::time::Instant>, // media_id -> fetch requested at
    in_flight_thumbs: HashMap<String, std::time::Instant>, // media_id -> auto-thumb requested at
    last_action_msg: Option<String>,
}

pub struct GalleryModule {
    session: Arc<SessionManager>,
    diag: Arc<DiagnosticsStore>,
    cache_dir: PathBuf,
    stage_dir: PathBuf,
    inner: Arc<Mutex<GalleryInner>>,
}

impl GalleryModule {
    pub fn new(session: Arc<SessionManager>, diag: Arc<DiagnosticsStore>) -> Arc<Self> {
        let cache_dir = app_data_dir().join("thumb_cache");
        let stage_dir = std::env::temp_dir().join("BridgerDroid").join("drag_stage");
        let _ = fs::create_dir_all(&cache_dir);
        let _ = fs::create_dir_all(&stage_dir);

        Arc::new(Self {
            session,
            diag,
            cache_dir,
            stage_dir,
            inner: Arc::new(Mutex::new(GalleryInner {
                items: Vec::new(),
                albums: Vec::new(),
                total_count: 0,
                thumbs_b64: HashMap::new(),
                lru_order: VecDeque::new(),
                latest_screenshot: None,
                staged_files: HashMap::new(),
                pending_drag_media_ids: HashMap::new(),
                in_flight_fetches: HashMap::new(),
                in_flight_thumbs: HashMap::new(),
                last_action_msg: None,
            })),
        })
    }

    pub fn stage_dir(&self) -> &PathBuf {
        &self.stage_dir
    }

    pub fn start(self: Arc<Self>) {
        let mut rx = self.session.subscribe_inbound();
        tokio::spawn(async move {
            loop {
                match rx.recv().await {
                    Ok(env) => match env.payload {
                        Some(v1::envelope::Payload::GalleryListRes(res)) => {
                            self.handle_list_response(res);
                        }
                        Some(v1::envelope::Payload::GalleryThumbRes(res)) => {
                            self.handle_thumb_response(res);
                        }
                        Some(v1::envelope::Payload::GalleryActionRes(res)) => {
                            let msg = if res.ok {
                                format!("Gallery action completed ({})", res.request_id)
                            } else {
                                format!("Gallery action failed: {}", res.error)
                            };
                            self.inner.lock().expect("gallery lock").last_action_msg = Some(msg);
                        }
                        Some(v1::envelope::Payload::ScreenshotEvent(ev)) => {
                            self.handle_screenshot_event(ev);
                        }
                        _ => {}
                    },
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });
    }

    pub fn request_list(
        &self,
        bucket_id: String,
        offset: u32,
        limit: u32,
        include_albums: bool,
    ) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::GalleryListReq(
                v1::GalleryListRequest {
                    bucket_id,
                    offset,
                    limit,
                    include_albums,
                },
            ))
    }

    pub fn request_thumbs(&self, media_ids: Vec<String>, size_px: u32) -> Result<(), String> {
        let mut missing = Vec::new();
        for id in media_ids {
            if self.load_cached_thumb(&id).is_none() {
                missing.push(id);
            }
        }
        if missing.is_empty() {
            return Ok(());
        }
        self.session
            .send_payload_blocking(v1::envelope::Payload::GalleryThumbReq(
                v1::GalleryThumbRequest {
                    media_ids: missing,
                    size_px: size_px.clamp(120, 512),
                },
            ))
    }

    pub fn request_action(&self, media_id: String, action: &str) -> Result<String, String> {
        let kind = match action {
            "delete" => v1::GalleryActionKind::GalleryDelete,
            "favorite" => v1::GalleryActionKind::GalleryFavorite,
            "unfavorite" => v1::GalleryActionKind::GalleryUnfavorite,
            "fetch_full" => v1::GalleryActionKind::GalleryFetchFull,
            _ => return Err(format!("Unknown gallery action: {action}")),
        };
        let req_id = Uuid::new_v4().to_string();
        self.session
            .send_payload_blocking(v1::envelope::Payload::GalleryActionReq(
                v1::GalleryActionRequest {
                    request_id: req_id.clone(),
                    media_id,
                    action: kind as i32,
                },
            ))?;
        Ok(req_id)
    }

    pub fn request_fetch_full_dedup(&self, media_id: String) -> Result<bool, String> {
        let now = std::time::Instant::now();
        {
            let mut g = self.inner.lock().expect("gallery lock");
            if g.staged_files
                .get(&media_id)
                .map(|p| PathBuf::from(p).exists())
                .unwrap_or(false)
            {
                return Ok(false);
            }
            g.in_flight_fetches
                .retain(|_, ts| now.duration_since(*ts) < std::time::Duration::from_secs(60));
            if g.in_flight_fetches.contains_key(&media_id) {
                return Ok(false);
            }
            g.in_flight_fetches.insert(media_id.clone(), now);
        }
        match self.request_action(media_id.clone(), "fetch_full") {
            Ok(_) => Ok(true),
            Err(e) => {
                self.inner
                    .lock()
                    .expect("gallery lock")
                    .in_flight_fetches
                    .remove(&media_id);
                Err(e)
            }
        }
    }

    pub fn register_staged_file(&self, media_id: String, local_path: String) {
        let mut g = self.inner.lock().expect("gallery lock");
        g.in_flight_fetches.remove(&media_id);
        g.staged_files.insert(media_id, local_path);
    }

    pub fn staged_path(&self, media_id: &str) -> Option<String> {
        let g = self.inner.lock().expect("gallery lock");
        g.staged_files.get(media_id).cloned().filter(|p| PathBuf::from(p).exists())
    }

    pub fn best_local_path_for_ocr(&self, media_id: &str) -> Option<String> {
        if let Some(p) = self.staged_path(media_id) {
            return Some(p);
        }
        let thumb = self.thumb_path(media_id);
        if thumb.exists() {
            return Some(thumb.to_string_lossy().to_string());
        }
        None
    }

    pub fn latest_screenshot_path(&self) -> Option<String> {
        let g = self.inner.lock().expect("gallery lock");
        let id = g.latest_screenshot.as_ref()?.item.media_id.clone();
        drop(g);
        self.best_local_path_for_ocr(&id)
    }

    pub fn dismiss_screenshot(&self) {
        self.inner.lock().expect("gallery lock").latest_screenshot = None;
    }

    pub fn bind_drag_transfer(&self, transfer_id: String, media_id: String) {
        self.inner
            .lock()
            .expect("gallery lock")
            .pending_drag_media_ids
            .insert(transfer_id, media_id);
    }

    pub fn take_drag_media_id(&self, transfer_id: &str) -> Option<String> {
        self.inner
            .lock()
            .expect("gallery lock")
            .pending_drag_media_ids
            .remove(transfer_id)
    }

    pub fn trim_memory_cache(&self) {
        let mut g = self.inner.lock().expect("gallery lock");
        g.thumbs_b64.clear();
        g.lru_order.clear();
        for item in &mut g.items {
            item.thumb_data_url = None;
        }
    }

    pub fn clear_thumb_cache(&self) -> Result<(), String> {
        if let Ok(entries) = fs::read_dir(&self.cache_dir) {
            for e in entries.flatten() {
                let _ = fs::remove_file(e.path());
            }
        }
        let mut g = self.inner.lock().expect("gallery lock");
        g.thumbs_b64.clear();
        g.lru_order.clear();
        for item in &mut g.items {
            item.thumb_data_url = None;
        }
        self.diag.info("Gallery", "Cleared thumbnail LRU disk cache");
        Ok(())
    }

    pub fn snapshot(&self) -> GallerySnapshotDto {
        let cache_size_bytes = dir_size_bytes(&self.cache_dir);
        let g = self.inner.lock().expect("gallery lock");
        GallerySnapshotDto {
            items: g.items.clone(),
            albums: g.albums.clone(),
            total_count: g.total_count,
            cache_size_bytes,
            latest_screenshot: g.latest_screenshot.clone(),
            staged_files: g.staged_files.clone(),
            last_action_msg: g.last_action_msg.clone(),
        }
    }

    fn handle_list_response(&self, res: v1::GalleryListResponse) {
        let mut g = self.inner.lock().expect("gallery lock");
        if !res.albums.is_empty() {
            g.albums = res
                .albums
                .into_iter()
                .map(|a| GalleryAlbumDto {
                    bucket_id: a.bucket_id,
                    name: a.name,
                    item_count: a.item_count,
                    cover_media_id: a.cover_media_id,
                })
                .collect();
        }
        g.total_count = res.total_count;
        let items: Vec<GalleryItemDto> = res
            .items
            .into_iter()
            .map(|it| {
                let thumb = g.thumbs_b64.get(&it.media_id).cloned().or_else(|| {
                    let path = self.thumb_path(&it.media_id);
                    fs::read(path).ok().map(|b| {
                        format!(
                            "data:image/webp;base64,{}",
                            base64::engine::general_purpose::STANDARD.encode(b)
                        )
                    })
                });
                GalleryItemDto {
                    media_id: it.media_id,
                    filename: it.filename,
                    mime_type: it.mime_type,
                    kind: if it.kind == v1::MediaKind::MediaVideo as i32 {
                        "video".to_string()
                    } else {
                        "image".to_string()
                    },
                    size_bytes: it.size_bytes,
                    width: it.width,
                    height: it.height,
                    duration_ms: it.duration_ms,
                    date_modified_sec: it.date_modified_sec,
                    bucket_id: it.bucket_id,
                    bucket_name: it.bucket_name,
                    thumb_data_url: thumb,
                }
            })
            .collect();
        let now = std::time::Instant::now();
        g.in_flight_thumbs
            .retain(|_, ts| now.duration_since(*ts) < std::time::Duration::from_secs(90));
        let mut missing_thumbs: Vec<String> = Vec::new();
        for it in &items {
            if it.thumb_data_url.is_none() && !g.in_flight_thumbs.contains_key(&it.media_id) {
                g.in_flight_thumbs.insert(it.media_id.clone(), now);
                missing_thumbs.push(it.media_id.clone());
                if missing_thumbs.len() >= 8 {
                    break;
                }
            }
        }
        g.items = items;
        self.diag
            .info("Gallery", format!("Loaded {} gallery item(s) ({} total)", g.items.len(), g.total_count));
        drop(g);
        if !missing_thumbs.is_empty() {
            if let Err(err) = self.request_thumbs(missing_thumbs.clone(), 256) {
                let mut g = self.inner.lock().expect("gallery lock");
                for id in &missing_thumbs {
                    g.in_flight_thumbs.remove(id);
                }
                self.diag
                    .warn("Gallery", format!("Auto-thumbnail request failed: {err}"));
            }
        }
    }

    fn handle_thumb_response(&self, res: v1::GalleryThumbResponse) {
        if res.webp_bytes.is_empty() {
            return;
        }
        let path = self.thumb_path(&res.media_id);
        let _ = fs::write(&path, &res.webp_bytes);
        self.evict_if_over_cap();

        let data_url = format!(
            "data:image/webp;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&res.webp_bytes)
        );
        let mut g = self.inner.lock().expect("gallery lock");
        g.in_flight_thumbs.remove(&res.media_id);
        g.thumbs_b64.insert(res.media_id.clone(), data_url.clone());
        g.lru_order.retain(|x| x != &res.media_id);
        g.lru_order.push_front(res.media_id.clone());
        while g.lru_order.len() > 80 {
            if let Some(evict) = g.lru_order.pop_back() {
                g.thumbs_b64.remove(&evict);
            }
        }
        for item in &mut g.items {
            if item.media_id == res.media_id {
                item.thumb_data_url = Some(data_url.clone());
            }
        }
    }

    fn handle_screenshot_event(&self, ev: v1::ScreenshotEvent) {
        let Some(it) = ev.item else {
            return;
        };
        let preview = if ev.preview_webp.is_empty() {
            None
        } else {
            let _ = fs::write(self.thumb_path(&it.media_id), &ev.preview_webp);
            Some(format!(
                "data:image/webp;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(&ev.preview_webp)
            ))
        };
        let dto = GalleryItemDto {
            media_id: it.media_id.clone(),
            filename: it.filename.clone(),
            mime_type: it.mime_type,
            kind: "image".to_string(),
            size_bytes: it.size_bytes,
            width: it.width,
            height: it.height,
            duration_ms: 0,
            date_modified_sec: it.date_modified_sec,
            bucket_id: it.bucket_id,
            bucket_name: it.bucket_name,
            thumb_data_url: preview.clone(),
        };
        let mut g = self.inner.lock().expect("gallery lock");
        g.items.retain(|i| i.media_id != dto.media_id);
        g.items.insert(0, dto.clone());
        g.latest_screenshot = Some(ScreenshotBannerDto {
            item: dto,
            preview_data_url: preview,
            received_unix: chrono::Utc::now().timestamp(),
        });
        self.diag.info("Gallery", format!("Instant screenshot received: {}", it.filename));
    }

    fn load_cached_thumb(&self, media_id: &str) -> Option<String> {
        {
            let g = self.inner.lock().expect("gallery lock");
            if let Some(hit) = g.thumbs_b64.get(media_id) {
                return Some(hit.clone());
            }
        }
        let path = self.thumb_path(media_id);
        let bytes = fs::read(path).ok()?;
        let data_url = format!(
            "data:image/webp;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        );
        self.inner
            .lock()
            .expect("gallery lock")
            .thumbs_b64
            .insert(media_id.to_string(), data_url.clone());
        Some(data_url)
    }

    fn thumb_path(&self, media_id: &str) -> PathBuf {
        let safe: String = media_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        self.cache_dir.join(format!("{safe}.webp"))
    }

    fn evict_if_over_cap(&self) {
        let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = fs::read_dir(&self.cache_dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let meta = e.metadata().ok()?;
                Some((e.path(), meta.len(), meta.modified().ok()?))
            })
            .collect();
        let mut total: u64 = files.iter().map(|f| f.1).sum();
        if total <= DEFAULT_CACHE_CAP_BYTES {
            return;
        }
        files.sort_by_key(|f| f.2);
        for (path, len, _) in files {
            if total <= (DEFAULT_CACHE_CAP_BYTES * 8 / 10) {
                break;
            }
            if fs::remove_file(path).is_ok() {
                total = total.saturating_sub(len);
            }
        }
    }
}

fn dir_size_bytes(dir: &PathBuf) -> u64 {
    fs::read_dir(dir)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum()
}
