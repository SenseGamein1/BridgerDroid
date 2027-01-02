use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::core::diagnostics::DiagnosticsStore;
use crate::core::session::SessionManager;
use crate::modules::gallery::GalleryModule;
use crate::platform::{PlatformBackend, RichToastAction, RichToastPayload};
use crate::proto::v1;

// 16 KB chunks match a single TLS 1.3 record so Lane 0 control & Lane 1 media preempt bulk transfers cleanly
const CHUNK_SIZE: usize = 16 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct TransferItemDto {
    pub transfer_id: String,
    pub filename: String,
    pub direction: String, // "send" | "receive"
    pub total_bytes: u64,
    pub transferred_bytes: u64,
    pub state: String, // "pending" | "active" | "paused" | "completed" | "failed"
    pub local_path: String,
    pub error: Option<String>,
    pub speed_kbps: u64,
    pub is_drag_stage: bool,
    pub started_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct StorageEntryDto {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_sec: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct StorageBrowseDto {
    pub path: String,
    pub entries: Vec<StorageEntryDto>,
    pub error: String,
}

struct ActiveTransfer {
    dto: TransferItemDto,
    expected_sha256: String,
    paused: bool,
    media_id: Option<String>,
    received_bytes_exact: u64,
    part_file: Option<fs::File>,
    last_ack_bytes: u64,
    last_ack_at: std::time::Instant,
}

struct TransferInner {
    download_dir: PathBuf,
    auto_accept_trusted: bool,
    open_folder_on_receive: bool,
    transfers: HashMap<String, ActiveTransfer>,
    last_browse: StorageBrowseDto,
}

pub struct TransferModule {
    session: Arc<SessionManager>,
    gallery: Arc<GalleryModule>,
    platform: Arc<dyn PlatformBackend>,
    diag: Arc<DiagnosticsStore>,
    inner: Arc<Mutex<TransferInner>>,
}

impl TransferModule {
    pub fn new(
        session: Arc<SessionManager>,
        gallery: Arc<GalleryModule>,
        platform: Arc<dyn PlatformBackend>,
        diag: Arc<DiagnosticsStore>,
    ) -> Arc<Self> {
        let dl = dirs::download_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("BridgerDroid");
        let _ = fs::create_dir_all(&dl);
        Arc::new(Self {
            session,
            gallery,
            platform,
            diag,
            inner: Arc::new(Mutex::new(TransferInner {
                download_dir: dl,
                auto_accept_trusted: true,
                open_folder_on_receive: false,
                transfers: HashMap::new(),
                last_browse: StorageBrowseDto {
                    path: String::new(),
                    entries: Vec::new(),
                    error: String::new(),
                },
            })),
        })
    }

    pub fn download_dir(&self) -> PathBuf {
        self.inner.lock().expect("transfer lock").download_dir.clone()
    }

    pub fn set_download_dir(&self, path: String) -> Result<(), String> {
        let pb = PathBuf::from(&path);
        fs::create_dir_all(&pb).map_err(|e| format!("Invalid download folder: {e}"))?;
        self.inner.lock().expect("transfer lock").download_dir = pb;
        Ok(())
    }

    pub fn update_file_prefs(&self, auto_accept_trusted: bool, open_folder_on_receive: bool) {
        let mut g = self.inner.lock().expect("transfer lock");
        g.auto_accept_trusted = auto_accept_trusted;
        g.open_folder_on_receive = open_folder_on_receive;
    }

    pub fn approve_transfer(&self, transfer_id: &str) -> Result<(), String> {
        let mut g = self.inner.lock().expect("transfer lock");
        let Some(t) = g.transfers.get_mut(transfer_id) else {
            return Err("Transfer not found".to_string());
        };
        if t.dto.state != "awaiting_approval" {
            return Ok(());
        }
        t.dto.state = "active".to_string();
        drop(g);
        self.session
            .send_payload_blocking(v1::envelope::Payload::TransferAccept(v1::TransferAccept {
                transfer_id: transfer_id.to_string(),
                accepted: true,
                resume_offset: 0,
                reason: String::new(),
            }))
    }

    pub fn reject_transfer(&self, transfer_id: &str) -> Result<(), String> {
        let mut g = self.inner.lock().expect("transfer lock");
        let Some(t) = g.transfers.get_mut(transfer_id) else {
            return Err("Transfer not found".to_string());
        };
        t.dto.state = "failed".to_string();
        t.dto.error = Some("Declined by user".to_string());
        drop(g);
        self.session
            .send_payload_blocking(v1::envelope::Payload::TransferAccept(v1::TransferAccept {
                transfer_id: transfer_id.to_string(),
                accepted: false,
                resume_offset: 0,
                reason: "Declined by user on PC".to_string(),
            }))
    }

    pub fn list_transfers(&self) -> Vec<TransferItemDto> {
        let mut list: Vec<TransferItemDto> = self
            .inner
            .lock()
            .expect("transfer lock")
            .transfers
            .values()
            .map(|t| t.dto.clone())
            .collect();
        list.sort_by_key(|a| std::cmp::Reverse(a.started_unix));
        list
    }

    pub fn last_storage_browse(&self) -> StorageBrowseDto {
        self.inner.lock().expect("transfer lock").last_browse.clone()
    }

    pub fn request_storage_browse(&self, path: String) -> Result<(), String> {
        self.session
            .send_payload_blocking(v1::envelope::Payload::FileBrowseReq(
                v1::FileBrowseRequest { path },
            ))
    }

    pub fn start(self: Arc<Self>) {
        let mut rx = self.session.subscribe_inbound();
        tokio::spawn(async move {
            loop {
                match rx.recv().await {
                    Ok(env) => match env.payload {
                        Some(v1::envelope::Payload::TransferOffer(offer)) => {
                            self.handle_offer(offer);
                        }
                        Some(v1::envelope::Payload::TransferAccept(acc)) => {
                            self.handle_accept(acc);
                        }
                        Some(v1::envelope::Payload::TransferChunk(chunk)) => {
                            self.handle_chunk(chunk);
                        }
                        Some(v1::envelope::Payload::TransferAck(ack)) => {
                            self.handle_ack(ack);
                        }
                        Some(v1::envelope::Payload::TransferComplete(done)) => {
                            self.handle_complete(done);
                        }
                        Some(v1::envelope::Payload::FileBrowseRes(res)) => {
                            self.handle_browse_res(res);
                        }
                        _ => {}
                    },
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(skipped)) => {
                        self.diag.warn(
                            "Transfer",
                            format!("Inbound buffer lagged by {skipped} frames"),
                        );
                        continue;
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });
    }

    pub fn send_file_to_phone(&self, local_path: &str) -> Result<String, String> {
        let pb = PathBuf::from(local_path);
        let meta = fs::metadata(&pb).map_err(|e| format!("Cannot read file: {e}"))?;
        if !meta.is_file() {
            return Err("Path is not a file".to_string());
        }
        let filename = pb
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "file.bin".to_string());
        let sha = file_sha256_hex(&pb)?;
        let transfer_id = Uuid::new_v4().to_string();
        let mime = guess_mime(&filename).to_string();

        self.inner.lock().expect("transfer lock").transfers.insert(
            transfer_id.clone(),
            ActiveTransfer {
                dto: TransferItemDto {
                    transfer_id: transfer_id.clone(),
                    filename: filename.clone(),
                    direction: "send".to_string(),
                    total_bytes: meta.len(),
                    transferred_bytes: 0,
                    state: "pending".to_string(),
                    local_path: local_path.to_string(),
                    error: None,
                    speed_kbps: 0,
                    is_drag_stage: false,
                    started_unix: chrono::Utc::now().timestamp(),
                },
                expected_sha256: sha.clone(),
                paused: false,
                media_id: None,
                received_bytes_exact: 0,
                part_file: None,
                last_ack_bytes: 0,
                last_ack_at: std::time::Instant::now(),
            },
        );

        self.session
            .send_payload_blocking(v1::envelope::Payload::TransferOffer(v1::TransferOffer {
                transfer_id: transfer_id.clone(),
                filename: filename.clone(),
                relative_path: String::new(),
                mime_type: mime,
                total_bytes: meta.len(),
                sha256_hex: sha,
                is_drag_stage: false,
                media_id: String::new(),
            }))?;

        self.diag
            .info("Transfer", format!("Offered {filename} ({} bytes) -> Phone", meta.len()));
        Ok(transfer_id)
    }

    pub fn toggle_pause(&self, transfer_id: &str) {
        let mut g = self.inner.lock().expect("transfer lock");
        if let Some(t) = g.transfers.get_mut(transfer_id) {
            t.paused = !t.paused;
            t.dto.state = if t.paused { "paused".to_string() } else { "active".to_string() };
        }
    }

    pub fn record_external_received(&self, filename: String, path: String, size_bytes: u64) {
        let id = Uuid::new_v4().to_string();
        self.inner.lock().expect("transfer lock").transfers.insert(
            id.clone(),
            ActiveTransfer {
                dto: TransferItemDto {
                    transfer_id: id,
                    filename: filename.clone(),
                    direction: "receive".to_string(),
                    total_bytes: size_bytes,
                    transferred_bytes: size_bytes,
                    state: "completed".to_string(),
                    local_path: path.clone(),
                    error: None,
                    speed_kbps: 0,
                    is_drag_stage: false,
                    started_unix: chrono::Utc::now().timestamp(),
                },
                expected_sha256: String::new(),
                paused: false,
                media_id: None,
                received_bytes_exact: size_bytes,
                part_file: None,
                last_ack_bytes: size_bytes,
                last_ack_at: std::time::Instant::now(),
            },
        );
        self.notify_file_received(&filename, &path, size_bytes);
    }

    fn notify_file_received(&self, filename: &str, full_path: &str, size_bytes: u64) {
        let size_label = format_size(size_bytes);
        let folder_label = Path::new(full_path)
            .parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "BridgerDroid".to_string());
        let open_target = full_path.to_string();
        let cb: crate::platform::ToastActionCallback = Arc::new(move |_key, action_key, _reply| {
            if action_key == "show_folder" {
                let _ = reveal_in_file_manager(&open_target);
            } else {
                let _ = open_with_default_app(&open_target);
            }
        });
        self.platform.show_rich_toast(
            RichToastPayload {
                notif_key: format!("file_{}", chrono::Utc::now().timestamp_millis()),
                tag: format!("bd_file_{}", chrono::Utc::now().timestamp_millis() % 10000),
                group: "bd_files".to_string(),
                attribution: "BridgerDroid File Transfer".to_string(),
                title: format!("File Received · {filename}"),
                body: format!("{size_label} saved in Downloads\\{folder_label}"),
                actions: vec![
                    RichToastAction {
                        action_key: "open_file".to_string(),
                        title: "Open File".to_string(),
                        supports_inline_reply: false,
                    },
                    RichToastAction {
                        action_key: "show_folder".to_string(),
                        title: "Show in Folder".to_string(),
                        supports_inline_reply: false,
                    },
                ],
                ..Default::default()
            },
            Some(cb),
        );
    }

    fn handle_offer(&self, offer: v1::TransferOffer) {
        let safe_name = sanitize_filename(&offer.filename);
        let dest_dir = if offer.is_drag_stage {
            let dir = self.gallery.stage_dir().clone();
            let _ = fs::create_dir_all(&dir);
            prune_stage_dir(&dir);
            dir
        } else {
            let dir = self.download_dir();
            let _ = fs::create_dir_all(&dir);
            dir
        };
        let final_path = if offer.is_drag_stage {
            let safe_media_id: String = offer
                .media_id
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            let staged_name = if safe_media_id.is_empty() {
                safe_name.clone()
            } else {
                format!("{safe_media_id}_{safe_name}")
            };
            dest_dir.join(staged_name)
        } else {
            unique_dest_path(&dest_dir, &safe_name)
        };
        let final_name = final_path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or(safe_name);
        let part_path = PathBuf::from(format!("{}.bdpart", final_path.to_string_lossy()));
        // Always start clean on a fresh offer (unless drag-stage resume matches) to avoid stitching stale bytes
        let _ = fs::remove_file(&part_path);
        let resume_offset = 0u64;

        if !offer.media_id.is_empty() && offer.is_drag_stage {
            self.gallery
                .bind_drag_transfer(offer.transfer_id.clone(), offer.media_id.clone());
        }

        let auto_accept = if offer.is_drag_stage {
            true
        } else {
            self.inner.lock().expect("transfer lock").auto_accept_trusted
        };
        self.inner.lock().expect("transfer lock").transfers.insert(
            offer.transfer_id.clone(),
            ActiveTransfer {
                dto: TransferItemDto {
                    transfer_id: offer.transfer_id.clone(),
                    filename: final_name.clone(),
                    direction: "receive".to_string(),
                    total_bytes: offer.total_bytes,
                    transferred_bytes: resume_offset,
                    state: if auto_accept { "active".to_string() } else { "awaiting_approval".to_string() },
                    local_path: final_path.to_string_lossy().to_string(),
                    error: None,
                    speed_kbps: 0,
                    is_drag_stage: offer.is_drag_stage,
                    started_unix: chrono::Utc::now().timestamp(),
                },
                expected_sha256: offer.sha256_hex,
                paused: false,
                media_id: if offer.media_id.is_empty() {
                    None
                } else {
                    Some(offer.media_id)
                },
                received_bytes_exact: 0,
                part_file: None,
                last_ack_bytes: 0,
                last_ack_at: std::time::Instant::now(),
            },
        );

        if auto_accept {
            let _ = self
                .session
                .send_payload_blocking(v1::envelope::Payload::TransferAccept(v1::TransferAccept {
                    transfer_id: offer.transfer_id,
                    accepted: true,
                    resume_offset,
                    reason: String::new(),
                }));
            if !offer.is_drag_stage {
                self.diag.info(
                    "Transfer",
                    format!("Receiving {final_name} ({}) -> {}", format_size(offer.total_bytes), dest_dir.display()),
                );
            }
        } else {
            self.platform.show_native_toast(
                "Incoming File — Approval Required",
                &format!("{final_name} ({}). Open Files & ShareDrop to Accept or Decline.", format_size(offer.total_bytes)),
            );
            self.diag.info("Transfer", format!("Holding incoming file {final_name} awaiting approval"));
        }
    }

    fn handle_chunk(&self, chunk: v1::TransferChunk) {
        let chunk_len = chunk.data.len() as u64;
        let Some(next_pos) = chunk.offset.checked_add(chunk_len) else {
            self.diag.error("Transfer", "Rejected chunk with overflowing offset");
            return;
        };
        let should_ack = {
            let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            let Some(t) = g.transfers.get_mut(&chunk.transfer_id) else {
                return;
            };
            if t.paused {
                return;
            }
            if t.dto.total_bytes > 0 && next_pos > t.dto.total_bytes {
                self.diag.error("Transfer", "Rejected chunk exceeding declared total_bytes");
                return;
            }
            if t.part_file.is_none() {
                let part_path = PathBuf::from(format!("{}.bdpart", t.dto.local_path));
                match OpenOptions::new().create(true).truncate(false).write(true).open(&part_path) {
                    Ok(f) => t.part_file = Some(f),
                    Err(e) => {
                        self.diag.error("Transfer", format!("Chunk file open failed: {e}"));
                        return;
                    }
                }
            }
            if let Some(f) = t.part_file.as_mut() {
                if let Err(e) = f.seek(SeekFrom::Start(chunk.offset)).and_then(|_| f.write_all(&chunk.data)) {
                    self.diag.error("Transfer", format!("Chunk write failed: {e}"));
                    return;
                }
            }
            t.received_bytes_exact += chunk_len;
            t.dto.transferred_bytes = t.dto.transferred_bytes.max(next_pos);
            t.dto.state = "active".to_string();
            let elapsed = t.last_ack_at.elapsed() >= std::time::Duration::from_millis(150);
            let delta = next_pos.saturating_sub(t.last_ack_bytes) >= 256 * 1024;
            let finished = t.dto.total_bytes > 0 && next_pos >= t.dto.total_bytes;
            if elapsed || delta || finished {
                t.last_ack_bytes = next_pos;
                t.last_ack_at = std::time::Instant::now();
                true
            } else {
                false
            }
        };
        if should_ack {
            let _ = self
                .session
                .send_payload_blocking(v1::envelope::Payload::TransferAck(v1::TransferAck {
                    transfer_id: chunk.transfer_id,
                    received_bytes: next_pos,
                }));
        }
    }

    fn handle_complete(&self, done: v1::TransferComplete) {
        let (final_path, filename, expected_sha, total_expected, media_id, is_drag_stage) = {
            let mut g = self.inner.lock().expect("transfer lock");
            let Some(t) = g.transfers.get_mut(&done.transfer_id) else {
                return;
            };
            // Flush and close the persistent file handle before rename/delete on Windows
            if let Some(mut f) = t.part_file.take() {
                let _ = f.flush();
            }
            if !done.ok {
                let part_path = PathBuf::from(format!("{}.bdpart", t.dto.local_path));
                let _ = fs::remove_file(&part_path);
                t.dto.state = "failed".to_string();
                t.dto.error = Some(if done.error.is_empty() {
                    "Sender interrupted transfer".to_string()
                } else {
                    done.error.clone()
                });
                if !t.dto.is_drag_stage {
                    self.platform.show_native_toast(
                        &format!("File Transfer Failed · {}", t.dto.filename),
                        t.dto.error.as_deref().unwrap_or("Transfer failed"),
                    );
                }
                return;
            }
            (
                PathBuf::from(&t.dto.local_path),
                t.dto.filename.clone(),
                t.expected_sha256.clone(),
                t.dto.total_bytes,
                t.media_id.clone(),
                t.dto.is_drag_stage,
            )
        };

        let part_path = PathBuf::from(format!("{}.bdpart", final_path.to_string_lossy()));
        let actual_size = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
        let size_ok = total_expected == 0 || actual_size == total_expected;
        let actual_sha = if part_path.exists() {
            file_sha256_hex(&part_path).unwrap_or_default()
        } else {
            String::new()
        };
        let target_sha = if !done.sha256_hex.is_empty() {
            done.sha256_hex.as_str()
        } else {
            expected_sha.as_str()
        };
        let sha_ok = target_sha.is_empty() || actual_sha.eq_ignore_ascii_case(target_sha);
        let verified = (actual_size > 0 || total_expected == 0) && size_ok && sha_ok;

        if verified {
            if part_path.exists() {
                if let Err(e) = fs::rename(&part_path, &final_path) {
                    self.diag.error("Transfer", format!("Finalize rename failed: {e}"));
                    let _ = fs::remove_file(&part_path);
                    let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                    if let Some(t) = g.transfers.get_mut(&done.transfer_id) {
                        t.dto.state = "failed".to_string();
                        t.dto.error = Some(format!("Could not save file: {e}"));
                    }
                    return;
                }
            } else if total_expected == 0 {
                let _ = fs::File::create(&final_path);
            }
        } else {
            // Never leave a corrupted half-written file behind!
            let _ = fs::remove_file(&part_path);
            let reason = if !size_ok {
                format!("Incomplete file ({actual_size} of {total_expected} bytes received) — removed corrupted partial file")
            } else if !sha_ok {
                "SHA-256 verification failed — removed corrupted file".to_string()
            } else {
                "Received empty file — please retry".to_string()
            };
            {
                let mut g = self.inner.lock().expect("transfer lock");
                if let Some(t) = g.transfers.get_mut(&done.transfer_id) {
                    t.dto.state = "failed".to_string();
                    t.dto.error = Some(reason.clone());
                }
            }
            self.diag.error("Transfer", format!("{filename}: {reason}"));
            if !is_drag_stage {
                self.platform.show_native_toast(
                    &format!("File Transfer Incomplete · {filename}"),
                    &reason,
                );
            }
            return;
        }

        {
            let mut g = self.inner.lock().expect("transfer lock");
            if let Some(t) = g.transfers.get_mut(&done.transfer_id) {
                t.dto.state = "completed".to_string();
                t.dto.total_bytes = actual_size;
                t.dto.transferred_bytes = actual_size;
            }
        }

        let local_str = final_path.to_string_lossy().to_string();
        if is_drag_stage {
            let mid = media_id.or_else(|| self.gallery.take_drag_media_id(&done.transfer_id));
            if let Some(id) = mid {
                self.gallery.register_staged_file(id, local_str.clone());
            }
        } else {
            self.notify_file_received(&filename, &local_str, actual_size);
            if self.inner.lock().expect("transfer lock").open_folder_on_receive {
                let _ = reveal_in_file_manager(&local_str);
            }
        }
        self.diag.info(
            "Transfer",
            format!("Verified & saved {filename} ({}) -> {local_str}", format_size(actual_size)),
        );
    }

    fn handle_accept(&self, acc: v1::TransferAccept) {
        if !acc.accepted {
            let mut g = self.inner.lock().expect("transfer lock");
            if let Some(t) = g.transfers.get_mut(&acc.transfer_id) {
                t.dto.state = "failed".to_string();
                t.dto.error = Some(acc.reason);
            }
            return;
        }
        let (path, sha, total) = {
            let mut g = self.inner.lock().expect("transfer lock");
            let Some(t) = g.transfers.get_mut(&acc.transfer_id) else {
                return;
            };
            t.dto.state = "active".to_string();
            t.dto.transferred_bytes = acc.resume_offset;
            (
                PathBuf::from(&t.dto.local_path),
                t.expected_sha256.clone(),
                t.dto.total_bytes,
            )
        };

        let session = Arc::clone(&self.session);
        let inner = Arc::clone(&self.inner);
        let tid = acc.transfer_id.clone();
        std::thread::spawn(move || {
            let Ok(mut file) = fs::File::open(&path) else {
                let _ = session.send_bulk_blocking(v1::envelope::Payload::TransferComplete(
                    v1::TransferComplete {
                        transfer_id: tid.clone(),
                        ok: false,
                        sha256_hex: String::new(),
                        error: "Could not open source file on PC".to_string(),
                    },
                ));
                if let Some(t) = inner.lock().unwrap_or_else(|e| e.into_inner()).transfers.get_mut(&tid) {
                    t.dto.state = "failed".to_string();
                    t.dto.error = Some("Could not open source file on PC".to_string());
                }
                return;
            };
            let _ = file.seek(SeekFrom::Start(acc.resume_offset));
            let mut offset = acc.resume_offset;
            let mut buf = vec![0u8; CHUNK_SIZE];
            let started = std::time::Instant::now();
            while offset < total {
                let paused = inner
                    .lock()
                    .expect("transfer lock")
                    .transfers
                    .get(&tid)
                    .map(|t| t.paused)
                    .unwrap_or(true);
                if paused {
                    std::thread::sleep(std::time::Duration::from_millis(200));
                    continue;
                }
                let n = match file.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => n,
                    Err(_) => break,
                };
                // Backpressure-aware blocking send on CHANNEL_BULK guarantees zero dropped chunks on large files
                if session
                    .send_bulk_blocking(v1::envelope::Payload::TransferChunk(v1::TransferChunk {
                        transfer_id: tid.clone(),
                        offset,
                        data: buf[..n].to_vec(),
                    }))
                    .is_err()
                {
                    break;
                }
                offset += n as u64;
                let elapsed = started.elapsed().as_secs_f64().max(0.05);
                let speed_kbps = (((offset - acc.resume_offset) as f64 / 1024.0) / elapsed) as u64;
                if let Some(t) = inner.lock().expect("transfer lock").transfers.get_mut(&tid) {
                    t.dto.transferred_bytes = offset;
                    t.dto.speed_kbps = speed_kbps;
                }
            }
            let ok = offset >= total;
            // Sent strictly on CHANNEL_BULK after the very last chunk so FIFO ordering is guaranteed!
            let _ = session.send_bulk_blocking(v1::envelope::Payload::TransferComplete(
                v1::TransferComplete {
                    transfer_id: tid.clone(),
                    ok,
                    sha256_hex: sha,
                    error: if ok { String::new() } else { "Stream interrupted".to_string() },
                },
            ));
            if let Some(t) = inner.lock().expect("transfer lock").transfers.get_mut(&tid) {
                t.dto.state = if ok { "completed".to_string() } else { "failed".to_string() };
            }
        });
    }

    fn handle_ack(&self, ack: v1::TransferAck) {
        let mut g = self.inner.lock().expect("transfer lock");
        if let Some(t) = g.transfers.get_mut(&ack.transfer_id) {
            t.dto.transferred_bytes = t.dto.transferred_bytes.max(ack.received_bytes);
        }
    }

    fn handle_browse_res(&self, res: v1::FileBrowseResponse) {
        let mut g = self.inner.lock().expect("transfer lock");
        g.last_browse = StorageBrowseDto {
            path: res.path,
            error: res.error,
            entries: res
                .entries
                .into_iter()
                .map(|e| StorageEntryDto {
                    name: e.name,
                    path: e.path,
                    is_dir: e.is_dir,
                    size_bytes: e.size_bytes,
                    modified_sec: e.modified_sec,
                })
                .collect(),
        };
    }
}

pub fn unique_dest_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = candidate
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let ext = candidate
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();
    for i in 1..1000 {
        let alt = dir.join(format!("{stem} ({i}){ext}"));
        if !alt.exists() {
            return alt;
        }
    }
    dir.join(format!("{stem}_{}{ext}", Uuid::new_v4().simple()))
}

pub fn reveal_in_file_manager(path: &str) -> Result<(), String> {
    let p = PathBuf::from(path);
    if !p.exists() {
        return Err("File no longer exists on disk".to_string());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", p.display()))
            .creation_flags(0x0800_0000)
            .spawn()
            .map_err(|e| format!("explorer /select failed: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &p.to_string_lossy()])
            .spawn()
            .map_err(|e| format!("open -R failed: {e}"))?;
        Ok(())
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let dir = p.parent().unwrap_or(&p);
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("xdg-open failed: {e}"))?;
        Ok(())
    }
}

pub fn open_with_default_app(path: &str) -> Result<(), String> {
    crate::platform::open_file_safe(path)
}

fn prune_stage_dir(dir: &Path) {
    const MAX_AGE: std::time::Duration = std::time::Duration::from_secs(24 * 60 * 60);
    const MAX_BYTES: u64 = 400 * 1024 * 1024;
    let now = std::time::SystemTime::now();
    let mut kept: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
    let mut total: u64 = 0;

    if let Ok(entries) = fs::read_dir(dir) {
        for e in entries.flatten() {
            let path = e.path();
            let Ok(meta) = e.metadata() else { continue };
            if !meta.is_file() {
                continue;
            }
            let mtime = meta.modified().unwrap_or(now);
            let age = now.duration_since(mtime).unwrap_or_default();
            if age > MAX_AGE {
                let _ = fs::remove_file(&path);
                continue;
            }
            let len = meta.len();
            total = total.saturating_add(len);
            kept.push((path, len, mtime));
        }
    }
    if total > MAX_BYTES {
        kept.sort_by_key(|item| item.2);
        for (path, len, _) in kept {
            if total <= MAX_BYTES {
                break;
            }
            if fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(len);
            }
        }
    }
}

fn format_size(bytes: u64) -> String {
    if bytes >= 1024 * 1024 * 1024 {
        format!("{:.2} GB", bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    } else if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else {
        format!("{} KB", (bytes / 1024).max(1))
    }
}

pub fn sanitize_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file.bin".to_string());
    let mut clean: String = base
        .chars()
        .filter(|c| !c.is_control())
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '&' | '^' | '%' | ';' | '!' | '`' => '_',
            _ => c,
        })
        .collect();
    clean = clean.trim_end_matches(['.', ' ']).to_string();
    if clean.is_empty() {
        return "file.bin".to_string();
    }
    // Prefix Windows reserved device names (CON, PRN, AUX, NUL, COM1..9, LPT1..9)
    let stem = clean.split('.').next().unwrap_or("").to_ascii_uppercase();
    let is_reserved = matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    );
    if is_reserved {
        format!("_{clean}")
    } else {
        clean
    }
}

pub fn file_sha256_hex(path: &Path) -> Result<String, String> {
    let mut f = fs::File::open(path).map_err(|e| format!("open file: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(|e| format!("read file: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn guess_mime(filename: &str) -> &'static str {
    let ext = Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "mp4" => "video/mp4",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        "zip" => "application/zip",
        _ => "application/octet-stream",
    }
}
