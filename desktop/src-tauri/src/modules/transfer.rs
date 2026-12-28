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
use crate::proto::v1;

// 32 KB chunks allow QoS Lane 0 control frames to preempt bulk transfers in <8 ms over USB/LAN
const CHUNK_SIZE: usize = 32 * 1024;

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
}

struct TransferInner {
    download_dir: PathBuf,
    transfers: HashMap<String, ActiveTransfer>,
    last_browse: StorageBrowseDto,
}

pub struct TransferModule {
    session: Arc<SessionManager>,
    gallery: Arc<GalleryModule>,
    diag: Arc<DiagnosticsStore>,
    inner: Arc<Mutex<TransferInner>>,
}

impl TransferModule {
    pub fn new(
        session: Arc<SessionManager>,
        gallery: Arc<GalleryModule>,
        diag: Arc<DiagnosticsStore>,
    ) -> Arc<Self> {
        let dl = dirs::download_dir()
            .unwrap_or_else(std::env::temp_dir)
            .join("BridgerDroid");
        let _ = fs::create_dir_all(&dl);
        Arc::new(Self {
            session,
            gallery,
            diag,
            inner: Arc::new(Mutex::new(TransferInner {
                download_dir: dl,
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
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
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
                    filename,
                    direction: "receive".to_string(),
                    total_bytes: size_bytes,
                    transferred_bytes: size_bytes,
                    state: "completed".to_string(),
                    local_path: path,
                    error: None,
                    speed_kbps: 0,
                    is_drag_stage: false,
                    started_unix: chrono::Utc::now().timestamp(),
                },
                expected_sha256: String::new(),
                paused: false,
                media_id: None,
            },
        );
    }

    fn handle_offer(&self, offer: v1::TransferOffer) {
        let safe_name = sanitize_filename(&offer.filename);
        let dest_dir = if offer.is_drag_stage {
            self.gallery.stage_dir().clone()
        } else {
            self.download_dir()
        };
        let _ = fs::create_dir_all(&dest_dir);
        let part_path = dest_dir.join(format!("{safe_name}.bdpart"));
        let final_path = dest_dir.join(&safe_name);
        let resume_offset = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
        let resume_offset = if resume_offset > offer.total_bytes { 0 } else { resume_offset };

        if !offer.media_id.is_empty() && offer.is_drag_stage {
            self.gallery
                .bind_drag_transfer(offer.transfer_id.clone(), offer.media_id.clone());
        }

        self.inner.lock().expect("transfer lock").transfers.insert(
            offer.transfer_id.clone(),
            ActiveTransfer {
                dto: TransferItemDto {
                    transfer_id: offer.transfer_id.clone(),
                    filename: safe_name,
                    direction: "receive".to_string(),
                    total_bytes: offer.total_bytes,
                    transferred_bytes: resume_offset,
                    state: "active".to_string(),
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
            },
        );

        let _ = self
            .session
            .send_payload_blocking(v1::envelope::Payload::TransferAccept(v1::TransferAccept {
                transfer_id: offer.transfer_id,
                accepted: true,
                resume_offset,
                reason: String::new(),
            }));
    }

    fn handle_chunk(&self, chunk: v1::TransferChunk) {
        let (final_path, paused) = {
            let g = self.inner.lock().expect("transfer lock");
            match g.transfers.get(&chunk.transfer_id) {
                Some(t) => (PathBuf::from(&t.dto.local_path), t.paused),
                None => return,
            }
        };
        if paused {
            return;
        }
        let part_path = PathBuf::from(format!("{}.bdpart", final_path.to_string_lossy()));
        let write_res = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(&part_path)
            .and_then(|mut f| {
                f.seek(SeekFrom::Start(chunk.offset))?;
                f.write_all(&chunk.data)?;
                Ok(())
            });
        if let Err(e) = write_res {
            self.diag.error("Transfer", format!("Chunk write failed: {e}"));
            return;
        }
        let next_pos = chunk.offset + chunk.data.len() as u64;
        {
            let mut g = self.inner.lock().expect("transfer lock");
            if let Some(t) = g.transfers.get_mut(&chunk.transfer_id) {
                t.dto.transferred_bytes = t.dto.transferred_bytes.max(next_pos);
                t.dto.state = "active".to_string();
            }
        }
        let _ = self
            .session
            .send_payload_blocking(v1::envelope::Payload::TransferAck(v1::TransferAck {
                transfer_id: chunk.transfer_id,
                received_bytes: next_pos,
            }));
    }

    fn handle_complete(&self, done: v1::TransferComplete) {
        let (final_path, expected_sha, media_id, is_drag_stage) = {
            let mut g = self.inner.lock().expect("transfer lock");
            let Some(t) = g.transfers.get_mut(&done.transfer_id) else {
                return;
            };
            if !done.ok {
                t.dto.state = "failed".to_string();
                t.dto.error = Some(done.error);
                return;
            }
            (
                PathBuf::from(&t.dto.local_path),
                t.expected_sha256.clone(),
                t.media_id.clone(),
                t.dto.is_drag_stage,
            )
        };

        let part_path = PathBuf::from(format!("{}.bdpart", final_path.to_string_lossy()));
        if part_path.exists() {
            let _ = fs::rename(&part_path, &final_path);
        }
        let actual_sha = file_sha256_hex(&final_path).unwrap_or_default();
        let sha_ok = expected_sha.is_empty()
            || actual_sha.eq_ignore_ascii_case(&expected_sha)
            || (!done.sha256_hex.is_empty() && actual_sha.eq_ignore_ascii_case(&done.sha256_hex));

        {
            let mut g = self.inner.lock().expect("transfer lock");
            if let Some(t) = g.transfers.get_mut(&done.transfer_id) {
                t.dto.state = if sha_ok { "completed".to_string() } else { "failed".to_string() };
                t.dto.transferred_bytes = t.dto.total_bytes;
                if !sha_ok {
                    t.dto.error = Some("SHA-256 checksum mismatch".to_string());
                }
            }
        }

        if sha_ok {
            let local_str = final_path.to_string_lossy().to_string();
            if is_drag_stage {
                let mid = media_id
                    .or_else(|| self.gallery.take_drag_media_id(&done.transfer_id));
                if let Some(id) = mid {
                    self.gallery.register_staged_file(id, local_str.clone());
                }
            }
            self.diag
                .info("Transfer", format!("Completed file transfer: {local_str}"));
        }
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
                if session
                    .send_payload_blocking(v1::envelope::Payload::TransferChunk(v1::TransferChunk {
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
                std::thread::sleep(std::time::Duration::from_millis(4));
            }
            let ok = offset >= total;
            let _ = session.send_payload_blocking(v1::envelope::Payload::TransferComplete(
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

pub fn sanitize_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file.bin".to_string());
    let clean: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect();
    if clean.is_empty() { "file.bin".to_string() } else { clean }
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
