use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tokio::net::UdpSocket;
use tokio::time::{sleep, Duration};

use super::diagnostics::DiagnosticsStore;
use super::identity::IdentityManager;

pub const MDNS_SERVICE_TYPE: &str = "_bridgerdroid._tcp.local.";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredPeer {
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    pub ip: String,
    pub port: u16,
    pub fp: String,
    pub last_seen_unix: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct UdpBeacon {
    v: u32,
    device_id: String,
    device_name: String,
    platform: String,
    port: u16,
    fp: String,
}

type MdnsContext = (ServiceDaemon, Arc<IdentityManager>, &'static str, u16);

pub struct DiscoveryManager {
    peers: Arc<Mutex<HashMap<String, DiscoveredPeer>>>,
    diag: Arc<DiagnosticsStore>,
    reannounce: Arc<tokio::sync::Notify>,
    mdns_ctx: Arc<Mutex<Option<MdnsContext>>>,
}

impl DiscoveryManager {
    pub fn new(diag: Arc<DiagnosticsStore>) -> Self {
        Self {
            peers: Arc::new(Mutex::new(HashMap::new())),
            diag,
            reannounce: Arc::new(tokio::sync::Notify::new()),
            mdns_ctx: Arc::new(Mutex::new(None)),
        }
    }

    pub fn reannounce_now(&self) {
        self.reannounce.notify_one();
        let ctx = self.mdns_ctx.lock().expect("mdns ctx lock").clone();
        if let Some((mdns, id, plat, port)) = ctx {
            let local_ip = local_ip_address::local_ip()
                .map(|ip| ip.to_string())
                .unwrap_or_else(|_| "127.0.0.1".to_string());
            let host_label = format!("{}.local.", id.device_id);
            let props = [
                ("id", id.device_id.as_str()),
                ("name", id.device_name.as_str()),
                ("platform", plat),
                ("fp", id.spki_sha256.as_str()),
                ("v", "1"),
            ];
            if let Ok(info) = ServiceInfo::new(
                MDNS_SERVICE_TYPE,
                &id.device_name,
                &host_label,
                &local_ip,
                port,
                &props[..],
            ) {
                let _ = mdns.register(info);
                self.diag.info("Discovery", format!("Re-announced mDNS after resume on {local_ip}:{port}"));
            }
        }
    }

    pub fn list_discovered(&self) -> Vec<DiscoveredPeer> {
        let now = chrono::Utc::now().timestamp();
        let mut guard = self.peers.lock().expect("discovery lock");
        guard.retain(|_, p| now - p.last_seen_unix <= 30);
        guard.values().cloned().collect()
    }

    pub fn start(
        self: Arc<Self>,
        identity: Arc<IdentityManager>,
        platform_name: &'static str,
        port: u16,
    ) {
        // 1. mDNS Advertiser + Browser
        let self_mdns = Arc::clone(&self);
        let id_mdns = Arc::clone(&identity);
        std::thread::spawn(move || {
            match ServiceDaemon::new() {
                Ok(mdns) => {
                    *self_mdns.mdns_ctx.lock().expect("mdns ctx lock") = Some((
                        mdns.clone(),
                        Arc::clone(&id_mdns),
                        platform_name,
                        port,
                    ));
                    let local_ip = local_ip_address::local_ip()
                        .map(|ip| ip.to_string())
                        .unwrap_or_else(|_| "127.0.0.1".to_string());
                    let host_label = format!("{}.local.", id_mdns.device_id);
                    let props = [
                        ("id", id_mdns.device_id.as_str()),
                        ("name", id_mdns.device_name.as_str()),
                        ("platform", platform_name),
                        ("fp", id_mdns.spki_sha256.as_str()),
                        ("v", "1"),
                    ];
                    if let Ok(info) = ServiceInfo::new(
                        MDNS_SERVICE_TYPE,
                        &id_mdns.device_name,
                        &host_label,
                        &local_ip,
                        port,
                        &props[..],
                    ) {
                        if let Err(e) = mdns.register(info) {
                            self_mdns.diag.warn("Discovery", format!("mDNS register failed: {e}"));
                        } else {
                            self_mdns.diag.info("Discovery", format!("mDNS advertising {MDNS_SERVICE_TYPE} on {local_ip}:{port}"));
                        }
                    }

                    if let Ok(rx) = mdns.browse(MDNS_SERVICE_TYPE) {
                        while let Ok(ev) = rx.recv() {
                            if let ServiceEvent::ServiceResolved(info) = ev {
                                let dev_id = info.get_property_val_str("id").unwrap_or_default().to_string();
                                if dev_id.is_empty() || dev_id == id_mdns.device_id {
                                    continue;
                                }
                                let dev_name = info.get_property_val_str("name").unwrap_or(info.get_fullname()).to_string();
                                let plat = info.get_property_val_str("platform").unwrap_or("unknown").to_string();
                                let fp = info.get_property_val_str("fp").unwrap_or_default().to_string();
                                if let Some(ip) = info.get_addresses_v4().into_iter().next() {
                                    self_mdns.upsert(DiscoveredPeer {
                                        device_id: dev_id,
                                        device_name: dev_name,
                                        platform: plat,
                                        ip: ip.to_string(),
                                        port: info.get_port(),
                                        fp,
                                        last_seen_unix: chrono::Utc::now().timestamp(),
                                    });
                                }
                            }
                        }
                    }
                }
                Err(e) => {
                    self_mdns.diag.warn("Discovery", format!("mDNS daemon unavailable: {e}"));
                }
            }
        });

        // 2. UDP Broadcast Fallback Beacon + Listener
        let self_udp = Arc::clone(&self);
        tokio::spawn(async move {
            let bind_addr = format!("0.0.0.0:{port}");
            let Ok(sock) = UdpSocket::bind(&bind_addr).await else {
                self_udp.diag.warn("Discovery", format!("UDP discovery bind on {bind_addr} failed (port in use or blocked)"));
                return;
            };
            let _ = sock.set_broadcast(true);
            let sock = Arc::new(sock);

            // Receiver task
            let recv_sock = Arc::clone(&sock);
            let recv_mgr = Arc::clone(&self_udp);
            let own_id = identity.device_id.clone();
            tokio::spawn(async move {
                let mut buf = [0u8; 2048];
                while let Ok((n, src)) = recv_sock.recv_from(&mut buf).await {
                    if let Ok(beacon) = serde_json::from_slice::<UdpBeacon>(&buf[..n]) {
                        if beacon.device_id == own_id || beacon.device_id.is_empty() {
                            continue;
                        }
                        recv_mgr.upsert(DiscoveredPeer {
                            device_id: beacon.device_id,
                            device_name: beacon.device_name,
                            platform: beacon.platform,
                            ip: src.ip().to_string(),
                            port: beacon.port,
                            fp: beacon.fp,
                            last_seen_unix: chrono::Utc::now().timestamp(),
                        });
                    }
                }
            });

            // Periodic broadcast beacon (every 4s)
            let beacon_bytes = serde_json::to_vec(&UdpBeacon {
                v: 1,
                device_id: identity.device_id.clone(),
                device_name: identity.device_name.clone(),
                platform: platform_name.to_string(),
                port,
                fp: identity.spki_sha256.clone(),
            })
            .unwrap_or_default();

            let reannounce = Arc::clone(&self_udp.reannounce);
            loop {
                // Rescan interfaces every cycle so newly attached USB Direct (RNDIS/NCM) or switched Wi-Fi adapters are discovered immediately
                let mut targets: Vec<SocketAddr> = vec![format!("255.255.255.255:{port}").parse().unwrap()];
                if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
                    for (_, ip) in ifaces {
                        if let std::net::IpAddr::V4(v4) = ip {
                            if !v4.is_loopback() && !v4.is_link_local() {
                                let oct = v4.octets();
                                let directed = format!("{}.{}.{}.255:{port}", oct[0], oct[1], oct[2]);
                                if let Ok(addr) = directed.parse::<SocketAddr>() {
                                    if !targets.contains(&addr) {
                                        targets.push(addr);
                                    }
                                }
                            }
                        }
                    }
                }
                for addr in &targets {
                    let _ = sock.send_to(&beacon_bytes, addr).await;
                }
                tokio::select! {
                    _ = sleep(Duration::from_secs(3)) => {}
                    _ = reannounce.notified() => {}
                }
            }
        });
    }

    fn upsert(&self, peer: DiscoveredPeer) {
        let now = chrono::Utc::now().timestamp();
        let mut guard = self.peers.lock().unwrap_or_else(|e| e.into_inner());
        guard.retain(|_, p| now - p.last_seen_unix <= 30);
        if guard.len() >= 128 && !guard.contains_key(&peer.device_id) {
            return;
        }
        guard.insert(peer.device_id.clone(), peer);
    }
}
