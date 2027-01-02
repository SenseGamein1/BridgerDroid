use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Query, State};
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
use crate::platform::PlatformBackend;

const MAX_PC_SCREEN_VIEWERS: u32 = 4;

fn ct_eq_tok(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let max_len = ab.len().max(bb.len());
    let mut diff = ab.len() ^ bb.len();
    for i in 0..max_len {
        diff |= (ab.get(i).copied().unwrap_or(0) ^ bb.get(i).copied().unwrap_or(0)) as usize;
    }
    diff == 0
}

pub const DEFAULT_PC_SCREEN_PORT: u16 = 53326;

#[derive(Debug, Clone, Serialize)]
pub struct PcScreenStatus {
    pub running: bool,
    pub url: Option<String>,
    pub usb_url: Option<String>,
    pub port: u16,
    pub qr_svg: Option<String>,
    pub max_width: u32,
    pub fps: u32,
    pub quality: u8,
    pub allow_touch_input: bool,
    pub active_viewers: u32,
    pub frames_served: u64,
}

struct PcScreenInner {
    running: bool,
    port: u16,
    token: String,
    url: String,
    usb_url: String,
    qr_svg: String,
    allow_touch_input: bool,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

#[derive(Clone)]
struct WebState {
    module: Arc<PcScreenModule>,
}

pub struct PcScreenModule {
    platform: Arc<dyn PlatformBackend>,
    diag: Arc<DiagnosticsStore>,
    inner: Arc<Mutex<PcScreenInner>>,
    max_width: AtomicU32,
    fps: AtomicU32,
    quality: AtomicU8,
    active_viewers: Arc<AtomicU32>,
    frames_served: Arc<AtomicU64>,
    touch_enabled: AtomicBool,
}

impl PcScreenModule {
    pub fn new(platform: Arc<dyn PlatformBackend>, diag: Arc<DiagnosticsStore>) -> Arc<Self> {
        Arc::new(Self {
            platform,
            diag,
            inner: Arc::new(Mutex::new(PcScreenInner {
                running: false,
                port: DEFAULT_PC_SCREEN_PORT,
                token: String::new(),
                url: String::new(),
                usb_url: String::new(),
                qr_svg: String::new(),
                allow_touch_input: true,
                shutdown_tx: None,
            })),
            max_width: AtomicU32::new(1280),
            fps: AtomicU32::new(15),
            quality: AtomicU8::new(72),
            active_viewers: Arc::new(AtomicU32::new(0)),
            frames_served: Arc::new(AtomicU64::new(0)),
            touch_enabled: AtomicBool::new(true),
        })
    }

    pub fn status(&self) -> PcScreenStatus {
        let g = self.inner.lock().expect("pc_screen lock");
        PcScreenStatus {
            running: g.running,
            url: g.running.then(|| g.url.clone()),
            usb_url: g.running.then(|| g.usb_url.clone()),
            port: g.port,
            qr_svg: g.running.then(|| g.qr_svg.clone()),
            max_width: self.max_width.load(Ordering::Relaxed),
            fps: self.fps.load(Ordering::Relaxed),
            quality: self.quality.load(Ordering::Relaxed),
            allow_touch_input: g.allow_touch_input,
            active_viewers: self.active_viewers.load(Ordering::Relaxed),
            frames_served: self.frames_served.load(Ordering::Relaxed),
        }
    }

    pub fn stop(&self) {
        let tx = {
            let mut g = self.inner.lock().expect("pc_screen lock");
            g.running = false;
            g.shutdown_tx.take()
        };
        if let Some(s) = tx {
            let _ = s.send(());
        }
        self.diag.info("PcScreen", "PC Second Screen stream stopped");
    }

    pub fn start(
        self: &Arc<Self>,
        port: u16,
        max_width: u32,
        fps: u32,
        quality: u8,
        allow_touch_input: bool,
    ) -> Result<PcScreenStatus, String> {
        self.stop();

        let clamped_w = max_width.clamp(640, 1920);
        let clamped_fps = fps.clamp(5, 25);
        let clamped_q = quality.clamp(45, 90);
        self.max_width.store(clamped_w, Ordering::Relaxed);
        self.fps.store(clamped_fps, Ordering::Relaxed);
        self.quality.store(clamped_q, Ordering::Relaxed);
        self.touch_enabled.store(allow_touch_input, Ordering::Relaxed);
        self.frames_served.store(0, Ordering::Relaxed);

        // Full 128-bit random access token
        let token = Uuid::new_v4().simple().to_string();
        let ip = local_ip_address::local_ip()
            .map(|i| i.to_string())
            .unwrap_or_else(|_| "127.0.0.1".to_string());
        let url = format!("http://{ip}:{port}/?t={token}");
        let usb_url = format!("http://127.0.0.1:{port}/?t={token}");

        let code = QrCode::new(url.as_bytes()).map_err(|e| format!("pc_screen qr: {e}"))?;
        let qr_svg = code
            .render::<svg::Color>()
            .min_dimensions(200, 200)
            .quiet_zone(true)
            .dark_color(svg::Color("#0F172A"))
            .light_color(svg::Color("#FFFFFF"))
            .build();

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        {
            let mut g = self.inner.lock().expect("pc_screen lock");
            g.running = true;
            g.port = port;
            g.token = token;
            g.url = url.clone();
            g.usb_url = usb_url;
            g.qr_svg = qr_svg;
            g.allow_touch_input = allow_touch_input;
            g.shutdown_tx = Some(shutdown_tx);
        }

        let app_state = WebState {
            module: Arc::clone(self),
        };
        let router = Router::new()
            .route("/", get(index_handler))
            .route("/stream", get(mjpeg_handler))
            .route("/frame.jpg", get(single_frame_handler))
            .route("/input", post(input_handler))
            .with_state(app_state);

        let diag = Arc::clone(&self.diag);
        let addr: SocketAddr = format!("0.0.0.0:{port}")
            .parse()
            .map_err(|e| format!("invalid port {port}: {e}"))?;
        let inner_ref = Arc::clone(&self.inner);
        tauri::async_runtime::spawn(async move {
            match tokio::net::TcpListener::bind(addr).await {
                Ok(listener) => {
                    diag.info("PcScreen", format!("PC Second Screen active on {ip}:{port} (token redacted)"));
                    let _ = axum::serve(listener, router)
                        .with_graceful_shutdown(async {
                            let _ = shutdown_rx.await;
                        })
                        .await;
                }
                Err(e) => {
                    diag.error("PcScreen", format!("Bind {addr} failed: {e}"));
                    inner_ref.lock().unwrap_or_else(|e| e.into_inner()).running = false;
                }
            }
        });

        Ok(self.status())
    }

    fn verify_token(&self, token: Option<&str>) -> bool {
        let g = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.running && token.map(|t| !g.token.is_empty() && ct_eq_tok(t, &g.token)).unwrap_or(false)
    }
}

#[derive(Deserialize)]
struct TokenQuery {
    t: Option<String>,
}

#[derive(Deserialize)]
struct TouchInputPayload {
    kind: String, // "tap" | "rclick" | "scroll"
    #[serde(default)]
    x: f32,
    #[serde(default)]
    y: f32,
    #[serde(default)]
    dy: i32,
}

struct ViewerGuard(Arc<AtomicU32>);
impl Drop for ViewerGuard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

async fn index_handler() -> impl IntoResponse {
    (
        StatusCode::OK,
        [
            (header::CONTENT_SECURITY_POLICY, "default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::REFERRER_POLICY, "no-referrer"),
        ],
        Html(PC_SCREEN_HTML),
    )
}

async fn single_frame_handler(
    State(st): State<WebState>,
    Query(q): Query<TokenQuery>,
) -> impl IntoResponse {
    if !st.module.verify_token(q.t.as_deref()) {
        return (StatusCode::UNAUTHORIZED, "Invalid token").into_response();
    }
    let plat = Arc::clone(&st.module.platform);
    let max_w = st.module.max_width.load(Ordering::Relaxed);
    let qual = st.module.quality.load(Ordering::Relaxed);
    let res = tokio::task::spawn_blocking(move || plat.capture_screen_jpeg(max_w, qual))
        .await
        .ok()
        .and_then(|r| r.ok());
    match res {
        Some((_w, _h, jpeg)) => {
            st.module.frames_served.fetch_add(1, Ordering::Relaxed);
            (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, "image/jpeg"),
                    (header::CACHE_CONTROL, "no-store"),
                ],
                jpeg,
            )
                .into_response()
        }
        None => (StatusCode::SERVICE_UNAVAILABLE, "Capture unavailable").into_response(),
    }
}

async fn mjpeg_handler(
    State(st): State<WebState>,
    Query(q): Query<TokenQuery>,
) -> impl IntoResponse {
    if !st.module.verify_token(q.t.as_deref()) {
        return (StatusCode::UNAUTHORIZED, "Invalid token").into_response();
    }
    if st.module.active_viewers.load(Ordering::Relaxed) >= MAX_PC_SCREEN_VIEWERS {
        return (StatusCode::TOO_MANY_REQUESTS, "Max viewers reached").into_response();
    }
    let mod_ref = Arc::clone(&st.module);
    let (tx_io, rx_io) = tokio::io::duplex(256 * 1024);

    tokio::spawn(async move {
        use tokio::io::AsyncWriteExt;
        let mut writer = tx_io;
        mod_ref.active_viewers.fetch_add(1, Ordering::Relaxed);
        let _guard = ViewerGuard(Arc::clone(&mod_ref.active_viewers));

        while mod_ref.inner.lock().expect("pc_screen lock").running {
            let started = std::time::Instant::now();
            let plat = Arc::clone(&mod_ref.platform);
            let max_w = mod_ref.max_width.load(Ordering::Relaxed);
            let qual = mod_ref.quality.load(Ordering::Relaxed);
            let target_ms = (1000 / mod_ref.fps.load(Ordering::Relaxed).max(5)) as u64;

            let frame_res = tokio::task::spawn_blocking(move || plat.capture_screen_jpeg(max_w, qual))
                .await
                .ok()
                .and_then(|r| r.ok());

            if let Some((_w, _h, jpeg)) = frame_res {
                let header_bytes = format!(
                    "--bdframe\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\n\r\n",
                    jpeg.len()
                );
                if writer.write_all(header_bytes.as_bytes()).await.is_err()
                    || writer.write_all(&jpeg).await.is_err()
                    || writer.write_all(b"\r\n").await.is_err()
                {
                    break;
                }
                mod_ref.frames_served.fetch_add(1, Ordering::Relaxed);
            }
            let elapsed = started.elapsed();
            let budget = Duration::from_millis(target_ms);
            if elapsed < budget {
                tokio::time::sleep(budget - elapsed).await;
            }
        }
    });

    let stream = tokio_util::io::ReaderStream::with_capacity(rx_io, 64 * 1024);
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "multipart/x-mixed-replace; boundary=bdframe"),
            (header::CACHE_CONTROL, "no-store, no-cache"),
            (header::PRAGMA, "no-cache"),
        ],
        Body::from_stream(stream),
    )
        .into_response()
}

async fn input_handler(
    State(st): State<WebState>,
    Query(q): Query<TokenQuery>,
    Json(body): Json<TouchInputPayload>,
) -> impl IntoResponse {
    if !st.module.verify_token(q.t.as_deref()) {
        return StatusCode::UNAUTHORIZED;
    }
    if !st.module.touch_enabled.load(Ordering::Relaxed) {
        return StatusCode::FORBIDDEN;
    }
    let plat = Arc::clone(&st.module.platform);
    let ok = tokio::task::spawn_blocking(move || match body.kind.as_str() {
        "tap" => {
            let _ = plat.mouse_move_abs(body.x.clamp(0.0, 1.0), body.y.clamp(0.0, 1.0));
            let _ = plat.mouse_button(0, true);
            plat.mouse_button(0, false).is_ok()
        }
        "rclick" => {
            let _ = plat.mouse_move_abs(body.x.clamp(0.0, 1.0), body.y.clamp(0.0, 1.0));
            let _ = plat.mouse_button(1, true);
            plat.mouse_button(1, false).is_ok()
        }
        "scroll" => plat.mouse_scroll(body.dy).is_ok(),
        _ => false,
    })
    .await
    .unwrap_or(false);

    if ok {
        StatusCode::OK
    } else {
        StatusCode::BAD_REQUEST
    }
}

const PC_SCREEN_HTML: &str = r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>BridgerDroid PC Second Screen</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; background: #05060a; color: #f4f4f5; font-family: system-ui, -apple-system, sans-serif; overflow: hidden; user-select: none; -webkit-user-select: none; }
  #wrap { width: 100vw; height: 100vh; display: grid; place-items: center; position: relative; }
  #screen { max-width: 100vw; max-height: 100vh; object-fit: contain; touch-action: none; cursor: crosshair; display: block; }
  #screen.fill { width: 100vw; height: 100vh; object-fit: cover; }
  #hud { position: fixed; top: 10px; right: 10px; display: flex; gap: 6px; padding: 6px 8px; border-radius: 999px; background: rgba(10,12,18,.82); border: 1px solid rgba(255,255,255,.14); align-items: center; font-size: 12px; z-index: 20; transition: opacity .16s; }
  #hud button { background: rgba(255,255,255,.1); color: #f4f4f5; border: 0; border-radius: 999px; padding: 5px 10px; font-size: 11.5px; font-weight: 600; cursor: pointer; }
  #hud button.on { background: #818cf8; color: #09090b; }
  #status { font-variant-numeric: tabular-nums; color: #34d399; font-weight: 600; padding: 0 4px; }
</style>
</head>
<body>
<div id="wrap">
  <img id="screen" alt="PC Screen" />
  <div id="hud">
    <span id="status">LIVE</span>
    <button id="fitBtn">Fit</button>
    <button id="rcBtn">Right-Click</button>
    <button id="fsBtn">Fullscreen</button>
    <button id="hideBtn">Hide HUD</button>
  </div>
</div>
<script>
  const token = new URLSearchParams(location.search).get('t') || '';
  const img = document.getElementById('screen');
  const status = document.getElementById('status');
  const hud = document.getElementById('hud');
  let rightClickMode = false;
  img.src = '/stream?t=' + encodeURIComponent(token);

  img.addEventListener('error', () => {
    status.textContent = 'Reconnecting…';
    status.style.color = '#fbbf24';
    setTimeout(() => { img.src = '/stream?t=' + encodeURIComponent(token) + '&r=' + Date.now(); }, 1200);
  });
  img.addEventListener('load', () => {
    status.textContent = 'LIVE';
    status.style.color = '#34d399';
  });

  function sendInput(payload) {
    fetch('/input?t=' + encodeURIComponent(token), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload)
    }).catch(() => {});
  }

  img.addEventListener('click', (e) => {
    const r = img.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || !img.naturalWidth || !img.naturalHeight) return;
    const natAspect = img.naturalWidth / img.naturalHeight;
    const boxAspect = r.width / r.height;
    const fill = img.classList.contains('fill');
    let drawW = r.width, drawH = r.height, offX = 0, offY = 0;
    if (fill) {
      if (natAspect > boxAspect) { drawW = r.height * natAspect; offX = (r.width - drawW) / 2; }
      else { drawH = r.width / natAspect; offY = (r.height - drawH) / 2; }
    } else {
      if (natAspect > boxAspect) { drawH = r.width / natAspect; offY = (r.height - drawH) / 2; }
      else { drawW = r.height * natAspect; offX = (r.width - drawW) / 2; }
    }
    const x = Math.min(1, Math.max(0, (e.clientX - r.left - offX) / drawW));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top - offY) / drawH));
    sendInput({ kind: rightClickMode ? 'rclick' : 'tap', x, y });
    if (rightClickMode) { rightClickMode = false; document.getElementById('rcBtn').classList.remove('on'); }
  });
  img.addEventListener('wheel', (e) => {
    e.preventDefault();
    sendInput({ kind: 'scroll', dy: Math.round(-e.deltaY) });
  }, { passive: false });

  document.getElementById('fitBtn').onclick = (e) => {
    const fill = img.classList.toggle('fill');
    e.target.textContent = fill ? 'Fill' : 'Fit';
  };
  document.getElementById('rcBtn').onclick = (e) => {
    rightClickMode = !rightClickMode;
    e.target.classList.toggle('on', rightClickMode);
  };
  document.getElementById('fsBtn').onclick = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  };
  document.getElementById('hideBtn').onclick = () => {
    hud.style.opacity = '0';
    setTimeout(() => { hud.style.pointerEvents = 'none'; }, 160);
    const restore = () => { hud.style.opacity = '1'; hud.style.pointerEvents = 'auto'; img.removeEventListener('dblclick', restore); };
    img.addEventListener('dblclick', restore);
  };
</script>
</body>
</html>
"##;
