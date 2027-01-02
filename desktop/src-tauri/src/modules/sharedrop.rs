use std::fs;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Multipart, Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::{Html, IntoResponse, Json};
use axum::routing::{get, post};
use axum::Router;
use qrcode::render::svg;
use qrcode::QrCode;
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;
use uuid::Uuid;

use crate::core::diagnostics::DiagnosticsStore;
use crate::modules::clipboard::ClipboardModule;
use crate::modules::transfer::{sanitize_filename, TransferModule};

#[derive(Debug, Clone, Serialize)]
pub struct SharedFileEntry {
    pub id: String,
    pub filename: String,
    pub size_bytes: u64,
    #[serde(skip_serializing)]
    pub local_path: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShareDropStatus {
    pub running: bool,
    pub url: Option<String>,
    pub token: Option<String>,
    pub port: u16,
    pub qr_svg: Option<String>,
    pub require_approval: bool,
    pub received_count: usize,
    pub shared_texts: Vec<SharedSnippet>,
    pub shared_files: Vec<SharedFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SharedSnippet {
    pub id: String,
    pub text: String,
    pub from: String,
    pub timestamp: String,
}

struct ShareDropInner {
    running: bool,
    port: u16,
    token: String,
    url: String,
    qr_svg: String,
    require_approval: bool,
    received_count: usize,
    snippets: Vec<SharedSnippet>,
    shared_files: Vec<SharedFileEntry>,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

#[derive(Clone)]
struct WebState {
    module: Arc<ShareDropModule>,
}

pub struct ShareDropModule {
    transfer: Arc<TransferModule>,
    clipboard: Arc<ClipboardModule>,
    diag: Arc<DiagnosticsStore>,
    inner: Arc<Mutex<ShareDropInner>>,
}

impl ShareDropModule {
    pub fn new(
        transfer: Arc<TransferModule>,
        clipboard: Arc<ClipboardModule>,
        diag: Arc<DiagnosticsStore>,
    ) -> Arc<Self> {
        Arc::new(Self {
            transfer,
            clipboard,
            diag,
            inner: Arc::new(Mutex::new(ShareDropInner {
                running: false,
                port: 53318,
                token: String::new(),
                url: String::new(),
                qr_svg: String::new(),
                require_approval: false,
                received_count: 0,
                snippets: Vec::new(),
                shared_files: Vec::new(),
                shutdown_tx: None,
            })),
        })
    }

    pub fn status(&self) -> ShareDropStatus {
        let g = self.inner.lock().expect("sharedrop lock");
        ShareDropStatus {
            running: g.running,
            url: if g.running { Some(g.url.clone()) } else { None },
            token: if g.running { Some(g.token.clone()) } else { None },
            port: g.port,
            qr_svg: if g.running { Some(g.qr_svg.clone()) } else { None },
            require_approval: g.require_approval,
            received_count: g.received_count,
            shared_texts: g.snippets.clone(),
            shared_files: g.shared_files.clone(),
        }
    }

    pub fn add_pc_snippet(&self, text: String) {
        if text.trim().is_empty() {
            return;
        }
        let mut g = self.inner.lock().expect("sharedrop lock");
        g.snippets.insert(
            0,
            SharedSnippet {
                id: Uuid::new_v4().to_string(),
                text,
                from: "PC".to_string(),
                timestamp: chrono::Local::now().format("%H:%M:%S").to_string(),
            },
        );
        g.snippets.truncate(40);
    }

    pub fn share_pc_file(&self, local_path: String) -> Result<SharedFileEntry, String> {
        let path = PathBuf::from(local_path.trim().trim_matches('"'));
        let meta = fs::metadata(&path).map_err(|e| format!("Cannot read file: {e}"))?;
        if !meta.is_file() {
            return Err("Path must point to a file".to_string());
        }
        let filename = path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "file.bin".to_string());
        let entry = SharedFileEntry {
            id: Uuid::new_v4().simple().to_string()[..12].to_string(),
            filename,
            size_bytes: meta.len(),
            local_path: path,
        };
        let mut g = self.inner.lock().expect("sharedrop lock");
        g.shared_files.insert(0, entry.clone());
        g.shared_files.truncate(50);
        self.diag.info("ShareDrop", format!("Shared PC file '{}' for browser download", entry.filename));
        Ok(entry)
    }

    pub fn remove_shared_file(&self, id: &str) {
        let mut g = self.inner.lock().expect("sharedrop lock");
        g.shared_files.retain(|f| f.id != id);
    }

    pub fn set_require_approval(&self, required: bool) {
        self.inner.lock().expect("sharedrop lock").require_approval = required;
    }

    pub fn stop(&self) {
        let tx = {
            let mut g = self.inner.lock().expect("sharedrop lock");
            g.running = false;
            g.shutdown_tx.take()
        };
        if let Some(s) = tx {
            let _ = s.send(());
        }
        self.diag.info("ShareDrop", "Web ShareDrop portal stopped");
    }

    pub fn start(self: &Arc<Self>, port: u16) -> Result<ShareDropStatus, String> {
        self.stop();

        // 128-bit random access token
        let token = Uuid::new_v4().simple().to_string();
        let ip = local_ip_address::local_ip()
            .map(|i| i.to_string())
            .unwrap_or_else(|_| "127.0.0.1".to_string());
        let url = format!("http://{ip}:{port}/?t={token}");
        let code = QrCode::new(url.as_bytes()).map_err(|e| format!("qr: {e}"))?;
        let qr_svg = code
            .render::<svg::Color>()
            .min_dimensions(200, 200)
            .dark_color(svg::Color("#121420"))
            .light_color(svg::Color("#FFFFFF"))
            .build();

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        {
            let mut g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            g.running = true;
            g.port = port;
            g.token = token;
            g.url = url.clone();
            g.qr_svg = qr_svg;
            g.shutdown_tx = Some(shutdown_tx);
        }

        let app_state = WebState {
            module: Arc::clone(self),
        };
        let router = Router::new()
            .route("/", get(index_handler))
            .route("/api/snippets", get(get_snippets_handler).post(post_snippet_handler))
            .route("/api/files", get(list_files_handler))
            .route("/api/download/:id", get(download_file_handler))
            .route("/api/upload", post(upload_handler))
            .layer(DefaultBodyLimit::disable())
            .with_state(app_state);

        let diag = Arc::clone(&self.diag);
        let addr: SocketAddr = format!("0.0.0.0:{port}")
            .parse()
            .map_err(|e| format!("invalid port {port}: {e}"))?;
        let inner_ref = Arc::clone(&self.inner);
        tauri::async_runtime::spawn(async move {
            match tokio::net::TcpListener::bind(addr).await {
                Ok(listener) => {
                    diag.info("ShareDrop", format!("Zero-install ShareDrop portal active on {ip}:{port} (token redacted)"));
                    let _ = axum::serve(listener, router)
                        .with_graceful_shutdown(async {
                            let _ = shutdown_rx.await;
                        })
                        .await;
                }
                Err(e) => {
                    diag.error("ShareDrop", format!("Bind {addr} failed: {e}"));
                    inner_ref.lock().unwrap_or_else(|e| e.into_inner()).running = false;
                }
            }
        });

        Ok(self.status())
    }

    fn verify_token(&self, token: Option<&str>) -> bool {
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.running && token.map(|t| !g.token.is_empty() && ct_eq_str(t, &g.token)).unwrap_or(false)
    }
}

const MAX_SHAREDROP_UPLOAD_BYTES: u64 = 512 * 1024 * 1024; // 512 MiB safety cap per file

fn ct_eq_str(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let max_len = ab.len().max(bb.len());
    let mut diff = ab.len() ^ bb.len();
    for i in 0..max_len {
        diff |= (ab.get(i).copied().unwrap_or(0) ^ bb.get(i).copied().unwrap_or(0)) as usize;
    }
    diff == 0
}

#[derive(Deserialize)]
struct TokenQuery {
    t: Option<String>,
}

#[derive(Deserialize)]
struct SnippetPost {
    text: String,
    token: String,
}

async fn index_handler() -> Html<&'static str> {
    Html(SHAREDROP_HTML)
}

async fn get_snippets_handler(
    State(st): State<WebState>,
    Query(q): Query<TokenQuery>,
) -> impl IntoResponse {
    if !st.module.verify_token(q.t.as_deref()) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({"error":"invalid token"})),
        )
            .into_response();
    }
    let list = st.module.inner.lock().expect("sharedrop lock").snippets.clone();
    (StatusCode::OK, Json(list)).into_response()
}

async fn list_files_handler(
    State(st): State<WebState>,
    Query(q): Query<TokenQuery>,
) -> impl IntoResponse {
    if !st.module.verify_token(q.t.as_deref()) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({"error":"invalid token"})),
        )
            .into_response();
    }
    let files = st
        .module
        .inner
        .lock()
        .expect("sharedrop lock")
        .shared_files
        .clone();
    (StatusCode::OK, Json(files)).into_response()
}

async fn download_file_handler(
    State(st): State<WebState>,
    Path(id): Path<String>,
    Query(q): Query<TokenQuery>,
) -> impl IntoResponse {
    if !st.module.verify_token(q.t.as_deref()) {
        return (StatusCode::UNAUTHORIZED, "Invalid token").into_response();
    }
    let entry = st
        .module
        .inner
        .lock()
        .expect("sharedrop lock")
        .shared_files
        .iter()
        .find(|f| f.id == id)
        .cloned();
    let Some(entry) = entry else {
        return (StatusCode::NOT_FOUND, "File no longer shared").into_response();
    };
    match tokio::fs::File::open(&entry.local_path).await {
        Ok(file) => {
            let safe = sanitize_filename(&entry.filename);
            let stream = tokio_util::io::ReaderStream::with_capacity(file, 64 * 1024);
            (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, "application/octet-stream".to_string()),
                    (
                        header::CONTENT_DISPOSITION,
                        format!("attachment; filename=\"{safe}\""),
                    ),
                ],
                Body::from_stream(stream),
            )
                .into_response()
        }
        Err(_) => (StatusCode::NOT_FOUND, "File unavailable on PC").into_response(),
    }
}

async fn post_snippet_handler(
    State(st): State<WebState>,
    Json(body): Json<SnippetPost>,
) -> impl IntoResponse {
    if !st.module.verify_token(Some(&body.token)) {
        return (StatusCode::UNAUTHORIZED, "Invalid token").into_response();
    }
    let txt = body.text.trim().to_string();
    if txt.is_empty() {
        return (StatusCode::BAD_REQUEST, "Empty text").into_response();
    }
    {
        let mut g = st.module.inner.lock().expect("sharedrop lock");
        g.snippets.insert(
            0,
            SharedSnippet {
                id: Uuid::new_v4().to_string(),
                text: txt.clone(),
                from: "Guest Browser".to_string(),
                timestamp: chrono::Local::now().format("%H:%M:%S").to_string(),
            },
        );
        g.snippets.truncate(40);
    }
    let _ = st.module.clipboard.push_text_to_phone(txt, false);
    st.module.diag.info("ShareDrop", "Received text snippet via Web ShareDrop");
    (StatusCode::OK, "ok").into_response()
}

async fn upload_handler(
    State(st): State<WebState>,
    headers: axum::http::HeaderMap,
    Query(q): Query<TokenQuery>,
    mut multipart: Multipart,
) -> impl IntoResponse {
    if !st.module.verify_token(q.t.as_deref()) {
        return (StatusCode::UNAUTHORIZED, "Invalid access token").into_response();
    }
    if let Some(sfs) = headers.get("sec-fetch-site").and_then(|v| v.to_str().ok()) {
        if sfs.eq_ignore_ascii_case("cross-site") {
            return (StatusCode::FORBIDDEN, "Cross-site upload blocked").into_response();
        }
    }
    let require_approval = st.module.inner.lock().unwrap_or_else(|e| e.into_inner()).require_approval;
    let dl_dir = if require_approval {
        st.module.transfer.download_dir().join("ShareDrop").join("Pending")
    } else {
        st.module.transfer.download_dir().join("ShareDrop")
    };
    let _ = tokio::fs::create_dir_all(&dl_dir).await;
    let mut saved = Vec::new();
    let mut too_large = false;
    while let Ok(Some(mut field)) = multipart.next_field().await {
        let name = sanitize_filename(field.file_name().unwrap_or("upload.bin"));
        let dest = crate::modules::transfer::unique_dest_path(&dl_dir, &name);
        let Ok(mut file) = tokio::fs::File::create(&dest).await else {
            continue;
        };
        let mut total = 0u64;
        let mut ok = true;
        while let Ok(Some(chunk)) = field.chunk().await {
            use tokio::io::AsyncWriteExt;
            total = total.saturating_add(chunk.len() as u64);
            if total > MAX_SHAREDROP_UPLOAD_BYTES {
                ok = false;
                too_large = true;
                break;
            }
            if file.write_all(&chunk).await.is_err() {
                ok = false;
                break;
            }
        }
        drop(file);
        if ok && total > 0 {
            let final_name = dest
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or(name);
            if !require_approval {
                st.module.transfer.record_external_received(
                    final_name.clone(),
                    dest.to_string_lossy().to_string(),
                    total,
                );
            }
            st.module.inner.lock().unwrap_or_else(|e| e.into_inner()).received_count += 1;
            saved.push(final_name);
        } else {
            let _ = tokio::fs::remove_file(&dest).await;
        }
    }
    if too_large {
        return (StatusCode::PAYLOAD_TOO_LARGE, "File exceeds 512 MB limit").into_response();
    }
    st.module
        .diag
        .info("ShareDrop", format!("Saved {} file(s) from browser", saved.len()));
    (StatusCode::OK, Json(serde_json::json!({ "saved": saved }))).into_response()
}

const SHAREDROP_HTML: &str = r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>BridgerDroid ShareDrop</title>
<style>
  :root { color-scheme: dark; font-family: "Inter", "Segoe UI Variable", system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 20px; background: #09090B; color: #FAFAFA; -webkit-font-smoothing: antialiased; }
  .wrap { max-width: 580px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
  .card { background: #111114; border: 1px solid rgba(255,255,255,.08); border-radius: 16px; padding: 18px 20px; }
  .brand { display: flex; align-items: center; gap: 12px; }
  h1 { margin: 0; font-size: 18px; letter-spacing: -0.025em; font-weight: 700; }
  p { color: #A1A1AA; font-size: 13px; margin: 4px 0 0; }
  .dropzone { border: 1.5px dashed rgba(255,255,255,.16); border-radius: 12px; padding: 22px; text-align: center; margin: 12px 0; cursor: pointer; background: #18181B; color: #A1A1AA; font-size: 13.5px; transition: border-color .14s, background .14s, color .14s; }
  .dropzone:hover, .dropzone.over { border-color: #818CF8; background: rgba(129,140,248,.08); color: #FAFAFA; }
  button, .dl-btn { background: #FAFAFA; color: #09090B; border: 0; border-radius: 10px; padding: 9px 16px; font-weight: 600; font-size: 13px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; transition: opacity .14s; }
  button:hover, .dl-btn:hover { opacity: .9; }
  button.sec { background: #18181B; color: #FAFAFA; border: 1px solid rgba(255,255,255,.12); padding: 6px 12px; font-size: 12px; }
  textarea { width: 100%; box-sizing: border-box; background: #18181B; color: #FAFAFA; border: 1px solid rgba(255,255,255,.1); border-radius: 10px; padding: 10px 12px; font-size: 13.5px; margin: 8px 0; resize: vertical; font-family: inherit; outline: none; }
  textarea:focus { border-color: #818CF8; }
  .item { background: #18181B; border: 1px solid rgba(255,255,255,.07); border-radius: 12px; padding: 10px 12px; margin-top: 8px; display: flex; justify-content: space-between; align-items: center; gap: 10px; word-break: break-word; font-size: 13.5px; }
  .meta { color: #71717A; font-size: 11.5px; font-variant-numeric: tabular-nums; }
  .msg { font-size: 12.5px; color: #34D399; min-height: 18px; margin-top: 8px; }
  .bar { height: 5px; background: #27272A; border-radius: 999px; overflow: hidden; margin-top: 8px; display: none; }
  .bar > div { height: 100%; width: 0; background: #34D399; transition: width .12s; }
  @media (prefers-color-scheme: light) {
    :root { color-scheme: light; }
    body { background: #FAFAFA; color: #09090B; }
    .card { background: #FFFFFF; border-color: rgba(9,9,11,.09); }
    .dropzone, textarea, .item { background: #F4F4F5; border-color: rgba(9,9,11,.12); color: #09090B; }
    button, .dl-btn { background: #09090B; color: #FAFAFA; }
    button.sec { background: #FFFFFF; color: #09090B; border-color: rgba(9,9,11,.14); }
    .msg { color: #059669; }
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="brand">
      <svg width="36" height="36" viewBox="0 0 100 100" fill="none">
        <rect x="2" y="2" width="96" height="96" rx="24" fill="#121420"/>
        <path d="M 27 72 A 23 26 0 0 1 73 72" stroke="#727CF5" stroke-width="11.5" stroke-linecap="round"/>
        <path d="M 26 49 A 18.5 18.5 0 1 1 38 63.5" stroke="#121420" stroke-width="18" stroke-linecap="round"/>
        <path d="M 26 49 A 18.5 18.5 0 1 1 38 63.5" stroke="#FFFFFF" stroke-width="11.5" stroke-linecap="round"/>
      </svg>
      <div>
        <h1>BridgerDroid ShareDrop</h1>
        <p>Zero-install private LAN bridge for iPhone, iPad, Mac, Windows &amp; Linux.</p>
      </div>
    </div>
  </div>

  <div class="card">
    <strong>Send Photos or Files to PC</strong>
    <div id="dz" class="dropzone" onclick="document.getElementById('files').click()">
      Tap to select files, or drag &amp; drop here (supports large videos)
    </div>
    <input id="files" type="file" multiple style="display:none" />
    <button onclick="sendFiles()">Upload Selected</button>
    <div id="bar" class="bar"><div id="barFill"></div></div>
    <div id="status" class="msg"></div>
  </div>

  <div class="card">
    <strong>Available Downloads from PC</strong>
    <div id="pcFiles" class="meta" style="margin-top:6px;">Loading...</div>
  </div>

  <div class="card">
    <strong>Shared Text &amp; Links</strong>
    <textarea id="txt" rows="3" placeholder="Paste text, notes, or URLs..."></textarea>
    <button onclick="sendText()">Send Snippet</button>
    <div id="snips"></div>
  </div>
</div>
<script>
  const token = new URLSearchParams(location.search).get('t') || '';
  const dz = document.getElementById('dz');
  const inp = document.getElementById('files');
  let queued = [];

  inp.addEventListener('change', () => {
    queued = Array.from(inp.files || []);
    dz.textContent = queued.length ? queued.map(f => f.name).join(', ') : 'Tap to select files, or drag & drop here';
  });
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', e => {
    e.preventDefault(); dz.classList.remove('over');
    queued = Array.from(e.dataTransfer.files || []);
    dz.textContent = queued.length ? queued.map(f => f.name).join(', ') : 'Tap to select files, or drag & drop here';
  });

  function sendFiles() {
    if (!queued.length) return;
    const fd = new FormData();
    for (const f of queued) fd.append('file', f, f.name);
    const st = document.getElementById('status');
    const bar = document.getElementById('bar');
    const fill = document.getElementById('barFill');
    bar.style.display = 'block';
    fill.style.width = '0%';
    st.textContent = 'Uploading ' + queued.length + ' file(s)...';
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload?t=' + encodeURIComponent(token));
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) fill.style.width = Math.round((e.loaded / e.total) * 100) + '%';
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        st.textContent = 'Saved to PC Downloads/BridgerDroid/ShareDrop!';
        fill.style.width = '100%';
        queued = [];
        inp.value = '';
        dz.textContent = 'Tap to select files, or drag & drop here';
      } else {
        st.textContent = 'Upload failed (' + xhr.status + ')';
      }
    };
    xhr.onerror = () => { st.textContent = 'Network error during upload.'; };
    xhr.send(fd);
  }

  async function sendText() {
    const el = document.getElementById('txt');
    const text = el.value.trim();
    if (!text) return;
    const res = await fetch('/api/snippets', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ token, text })
    });
    if (res.ok) { el.value = ''; loadAll(); }
  }

  function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function fmtSize(b) {
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(b / 1024)) + ' KB';
  }
  async function copyTxt(t) {
    try { await navigator.clipboard.writeText(t); } catch {}
  }
  async function loadAll() {
    const [r1, r2] = await Promise.all([
      fetch('/api/snippets?t=' + encodeURIComponent(token)),
      fetch('/api/files?t=' + encodeURIComponent(token))
    ]);
    if (r1.ok) {
      const list = await r1.json();
      const box = document.getElementById('snips');
      box.innerHTML = list.map((s, i) =>
        `<div class="item"><div><div class="meta">${esc(s.from)} · ${esc(s.timestamp)}</div><div>${esc(s.text)}</div></div><button class="sec snip-copy-btn" data-idx="${i}">Copy</button></div>`
      ).join('');
      box.querySelectorAll('.snip-copy-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = list[Number(btn.dataset.idx)];
          if (item && typeof item.text === 'string') copyTxt(item.text);
        });
      });
    }
    if (r2.ok) {
      const files = await r2.json();
      document.getElementById('pcFiles').innerHTML = files.length
        ? files.map(f =>
          `<div class="item"><div><div>${esc(f.filename)}</div><div class="meta">${fmtSize(f.size_bytes)}</div></div><a class="dl-btn" href="/api/download/${encodeURIComponent(f.id)}?t=${encodeURIComponent(token)}">Download</a></div>`
        ).join('')
        : 'Nothing shared from PC yet. Add files in Desktop → ShareDrop & Files.';
    }
  }
  loadAll();
  setInterval(loadAll, 3000);
</script>
</body>
</html>
"##;
