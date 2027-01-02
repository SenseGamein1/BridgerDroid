use std::collections::VecDeque;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};

use qrcode::render::svg;
use qrcode::QrCode;
use serde::Serialize;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{broadcast, mpsc};
use tokio::time::{interval, timeout, Duration};
use tokio_rustls::{TlsAcceptor, TlsConnector};
use uuid::Uuid;

use crate::proto::{
    self, read_frame, v1, write_frame, CHANNEL_BULK, CHANNEL_CONTROL, CHANNEL_REALTIME,
    MIN_SUPPORTED_VERSION, PROTOCOL_VERSION,
};

use super::diagnostics::DiagnosticsStore;
use super::identity::{spki_fingerprint_sha256, IdentityManager, TrustedPeer};

const REPLAY_BUFFER_CAP: usize = 256;
const FALLBACK_PORTS: [u16; 5] = [53321, 53322, 53323, 53324, 53325];

#[derive(Debug, Clone, Serialize)]
pub struct PairingPayloadInfo {
    pub uri: String,
    pub qr_svg: String,
    pub pin: String,
    pub ips: Vec<String>,
    pub port: u16,
    pub preferred_port: u16,
    pub port_switched_from: Option<u16>,
    pub fingerprint: String,
    pub expires_unix: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConnectionSnapshot {
    pub connected: bool,
    pub peer_device_id: Option<String>,
    pub peer_name: Option<String>,
    pub peer_platform: Option<String>,
    pub transport: String,
    pub session_id: Option<String>,
    pub rtt_ms: Option<u32>,
    pub negotiated_capabilities: u64,
    pub last_error: Option<String>,
}

#[derive(Clone)]
struct QosSenders {
    rt: mpsc::Sender<v1::Envelope>,
    audio: mpsc::Sender<v1::Envelope>,
    media: mpsc::Sender<v1::Envelope>,
    bulk: mpsc::Sender<v1::Envelope>,
}

impl QosSenders {
    fn classify_channel(payload: &Option<v1::envelope::Payload>) -> u8 {
        match payload {
            Some(v1::envelope::Payload::MirrorVideo(_))
            | Some(v1::envelope::Payload::CameraVideo(_))
            | Some(v1::envelope::Payload::AudioPacket(_)) => CHANNEL_REALTIME,
            // CRITICAL: TransferComplete MUST stay on CHANNEL_BULK so it NEVER overtakes TransferChunk frames!
            Some(v1::envelope::Payload::TransferChunk(_))
            | Some(v1::envelope::Payload::TransferComplete(_))
            | Some(v1::envelope::Payload::GalleryThumbRes(_)) => CHANNEL_BULK,
            _ => CHANNEL_CONTROL,
        }
    }

    fn try_send(&self, env: v1::Envelope) -> Result<(), String> {
        if matches!(env.payload, Some(v1::envelope::Payload::AudioPacket(_))) {
            let _ = self.audio.try_send(env);
            return Ok(());
        }
        match Self::classify_channel(&env.payload) {
            CHANNEL_REALTIME => {
                let _ = self.media.try_send(env);
                Ok(())
            }
            CHANNEL_BULK => self
                .bulk
                .try_send(env)
                .map_err(|e| format!("Bulk queue busy or closed: {e}")),
            _ => self
                .rt
                .try_send(env)
                .map_err(|e| format!("Control queue busy or closed: {e}")),
        }
    }

    fn send_bulk_blocking(&self, env: v1::Envelope) -> Result<(), String> {
        self.bulk
            .blocking_send(env)
            .map_err(|e| format!("Bulk queue closed: {e}"))
    }
}

struct ActiveLink {
    link_id: u64,
    session_id: String,
    peer_id: String,
    peer_name: String,
    peer_platform: String,
    transport: i32,
    transport_display: String,
    is_usb_direct: bool,
    capabilities: u64,
    tx: QosSenders,
    shutdown: Arc<tokio::sync::Notify>,
    rtt_ms: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LinkLifecycleEvent {
    pub connected: bool,
    pub peer_name: String,
    pub transport: String,
    pub reason: String,
    pub is_transport_switch: bool,
}

pub struct SessionManager {
    identity: Arc<IdentityManager>,
    diag: Arc<DiagnosticsStore>,
    platform_name: &'static str,
    port: AtomicU16,
    preferred_port: AtomicU16,
    prebound_listener: Mutex<Option<std::net::TcpListener>>,
    host_mac: Mutex<String>,
    state: Arc<Mutex<SessionInner>>,
    inbound_tx: broadcast::Sender<v1::Envelope>,
    link_event_tx: broadcast::Sender<LinkLifecycleEvent>,
}

struct SessionInner {
    next_link_id: u64,
    tx_seq: u64,
    last_rx_seq: u64,
    replay_buf: VecDeque<v1::Envelope>,
    active: Option<ActiveLink>,
    last_error: Option<String>,
    last_session_id: Option<String>,
    last_peer_id: Option<String>,
    ping_waiters: std::collections::HashMap<u64, tokio::sync::oneshot::Sender<u32>>,
}

impl SessionManager {
    pub fn new(
        identity: Arc<IdentityManager>,
        diag: Arc<DiagnosticsStore>,
        platform_name: &'static str,
        port: u16,
    ) -> Self {
        // Large inbound broadcast buffer (2048 frames = ~64 MiB of 32 KB chunks) so rapid file transfers NEVER drop chunks
        let (inbound_tx, _) = broadcast::channel(2048);
        let (link_event_tx, _) = broadcast::channel(32);
        Self {
            identity,
            diag,
            platform_name,
            port: AtomicU16::new(port),
            preferred_port: AtomicU16::new(port),
            prebound_listener: Mutex::new(None),
            host_mac: Mutex::new(String::new()),
            state: Arc::new(Mutex::new(SessionInner {
                next_link_id: 1,
                tx_seq: 1,
                last_rx_seq: 0,
                replay_buf: VecDeque::with_capacity(REPLAY_BUFFER_CAP),
                active: None,
                last_error: None,
                last_session_id: None,
                last_peer_id: None,
                ping_waiters: std::collections::HashMap::new(),
            })),
            inbound_tx,
            link_event_tx,
        }
    }

    pub fn active_port(&self) -> u16 {
        self.port.load(Ordering::Relaxed)
    }

    pub fn port_switched_from(&self) -> Option<u16> {
        let pref = self.preferred_port.load(Ordering::Relaxed);
        let active = self.active_port();
        (pref != active).then_some(pref)
    }

    /// Synchronously binds the listener before starting mDNS/ADB/QR.
    /// Automatically steps to 53321..53325 if port 53317 is already occupied (e.g., by LocalSend).
    pub fn bind_listener_sync(&self) -> Result<u16, String> {
        let preferred = self.active_port();
        let mut candidates = vec![preferred];
        for p in FALLBACK_PORTS {
            if p != preferred {
                candidates.push(p);
            }
        }
        let mut last_err = String::new();
        for p in candidates {
            let addr: SocketAddr = format!("0.0.0.0:{p}").parse().unwrap();
            match std::net::TcpListener::bind(addr) {
                Ok(std_listener) => {
                    let _ = std_listener.set_nonblocking(true);
                    self.port.store(p, Ordering::Relaxed);
                    *self.prebound_listener.lock().expect("listener lock") = Some(std_listener);
                    if p != preferred {
                        self.diag.warn(
                            "Transport",
                            format!(
                                "Port {preferred} was already in use (e.g. LocalSend) — auto-switched BridgerDroid to port {p}"
                            ),
                        );
                    }
                    return Ok(p);
                }
                Err(e) => {
                    last_err = format!("{addr}: {e}");
                }
            }
        }
        let msg = format!("Could not bind any BridgerDroid port ({last_err})");
        self.diag.error("Transport", &msg);
        self.state.lock().expect("session lock").last_error = Some(msg.clone());
        Err(msg)
    }

    pub fn set_host_mac(&self, mac: String) {
        *self.host_mac.lock().expect("mac lock") = mac;
    }

    pub fn host_mac(&self) -> String {
        self.host_mac.lock().expect("mac lock").clone()
    }

    pub fn subscribe_link_events(&self) -> broadcast::Receiver<LinkLifecycleEvent> {
        self.link_event_tx.subscribe()
    }

    pub fn subscribe_inbound(&self) -> broadcast::Receiver<v1::Envelope> {
        self.inbound_tx.subscribe()
    }

    pub fn send_payload_blocking(&self, payload: v1::envelope::Payload) -> Result<(), String> {
        let tx = {
            let guard = self.state.lock().expect("session lock");
            guard
                .active
                .as_ref()
                .map(|l| l.tx.clone())
                .ok_or_else(|| "No active device connected".to_string())?
        };
        let env = self.build_envelope(payload);
        tx.try_send(env)
    }

    /// Blocking backpressure-aware send strictly on CHANNEL_BULK (used for TransferChunk & TransferComplete).
    /// Must be called from a dedicated OS thread (not a Tokio async worker).
    pub fn send_bulk_blocking(&self, payload: v1::envelope::Payload) -> Result<(), String> {
        let tx = {
            let guard = self.state.lock().expect("session lock");
            guard
                .active
                .as_ref()
                .map(|l| l.tx.clone())
                .ok_or_else(|| "No active device connected".to_string())?
        };
        let env = self.build_envelope(payload);
        tx.send_bulk_blocking(env)
    }

    pub fn generate_pairing_qr(&self) -> Result<PairingPayloadInfo, String> {
        let (secret, pin, exp) = self.identity.start_pairing_window();
        let active_port = self.active_port();
        let preferred_port = self.preferred_port.load(Ordering::Relaxed);
        let port_switched_from = (preferred_port != active_port).then_some(preferred_port);
        // Cap QR IPs to top 3 real LAN interfaces so the QR matrix stays sparse & easy for Moto/Redmi cameras to scan!
        let ordered_ips: Vec<String> = ordered_lan_ips()
            .into_iter()
            .map(|(ip, _)| ip)
            .take(3)
            .collect();

        let json_obj = serde_json::json!({
            "v": 1,
            "device_id": self.identity.device_id,
            "name": self.identity.device_name,
            "platform": self.platform_name,
            "ips": ordered_ips,
            "port": active_port,
            "fp": self.identity.spki_sha256,
            "secret": secret,
            "exp": exp,
        });
        let encoded = url_encode_component(&json_obj.to_string());
        let uri = format!("bridgerdroid://pair?data={encoded}");
        let code = QrCode::new(uri.as_bytes()).map_err(|e| format!("qr encode: {e}"))?;
        let qr_svg = code
            .render::<svg::Color>()
            .min_dimensions(260, 260)
            .quiet_zone(true)
            .dark_color(svg::Color("#0F172A"))
            .light_color(svg::Color("#FFFFFF"))
            .build();

        self.diag.info(
            "Pairing",
            format!("Generated pairing QR & single-use PIN on port {active_port} valid for 5m"),
        );
        Ok(PairingPayloadInfo {
            uri,
            qr_svg,
            pin,
            ips: ordered_ips,
            port: active_port,
            preferred_port,
            port_switched_from,
            fingerprint: self.identity.spki_sha256.clone(),
            expires_unix: exp,
        })
    }

    pub fn snapshot(&self) -> ConnectionSnapshot {
        let guard = self.state.lock().expect("session lock");
        match &guard.active {
            Some(link) => ConnectionSnapshot {
                connected: true,
                peer_device_id: Some(link.peer_id.clone()),
                peer_name: Some(link.peer_name.clone()),
                peer_platform: Some(link.peer_platform.clone()),
                transport: link.transport_display.clone(),
                session_id: Some(link.session_id.clone()),
                rtt_ms: link.rtt_ms,
                negotiated_capabilities: link.capabilities,
                last_error: guard.last_error.clone(),
            },
            None => ConnectionSnapshot {
                connected: false,
                peer_device_id: None,
                peer_name: None,
                peer_platform: None,
                transport: "Disconnected".to_string(),
                session_id: guard.last_session_id.clone(),
                rtt_ms: None,
                negotiated_capabilities: 0,
                last_error: guard.last_error.clone(),
            },
        }
    }

    pub async fn send_ping_now(&self) -> Result<u32, String> {
        let now_ns = chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0);
        let nonce = now_ns as u64;
        let (wait_tx, wait_rx) = tokio::sync::oneshot::channel();
        let tx = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let tx = guard
                .active
                .as_ref()
                .map(|l| l.tx.clone())
                .ok_or_else(|| "No active device connection".to_string())?;
            guard.ping_waiters.insert(nonce, wait_tx);
            tx
        };
        let env = self.build_envelope(v1::envelope::Payload::Ping(v1::Ping {
            nonce,
            client_ts_ns: now_ns,
        }));
        if tx.rt.send(env).await.is_err() {
            self.state.lock().unwrap_or_else(|e| e.into_inner()).ping_waiters.remove(&nonce);
            return Err("Control channel closed".to_string());
        }
        match timeout(Duration::from_secs(3), wait_rx).await {
            Ok(Ok(rtt)) => Ok(rtt),
            _ => {
                self.state.lock().unwrap_or_else(|e| e.into_inner()).ping_waiters.remove(&nonce);
                Ok(self.snapshot().rtt_ms.unwrap_or(0))
            }
        }
    }

    pub fn disconnect(&self) {
        let prev = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            guard.replay_buf.clear();
            guard.ping_waiters.clear();
            guard.active.take()
        };
        if let Some(link) = prev {
            link.shutdown.notify_waiters();
            let _ = self.link_event_tx.send(LinkLifecycleEvent {
                connected: false,
                peer_name: link.peer_name,
                transport: link.transport_display,
                reason: "Disconnected by user".to_string(),
                is_transport_switch: false,
            });
        }
        self.diag.info("Session", "Disconnected active session by user request");
    }

    pub async fn connect_outbound(
        self: &Arc<Self>,
        host: &str,
        port: u16,
        expected_fp: Option<String>,
        pair_secret: String,
        transport_kind: i32,
    ) -> Result<(), String> {
        let addr = if host.contains(':') && !host.starts_with('[') {
            format!("[{host}]:{port}")
        } else {
            format!("{host}:{port}")
        };
        let tcp = timeout(Duration::from_secs(6), TcpStream::connect(&addr))
            .await
            .map_err(|_| format!("TCP connect {addr} timed out"))?
            .map_err(|e| format!("TCP connect {addr} failed: {e}"))?;
        let _ = tcp.set_nodelay(true);

        let tls_cfg = self.identity.client_tls_config(expected_fp)?;
        let connector = TlsConnector::from(tls_cfg);
        let server_name = rustls::pki_types::ServerName::try_from("bridgerdroid.local")
            .map_err(|e| format!("server name: {e}"))?;
        let mut tls = timeout(Duration::from_secs(6), connector.connect(server_name, tcp))
            .await
            .map_err(|_| "TLS 1.3 handshake timed out".to_string())?
            .map_err(|e| format!("TLS 1.3 handshake failed: {e}"))?;

        let peer_fp = {
            let (_, session) = tls.get_ref();
            let certs = session
                .peer_certificates()
                .ok_or_else(|| "Peer sent no TLS certificate".to_string())?;
            spki_fingerprint_sha256(certs[0].as_ref())?
        };

        let (resume_id, last_rx) = {
            let g = self.state.lock().expect("session lock");
            (g.last_session_id.clone().unwrap_or_default(), g.last_rx_seq)
        };

        let hello = self.build_envelope(v1::envelope::Payload::Hello(v1::Hello {
            protocol_version: PROTOCOL_VERSION,
            min_supported_version: MIN_SUPPORTED_VERSION,
            device_id: self.identity.device_id.clone(),
            device_name: self.identity.device_name.clone(),
            platform: platform_enum(self.platform_name),
            capabilities: proto::caps::desktop_phase1(),
            pair_secret,
            resume_session_id: resume_id,
            last_rx_seq: last_rx,
            transport: transport_kind,
            app_version: env!("CARGO_PKG_VERSION").to_string(),
        }));
        write_frame(&mut tls, CHANNEL_CONTROL, 0, &hello)
            .await
            .map_err(|e| format!("write Hello: {e}"))?;

        let ack_frame = timeout(Duration::from_secs(6), read_frame(&mut tls))
            .await
            .map_err(|_| "Timed out waiting for HelloAck".to_string())?
            .map_err(|e| format!("read HelloAck: {e}"))?;

        let ack = match ack_frame.envelope.payload {
            Some(v1::envelope::Payload::HelloAck(a)) => a,
            _ => return Err("Expected HelloAck frame".to_string()),
        };

        if !ack.accepted {
            return Err(format!("Peer rejected handshake: {}", ack.reject_reason));
        }

        let peer_plat = platform_label(ack.platform).to_string();
        let _ = self.identity.trust_peer(TrustedPeer {
            device_id: ack.device_id.clone(),
            device_name: ack.device_name.clone(),
            platform: peer_plat.clone(),
            cert_spki_sha256: peer_fp,
            paired_at: chrono::Utc::now().to_rfc3339(),
        });

        let peer_ip = tls.get_ref().0.peer_addr().ok().map(|a| a.ip());
        let is_usb_direct = peer_ip
            .map(|ip| is_usb_direct_peer(transport_kind, ip))
            .unwrap_or(false);
        let mgr = Arc::clone(self);
        let session_id = ack.session_id;
        let peer_id = ack.device_id;
        let peer_name = ack.device_name;
        let caps = ack.capabilities;
        let peer_last_rx = ack.last_rx_seq;
        tokio::spawn(async move {
            mgr.run_authenticated_loop(
                tls,
                session_id,
                peer_id,
                peer_name,
                peer_plat,
                transport_kind,
                is_usb_direct,
                caps,
                peer_last_rx,
            )
            .await;
        });
        Ok(())
    }

    pub fn start_listener(self: Arc<Self>) {
        tokio::spawn(async move {
            let prebound = self.prebound_listener.lock().expect("listener lock").take();
            let listener = if let Some(std_l) = prebound {
                match TcpListener::from_std(std_l) {
                    Ok(l) => l,
                    Err(e) => {
                        let msg = format!("TLS listener conversion failed: {e}");
                        self.diag.error("Transport", &msg);
                        return;
                    }
                }
            } else {
                let preferred = self.active_port();
                let mut bound = None;
                let mut candidates = vec![preferred];
                for p in FALLBACK_PORTS {
                    if p != preferred {
                        candidates.push(p);
                    }
                }
                for p in candidates {
                    let addr: SocketAddr = format!("0.0.0.0:{p}").parse().unwrap();
                    if let Ok(l) = TcpListener::bind(addr).await {
                        self.port.store(p, Ordering::Relaxed);
                        if p != preferred {
                            self.diag.warn(
                                "Transport",
                                format!("Port {preferred} busy — auto-switched to {p}"),
                            );
                        }
                        bound = Some(l);
                        break;
                    }
                }
                match bound {
                    Some(l) => l,
                    None => {
                        let msg = format!("TLS listener bind failed on port {preferred} and fallbacks");
                        self.diag.error("Transport", &msg);
                        self.state.lock().expect("session lock").last_error = Some(msg);
                        return;
                    }
                }
            };
            let local_addr = listener
                .local_addr()
                .map(|a| a.to_string())
                .unwrap_or_else(|_| format!("0.0.0.0:{}", self.active_port()));
            self.diag
                .info("Transport", format!("TLS 1.3 listener active on {local_addr}"));

            let tls_cfg = match self.identity.server_tls_config() {
                Ok(c) => c,
                Err(e) => {
                    self.diag.error("Transport", format!("TLS config error: {e}"));
                    return;
                }
            };
            let acceptor = TlsAcceptor::from(tls_cfg);

            loop {
                match listener.accept().await {
                    Ok((tcp, remote)) => {
                        let _ = tcp.set_nodelay(true);
                        let acc = acceptor.clone();
                        let mgr = Arc::clone(&self);
                        tokio::spawn(async move {
                            if let Err(e) = Arc::clone(&mgr).handle_inbound(tcp, remote, acc).await {
                                mgr.diag.warn("Transport", format!("Inbound {remote} rejected: {e}"));
                            }
                        });
                    }
                    Err(e) => {
                        self.diag.warn("Transport", format!("Accept error: {e}"));
                    }
                }
            }
        });
    }

    async fn handle_inbound(
        self: Arc<Self>,
        tcp: TcpStream,
        remote: SocketAddr,
        acceptor: TlsAcceptor,
    ) -> Result<(), String> {
        let mut tls = timeout(Duration::from_secs(6), acceptor.accept(tcp))
            .await
            .map_err(|_| "TLS 1.3 accept timed out".to_string())?
            .map_err(|e| format!("TLS 1.3 accept failed: {e}"))?;

        let peer_fp = {
            let (_, session) = tls.get_ref();
            let certs = session
                .peer_certificates()
                .ok_or_else(|| "Client sent no certificate".to_string())?;
            spki_fingerprint_sha256(certs[0].as_ref())?
        };

        let first = timeout(Duration::from_secs(6), read_frame(&mut tls))
            .await
            .map_err(|_| "Hello timeout".to_string())?
            .map_err(|e| format!("read Hello: {e}"))?;

        let hello = match first.envelope.payload {
            Some(v1::envelope::Payload::Hello(h)) => h,
            _ => return Err("First frame must be Hello".to_string()),
        };

        if hello.protocol_version < MIN_SUPPORTED_VERSION {
            let rej = self.build_envelope(v1::envelope::Payload::HelloAck(v1::HelloAck {
                accepted: false,
                reject_reason: format!("Unsupported protocol version {}", hello.protocol_version),
                negotiated_version: PROTOCOL_VERSION,
                device_id: self.identity.device_id.clone(),
                device_name: self.identity.device_name.clone(),
                platform: platform_enum(self.platform_name),
                capabilities: 0,
                session_id: String::new(),
                last_rx_seq: 0,
                host_mac_address: String::new(),
            }));
            let _ = write_frame(&mut tls, CHANNEL_CONTROL, 0, &rej).await;
            return Err("Protocol version mismatch".to_string());
        }

        let already_trusted = self
            .identity
            .is_trusted_fingerprint(&hello.device_id, &peer_fp);

        if !already_trusted {
            if !self.identity.verify_pair_secret_or_pin(&hello.pair_secret) {
                let rej = self.build_envelope(v1::envelope::Payload::HelloAck(v1::HelloAck {
                    accepted: false,
                    reject_reason: "Invalid or expired pairing code/QR".to_string(),
                    negotiated_version: PROTOCOL_VERSION,
                    device_id: self.identity.device_id.clone(),
                    device_name: self.identity.device_name.clone(),
                    platform: platform_enum(self.platform_name),
                    capabilities: 0,
                    session_id: String::new(),
                    last_rx_seq: 0,
                    host_mac_address: String::new(),
                }));
                let _ = write_frame(&mut tls, CHANNEL_CONTROL, 0, &rej).await;
                return Err("Untrusted peer without valid pairing secret/PIN".to_string());
            }
            let _ = self.identity.trust_peer(TrustedPeer {
                device_id: hello.device_id.clone(),
                device_name: hello.device_name.clone(),
                platform: platform_label(hello.platform).to_string(),
                cert_spki_sha256: peer_fp,
                paired_at: chrono::Utc::now().to_rfc3339(),
            });
            self.diag.info(
                "Pairing",
                format!("Paired & pinned TLS cert for {} ({})", hello.device_name, hello.device_id),
            );
        }

        let (session_id, last_rx, resumed) = {
            let mut g = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let same_peer_resume = !hello.resume_session_id.is_empty()
                && g.last_peer_id.as_deref() == Some(&hello.device_id)
                && g.last_session_id.as_deref() == Some(&hello.resume_session_id);
            if same_peer_resume {
                (hello.resume_session_id.clone(), g.last_rx_seq, true)
            } else {
                // New session or different peer: NEVER leak prior peer's replay buffer or seq floor!
                if g.last_peer_id.as_deref() != Some(&hello.device_id) {
                    g.replay_buf.clear();
                    g.tx_seq = 1;
                    g.last_rx_seq = 0;
                } else {
                    g.replay_buf.clear();
                    g.last_rx_seq = 0;
                }
                let new_sid = Uuid::new_v4().to_string();
                g.last_session_id = Some(new_sid.clone());
                g.last_peer_id = Some(hello.device_id.clone());
                (new_sid, 0, false)
            }
        };
        let peer_resume_seq = if resumed { hello.last_rx_seq } else { u64::MAX };

        let ack = self.build_envelope(v1::envelope::Payload::HelloAck(v1::HelloAck {
            accepted: true,
            reject_reason: String::new(),
            negotiated_version: PROTOCOL_VERSION,
            device_id: self.identity.device_id.clone(),
            device_name: self.identity.device_name.clone(),
            platform: platform_enum(self.platform_name),
            capabilities: proto::caps::desktop_phase1(),
            session_id: session_id.clone(),
            last_rx_seq: last_rx,
            host_mac_address: self.host_mac(),
        }));
        write_frame(&mut tls, CHANNEL_CONTROL, 0, &ack)
            .await
            .map_err(|e| format!("write HelloAck: {e}"))?;

        let transport_kind = if hello.transport != 0 {
            hello.transport
        } else if remote.ip().is_loopback() {
            v1::TransportKind::TransportUsbAdb as i32
        } else {
            v1::TransportKind::TransportLan as i32
        };

        let is_usb_direct = is_usb_direct_peer(transport_kind, remote.ip());
        let transport_display = if is_usb_direct {
            "USB Direct"
        } else {
            transport_label(transport_kind)
        };

        self.diag.info(
            "Session",
            format!(
                "{} connected via {} ({remote})",
                hello.device_name, transport_display
            ),
        );

        let peer_plat = platform_label(hello.platform).to_string();
        self.run_authenticated_loop(
            tls,
            session_id,
            hello.device_id,
            hello.device_name,
            peer_plat,
            transport_kind,
            is_usb_direct,
            hello.capabilities & proto::caps::desktop_phase1(),
            peer_resume_seq,
        )
        .await;

        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_authenticated_loop<S>(
        self: Arc<Self>,
        tls: S,
        session_id: String,
        peer_id: String,
        peer_name: String,
        peer_platform: String,
        transport: i32,
        is_usb_direct: bool,
        capabilities: u64,
        peer_last_rx_seq: u64,
    ) where
        S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send + 'static,
    {
        let (mut reader, mut writer) = tokio::io::split(tls);
        // 3-Lane QoS priority channels: Lane 0 Control > Lane 1 Live Media > Lane 2 Bulk (FIFO chunks + complete)
        let (tx_rt, mut rx_rt) = mpsc::channel::<v1::Envelope>(128);
        let (tx_audio, mut rx_audio) = mpsc::channel::<v1::Envelope>(32);
        let (tx_media, mut rx_media) = mpsc::channel::<v1::Envelope>(16);
        // Bounded to 16 × 16 KB (256 KB) so bulk file sends backpressure quickly instead of piling ahead of control/audio
        let (tx_bulk, mut rx_bulk) = mpsc::channel::<v1::Envelope>(16);
        let shutdown = Arc::new(tokio::sync::Notify::new());
        let tx = QosSenders {
            rt: tx_rt,
            audio: tx_audio,
            media: tx_media,
            bulk: tx_bulk,
        };

        let transport_display = if is_usb_direct {
            "USB Direct".to_string()
        } else {
            transport_label(transport).to_string()
        };

        let (link_id, replay_items, was_same_peer_connected, prev_shutdown) = {
            let mut g = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(existing) = &g.active {
                let existing_is_wired = existing.is_usb_direct
                    || existing.transport == v1::TransportKind::TransportUsbAdb as i32;
                let incoming_is_wired = is_usb_direct
                    || transport == v1::TransportKind::TransportUsbAdb as i32;
                if existing.peer_id == peer_id && existing_is_wired && !incoming_is_wired {
                    self.diag.info("Session", "Ignoring lower-priority LAN link while wired USB link is active");
                    return;
                }
            }
            let same_peer = g.active.as_ref().map(|e| e.peer_id == peer_id).unwrap_or(false);
            let old_sd = g.active.as_ref().map(|e| Arc::clone(&e.shutdown));
            let lid = g.next_link_id;
            g.next_link_id += 1;
            let can_replay = g.last_peer_id.as_deref() == Some(&peer_id)
                && g.last_session_id.as_deref() == Some(&session_id);
            let replay: Vec<v1::Envelope> = if can_replay {
                g.replay_buf
                    .iter()
                    .filter(|env| env.seq > peer_last_rx_seq)
                    .cloned()
                    .collect()
            } else {
                Vec::new()
            };
            g.last_error = None;
            g.last_session_id = Some(session_id.clone());
            g.last_peer_id = Some(peer_id.clone());
            g.active = Some(ActiveLink {
                link_id: lid,
                session_id: session_id.clone(),
                peer_id: peer_id.clone(),
                peer_name: peer_name.clone(),
                peer_platform: peer_platform.clone(),
                transport,
                transport_display: transport_display.clone(),
                is_usb_direct,
                capabilities,
                tx: tx.clone(),
                shutdown: Arc::clone(&shutdown),
                rtt_ms: None,
            });
            (lid, replay, same_peer, old_sd)
        };
        if let Some(old) = prev_shutdown {
            old.notify_waiters();
        }

        let _ = self.link_event_tx.send(LinkLifecycleEvent {
            connected: true,
            peer_name: peer_name.clone(),
            transport: transport_display.clone(),
            reason: if was_same_peer_connected {
                "Transport upgraded".to_string()
            } else {
                "Connected".to_string()
            },
            is_transport_switch: was_same_peer_connected,
        });

        for env in replay_items {
            if let Err(e) = write_frame(&mut writer, CHANNEL_CONTROL, 0, &env).await {
                self.diag.warn("Session", format!("Replay write failed: {e}"));
                let dropped = {
                    let mut g = self.state.lock().unwrap_or_else(|e| e.into_inner());
                    if g.active.as_ref().map(|a| a.link_id) == Some(link_id) {
                        g.active.take()
                    } else {
                        None
                    }
                };
                if let Some(link) = dropped {
                    let _ = self.link_event_tx.send(LinkLifecycleEvent {
                        connected: false,
                        peer_name: link.peer_name,
                        transport: link.transport_display,
                        reason: "Replay write failed".to_string(),
                        is_transport_switch: false,
                    });
                }
                return;
            }
        }

        // 4-Lane Fair QoS Writer: Control > Audio > Video / Bulk (prevents video starvation of bulk transfers)
        let mgr_writer = Arc::clone(&self);
        let ping_map: Arc<Mutex<std::collections::HashMap<u64, std::time::Instant>>> =
            Arc::new(Mutex::new(std::collections::HashMap::new()));
        let ping_map_w = Arc::clone(&ping_map);
        let writer_sd = Arc::clone(&shutdown);
        let writer_handle = tokio::spawn(async move {
            let mut ping_tick = interval(Duration::from_secs(3));
            let mut nonce_seq: u64 = 1;
            let mut media_burst: u8 = 0;
            loop {
                if let Ok(env) = rx_rt.try_recv() {
                    if write_frame(&mut writer, CHANNEL_CONTROL, 0, &env).await.is_err() {
                        break;
                    }
                    continue;
                }
                if let Ok(env) = rx_audio.try_recv() {
                    if write_frame(&mut writer, CHANNEL_REALTIME, 0, &env).await.is_err() {
                        break;
                    }
                    continue;
                }
                // After 4 consecutive video frames, let a waiting bulk chunk pass so transfers never starve.
                if media_burst >= 4 {
                    if let Ok(env) = rx_bulk.try_recv() {
                        media_burst = 0;
                        if write_frame(&mut writer, CHANNEL_BULK, 0, &env).await.is_err() {
                            break;
                        }
                        tokio::task::yield_now().await;
                        continue;
                    }
                }
                tokio::select! {
                    biased;
                    _ = writer_sd.notified() => break,
                    maybe_rt = rx_rt.recv() => {
                        let Some(env) = maybe_rt else { break; };
                        if write_frame(&mut writer, CHANNEL_CONTROL, 0, &env).await.is_err() {
                            break;
                        }
                    }
                    maybe_audio = rx_audio.recv() => {
                        let Some(env) = maybe_audio else { break; };
                        if write_frame(&mut writer, CHANNEL_REALTIME, 0, &env).await.is_err() {
                            break;
                        }
                    }
                    _ = ping_tick.tick() => {
                        let nonce = nonce_seq;
                        nonce_seq = nonce_seq.wrapping_add(1).max(1);
                        {
                            let mut pm = ping_map_w.lock().unwrap_or_else(|e| e.into_inner());
                            if pm.len() > 32 { pm.clear(); }
                            pm.insert(nonce, std::time::Instant::now());
                        }
                        let now_ns = chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0);
                        let ping = mgr_writer.build_envelope(v1::envelope::Payload::Ping(v1::Ping {
                            nonce,
                            client_ts_ns: now_ns,
                        }));
                        if write_frame(&mut writer, CHANNEL_CONTROL, 0, &ping).await.is_err() {
                            break;
                        }
                    }
                    maybe_media = rx_media.recv() => {
                        let Some(env) = maybe_media else { break; };
                        media_burst = media_burst.saturating_add(1);
                        if write_frame(&mut writer, CHANNEL_REALTIME, 0, &env).await.is_err() {
                            break;
                        }
                    }
                    maybe_bulk = rx_bulk.recv() => {
                        let Some(env) = maybe_bulk else { break; };
                        media_burst = 0;
                        if write_frame(&mut writer, CHANNEL_BULK, 0, &env).await.is_err() {
                            break;
                        }
                        tokio::task::yield_now().await;
                    }
                }
            }
            writer_sd.notify_waiters();
        });

        // Reader loop with heartbeat timeout + immediate shutdown notification
        loop {
            let read_res = tokio::select! {
                _ = shutdown.notified() => break,
                r = timeout(Duration::from_secs(12), read_frame(&mut reader)) => {
                    match r {
                        Ok(res) => res,
                        Err(_) => {
                            self.diag.warn("Session", "Heartbeat timed out (12s) — resetting link to reconnect");
                            break;
                        }
                    }
                }
            };
            match read_res {
                Ok(frame) => {
                    let env = frame.envelope;
                    {
                        let mut g = self.state.lock().unwrap_or_else(|e| e.into_inner());
                        if env.seq > g.last_rx_seq {
                            g.last_rx_seq = env.seq;
                        }
                    }
                    match env.payload {
                        Some(v1::envelope::Payload::Ping(p)) => {
                            let pong = self.build_envelope(v1::envelope::Payload::Pong(v1::Pong {
                                nonce: p.nonce,
                                client_ts_ns: p.client_ts_ns,
                                server_ts_ns: chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0),
                            }));
                            let _ = tx.rt.try_send(pong);
                        }
                        Some(v1::envelope::Payload::Pong(p)) => {
                            let mono_rtt = ping_map
                                .lock()
                                .unwrap_or_else(|e| e.into_inner())
                                .remove(&p.nonce)
                                .map(|sent| sent.elapsed().as_millis() as u32);
                            let rtt_opt = mono_rtt.or_else(|| {
                                let now_ns = chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0);
                                (now_ns >= p.client_ts_ns)
                                    .then_some(((now_ns - p.client_ts_ns) / 1_000_000) as u32)
                            });
                            if let Some(rtt) = rtt_opt {
                                let mut g = self.state.lock().unwrap_or_else(|e| e.into_inner());
                                if let Some(waiter) = g.ping_waiters.remove(&p.nonce) {
                                    let _ = waiter.send(rtt);
                                }
                                if let Some(active) = &mut g.active {
                                    if active.link_id == link_id {
                                        active.rtt_ms = Some(rtt);
                                    }
                                }
                            }
                        }
                        Some(v1::envelope::Payload::Unpair(u)) => {
                            self.diag.warn("Session", format!("Peer unpaired: {}", u.reason));
                            let _ = self.identity.remove_peer(&peer_id);
                            break;
                        }
                        _ => {
                            let _ = self.inbound_tx.send(env);
                        }
                    }
                }
                Err(e) => {
                    self.diag.warn(
                        "Session",
                        format!("{} link ({}) closed: {e}", peer_name, transport_display),
                    );
                    break;
                }
            }
        }

        writer_handle.abort();
        let dropped = {
            let mut g = self.state.lock().expect("session lock");
            if let Some(active) = &g.active {
                if active.link_id == link_id {
                    g.active.take()
                } else {
                    None
                }
            } else {
                None
            }
        };
        if let Some(link) = dropped {
            let _ = self.link_event_tx.send(LinkLifecycleEvent {
                connected: false,
                peer_name: link.peer_name,
                transport: link.transport_display,
                reason: "Connection lost or peer closed".to_string(),
                is_transport_switch: false,
            });
        }
    }

    fn build_envelope(&self, payload: v1::envelope::Payload) -> v1::Envelope {
        let mut g = self.state.lock().expect("session lock");
        let seq = g.tx_seq;
        g.tx_seq += 1;
        let ack = g.last_rx_seq;
        let env = v1::Envelope {
            seq,
            ack,
            timestamp_ms: chrono::Utc::now().timestamp_millis(),
            payload: Some(payload),
        };
        if !matches!(
            env.payload,
            Some(v1::envelope::Payload::Ping(_))
                | Some(v1::envelope::Payload::Pong(_))
                | Some(v1::envelope::Payload::TransferChunk(_))
                | Some(v1::envelope::Payload::MirrorVideo(_))
                | Some(v1::envelope::Payload::CameraVideo(_))
                | Some(v1::envelope::Payload::AudioPacket(_))
        ) {
            if g.replay_buf.len() >= REPLAY_BUFFER_CAP {
                g.replay_buf.pop_front();
            }
            g.replay_buf.push_back(env.clone());
        }
        env
    }
}

/// Enumerates local IPv4 LAN candidates ordered by `lan_ip_priority`, deduplicated by IP string.
fn ordered_lan_ips() -> Vec<(String, u8)> {
    let primary = local_ip_address::local_ip().ok().and_then(|ip| match ip {
        std::net::IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_link_local() => {
            Some(v4.to_string())
        }
        _ => None,
    });

    let mut best: std::collections::HashMap<String, u8> = std::collections::HashMap::new();
    if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
        for (name, ip) in ifaces {
            if let std::net::IpAddr::V4(v4) = ip {
                if v4.is_loopback() || v4.is_link_local() {
                    continue;
                }
                let prio = lan_ip_priority(&name, v4, primary.as_deref());
                best.entry(v4.to_string())
                    .and_modify(|p| *p = (*p).min(prio))
                    .or_insert(prio);
            }
        }
    }

    let mut out: Vec<(String, u8)> = best.into_iter().collect();
    out.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));

    if out.is_empty() {
        if let Some(p) = primary {
            out.push((p, 0));
        }
    }
    out
}

/// Identifies direct USB tethering links (Android RNDIS/NCM subnet or local RNDIS/NCM interface /24).
fn is_usb_direct_peer(transport_kind: i32, peer_ip: std::net::IpAddr) -> bool {
    if transport_kind != v1::TransportKind::TransportLan as i32 {
        return false;
    }
    let std::net::IpAddr::V4(peer_v4) = peer_ip else {
        return false;
    };
    if peer_v4.is_loopback() || peer_v4.is_link_local() {
        return false;
    }
    let peer_oct = peer_v4.octets();
    if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
        for (name, ip) in ifaces {
            let std::net::IpAddr::V4(local_v4) = ip else {
                continue;
            };
            let lower = name.to_lowercase();
            let is_tether_iface = lower.contains("rndis")
                || lower.contains("ncm")
                || lower.contains("usb ethernet")
                || lower.contains("usb tether");
            if is_tether_iface {
                let local_oct = local_v4.octets();
                if local_oct[0] == peer_oct[0]
                    && local_oct[1] == peer_oct[1]
                    && local_oct[2] == peer_oct[2]
                {
                    return true;
                }
            }
        }
    }
    false
}

/// Deprioritizes WSL/Hyper-V/Docker/VirtualBox virtual adapters so Android connects to the real LAN IP on try #1.
fn lan_ip_priority(iface_name: &str, v4: std::net::Ipv4Addr, primary: Option<&str>) -> u8 {
    let ip_str = v4.to_string();
    let lower = iface_name.to_lowercase();
    let is_virtual = lower.contains("vethernet")
        || lower.contains("wsl")
        || lower.contains("docker")
        || lower.contains("hyper-v")
        || lower.contains("virtualbox")
        || lower.contains("vmware")
        || lower.contains("loopback")
        || lower.contains("zerotier")
        || lower.contains("hamachi")
        || (v4.octets()[0] == 192 && v4.octets()[1] == 168 && v4.octets()[2] == 56);
    if primary == Some(ip_str.as_str()) && !is_virtual {
        return 0;
    }
    if is_virtual {
        return 9;
    }
    let oct = v4.octets();
    if oct[0] == 192 && oct[1] == 168 {
        1
    } else if oct[0] == 10 {
        2
    } else if oct[0] == 172 && (16..=31).contains(&oct[1]) {
        4
    } else if oct[0] == 100 && (64..=127).contains(&oct[1]) {
        // Tailscale CGNAT range — useful fallback after physical LAN
        5
    } else {
        6
    }
}

fn platform_enum(name: &str) -> i32 {
    match name {
        "windows" => v1::Platform::Windows as i32,
        "macos" => v1::Platform::Macos as i32,
        "linux" => v1::Platform::Linux as i32,
        _ => v1::Platform::Unknown as i32,
    }
}

fn platform_label(val: i32) -> &'static str {
    match v1::Platform::try_from(val).unwrap_or(v1::Platform::Unknown) {
        v1::Platform::Windows => "windows",
        v1::Platform::Android => "android",
        v1::Platform::Macos => "macos",
        v1::Platform::Ios => "ios",
        v1::Platform::Linux => "linux",
        v1::Platform::Web => "web",
        v1::Platform::Unknown => "unknown",
    }
}

fn transport_label(val: i32) -> &'static str {
    match v1::TransportKind::try_from(val).unwrap_or(v1::TransportKind::TransportUnknown) {
        v1::TransportKind::TransportUsbAdb => "USB ADB",
        v1::TransportKind::TransportLan => "LAN Wi-Fi/Ethernet",
        v1::TransportKind::TransportVpn => "VPN Subnet",
        v1::TransportKind::TransportUnknown => "Connected",
    }
}

fn url_encode_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push('%');
                out.push_str(&format!("{b:02X}"));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn loopback_tls_pairing_and_usb_resume() {
        let dir_server = std::env::temp_dir().join(format!("bd_srv_{}", Uuid::new_v4()));
        let dir_client = std::env::temp_dir().join(format!("bd_cli_{}", Uuid::new_v4()));
        let id_srv = Arc::new(IdentityManager::load_or_create_in(&dir_server, "ServerPC").unwrap());
        let id_cli = Arc::new(IdentityManager::load_or_create_in(&dir_client, "ClientPhone").unwrap());
        let diag_srv = Arc::new(DiagnosticsStore::new());
        let diag_cli = Arc::new(DiagnosticsStore::new());

        let probe = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = probe.local_addr().unwrap().port();
        drop(probe);

        let srv = Arc::new(SessionManager::new(Arc::clone(&id_srv), diag_srv, "windows", port));
        let cli = Arc::new(SessionManager::new(Arc::clone(&id_cli), diag_cli, "android", port + 1));

        let bound_port = srv.bind_listener_sync().expect("bind listener");
        let pair = srv.generate_pairing_qr().unwrap();
        assert_eq!(pair.port, bound_port);
        Arc::clone(&srv).start_listener();
        tokio::time::sleep(Duration::from_millis(80)).await;

        cli.connect_outbound(
            "127.0.0.1",
            bound_port,
            Some(pair.fingerprint.clone()),
            pair.pin.clone(),
            v1::TransportKind::TransportLan as i32,
        )
        .await
        .expect("initial pairing over TLS 1.3 succeeds");

        tokio::time::sleep(Duration::from_millis(120)).await;
        let snap1 = srv.snapshot();
        assert!(snap1.connected);
        assert_eq!(snap1.transport, "LAN Wi-Fi/Ethernet");

        cli.connect_outbound(
            "127.0.0.1",
            bound_port,
            Some(pair.fingerprint),
            String::new(),
            v1::TransportKind::TransportUsbAdb as i32,
        )
        .await
        .expect("USB resume without secret succeeds via pinned TLS cert");

        tokio::time::sleep(Duration::from_millis(120)).await;
        let snap2 = srv.snapshot();
        assert!(snap2.connected);
        assert_eq!(snap2.transport, "USB ADB");
        assert_eq!(snap1.session_id, snap2.session_id);

        let _ = std::fs::remove_dir_all(&dir_server);
        let _ = std::fs::remove_dir_all(&dir_client);
    }

    #[test]
    fn transfer_complete_stays_in_bulk_lane() {
        let complete = Some(v1::envelope::Payload::TransferComplete(v1::TransferComplete {
            transfer_id: "t1".into(),
            ok: true,
            sha256_hex: String::new(),
            error: String::new(),
        }));
        let chunk = Some(v1::envelope::Payload::TransferChunk(v1::TransferChunk {
            transfer_id: "t1".into(),
            offset: 0,
            data: vec![1, 2, 3],
        }));
        assert_eq!(QosSenders::classify_channel(&complete), CHANNEL_BULK);
        assert_eq!(QosSenders::classify_channel(&chunk), CHANNEL_BULK);
    }
}
