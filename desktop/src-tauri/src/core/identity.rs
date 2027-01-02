use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rcgen::{CertificateParams, DistinguishedName, KeyPair, PKCS_ECDSA_P256_SHA256};
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::crypto::ring;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, ServerName, UnixTime};
use rustls::server::danger::{ClientCertVerified, ClientCertVerifier};
use rustls::{DigitallySignedStruct, DistinguishedName as RustlsDn, Error as RustlsError, SignatureScheme};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;
use x509_parser::prelude::FromDer;

use super::config::app_data_dir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredIdentity {
    pub device_id: String,
    pub device_name: String,
    pub cert_der_b64: String,
    pub key_pkcs8_b64: String,
    pub spki_sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrustedPeer {
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    pub cert_spki_sha256: String,
    pub paired_at: String,
}

type PendingPairState = (String, String, i64, u32); // (secret, 6-digit pin, expires_unix, failed_attempts)

pub struct IdentityManager {
    pub device_id: String,
    pub device_name: String,
    pub spki_sha256: String,
    pub cert_der: CertificateDer<'static>,
    pub key_der_bytes: Vec<u8>,
    peers_path: PathBuf,
    peers: Arc<Mutex<HashMap<String, TrustedPeer>>>,
    pending_pair_secret: Arc<Mutex<Option<PendingPairState>>>,
}

fn ct_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let max_len = ab.len().max(bb.len());
    let mut diff = ab.len() ^ bb.len();
    for i in 0..max_len {
        let x = ab.get(i).copied().unwrap_or(0);
        let y = bb.get(i).copied().unwrap_or(0);
        diff |= (x ^ y) as usize;
    }
    diff == 0
}

impl IdentityManager {
    pub fn load_or_create(hostname: &str) -> Result<Self, String> {
        let dir = app_data_dir();
        Self::load_or_create_in(&dir, hostname)
    }

    pub fn load_or_create_in(dir: &Path, hostname: &str) -> Result<Self, String> {
        let id_path = dir.join("identity.json");
        let peers_path = dir.join("trusted_peers.json");

        let stored = if id_path.exists() {
            let raw = fs::read_to_string(&id_path).map_err(|e| format!("read identity: {e}"))?;
            serde_json::from_str::<StoredIdentity>(&raw)
                .map_err(|e| format!("parse identity: {e}"))?
        } else {
            let device_id = Uuid::new_v4().to_string();
            let key_pair = KeyPair::generate_for(&PKCS_ECDSA_P256_SHA256)
                .map_err(|e| format!("ecdsa p256 keygen: {e}"))?;
            let mut params = CertificateParams::new(vec![
                "bridgerdroid.local".to_string(),
                "localhost".to_string(),
                device_id.clone(),
            ])
            .map_err(|e| format!("cert params: {e}"))?;
            let mut dn = DistinguishedName::new();
            dn.push(rcgen::DnType::CommonName, format!("BridgerDroid-{device_id}"));
            params.distinguished_name = dn;
            let cert = params
                .self_signed(&key_pair)
                .map_err(|e| format!("self_signed cert: {e}"))?;

            let cert_der = cert.der().to_vec();
            let key_pkcs8 = key_pair.serialize_der();
            let spki_sha256 = spki_fingerprint_sha256(&cert_der)?;

            let s = StoredIdentity {
                device_id,
                device_name: hostname.to_string(),
                cert_der_b64: base64_encode(&cert_der),
                key_pkcs8_b64: base64_encode(&key_pkcs8),
                spki_sha256,
            };
            let json = serde_json::to_string_pretty(&s).map_err(|e| format!("serialize id: {e}"))?;
            super::config::atomic_write_string(&id_path, &json)
                .map_err(|e| format!("write identity: {e}"))?;
            s
        };

        let cert_bytes = base64_decode(&stored.cert_der_b64)?;
        let key_bytes = base64_decode(&stored.key_pkcs8_b64)?;

        let peers_map: HashMap<String, TrustedPeer> = super::config::read_string_with_bak(&peers_path)
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();

        Ok(Self {
            device_id: stored.device_id,
            device_name: stored.device_name,
            spki_sha256: stored.spki_sha256,
            cert_der: CertificateDer::from(cert_bytes),
            key_der_bytes: key_bytes,
            peers_path,
            peers: Arc::new(Mutex::new(peers_map)),
            pending_pair_secret: Arc::new(Mutex::new(None)),
        })
    }

    pub fn start_pairing_window(&self) -> (String, String, i64) {
        let secret = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        // Deterministic 6-digit numeric PIN derived from random UUID bytes
        let raw = Uuid::new_v4();
        let num = u32::from_be_bytes([raw.as_bytes()[0], raw.as_bytes()[1], raw.as_bytes()[2], raw.as_bytes()[3]]) % 1_000_000;
        let pin = format!("{num:06}");
        let exp = chrono::Utc::now().timestamp() + 300;
        *self.pending_pair_secret.lock().expect("pair lock") = Some((secret.clone(), pin.clone(), exp, 0));
        (secret, pin, exp)
    }

    pub fn current_pairing_window(&self) -> Option<(String, String, i64)> {
        let guard = self.pending_pair_secret.lock().expect("pair lock");
        if let Some((sec, pin, exp, fails)) = guard.as_ref() {
            if chrono::Utc::now().timestamp() <= *exp && *fails < 5 {
                return Some((sec.clone(), pin.clone(), *exp));
            }
        }
        None
    }

    pub fn verify_pair_secret_or_pin(&self, token: &str) -> bool {
        let mut guard = self.pending_pair_secret.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((sec, pin, exp, fails)) = guard.as_mut() {
            if chrono::Utc::now().timestamp() > *exp || *fails >= 5 {
                *guard = None;
                return false;
            }
            let sec_match = ct_eq(token, sec.as_str());
            let pin_match = ct_eq(token, pin.as_str());
            if !token.is_empty() && (sec_match || pin_match) {
                // Single-use pairing token reset on success so replay is blocked
                *guard = None;
                return true;
            }
            *fails += 1;
            if *fails >= 5 {
                // Lock out pairing window after 5 wrong PIN guesses to prevent LAN brute-forcing
                *guard = None;
            }
        }
        false
    }

    pub fn trust_peer(&self, peer: TrustedPeer) -> Result<(), String> {
        let mut guard = self.peers.lock().expect("peers lock");
        guard.insert(peer.device_id.clone(), peer);
        let json = serde_json::to_string_pretty(&*guard)
            .map_err(|e| format!("serialize peers: {e}"))?;
        super::config::atomic_write_string(&self.peers_path, &json)
            .map_err(|e| format!("write peers: {e}"))?;
        Ok(())
    }

    pub fn remove_peer(&self, device_id: &str) -> Result<(), String> {
        let mut guard = self.peers.lock().expect("peers lock");
        guard.remove(device_id);
        let json = serde_json::to_string_pretty(&*guard)
            .map_err(|e| format!("serialize peers: {e}"))?;
        super::config::atomic_write_string(&self.peers_path, &json)
            .map_err(|e| format!("write peers: {e}"))?;
        Ok(())
    }

    pub fn list_peers(&self) -> Vec<TrustedPeer> {
        self.peers
            .lock()
            .expect("peers lock")
            .values()
            .cloned()
            .collect()
    }

    pub fn is_trusted_fingerprint(&self, device_id: &str, fp: &str) -> bool {
        self.peers
            .lock()
            .expect("peers lock")
            .get(device_id)
            .map(|p| p.cert_spki_sha256.eq_ignore_ascii_case(fp))
            .unwrap_or(false)
    }

    #[allow(deprecated)]
    pub fn server_tls_config(&self) -> Result<Arc<rustls::ServerConfig>, String> {
        let provider = Arc::new(ring::default_provider());
        let verifier = Arc::new(AnyCertSignatureVerifier {
            provider: provider.clone(),
        });
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(self.key_der_bytes.clone()));
        let cfg = rustls::ServerConfig::builder_with_provider(provider)
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|e| format!("tls13 server builder: {e}"))?
            .with_client_cert_verifier(verifier)
            .with_single_cert(vec![self.cert_der.clone()], key)
            .map_err(|e| format!("server cert: {e}"))?;
        Ok(Arc::new(cfg))
    }

    #[allow(deprecated)]
    pub fn client_tls_config(&self, expected_fp: Option<String>) -> Result<Arc<rustls::ClientConfig>, String> {
        let provider = Arc::new(ring::default_provider());
        let verifier = Arc::new(PinnedServerVerifier {
            provider: provider.clone(),
            expected_fp,
        });
        let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(self.key_der_bytes.clone()));
        let cfg = rustls::ClientConfig::builder_with_provider(provider)
            .with_protocol_versions(&[&rustls::version::TLS13])
            .map_err(|e| format!("tls13 client builder: {e}"))?
            .dangerous()
            .with_custom_certificate_verifier(verifier)
            .with_client_auth_cert(vec![self.cert_der.clone()], key)
            .map_err(|e| format!("client auth cert: {e}"))?;
        Ok(Arc::new(cfg))
    }
}

pub fn spki_fingerprint_sha256(cert_der: &[u8]) -> Result<String, String> {
    let (_, cert) = x509_parser::prelude::X509Certificate::from_der(cert_der)
        .map_err(|e| format!("parse x509: {e}"))?;
    let mut hasher = Sha256::new();
    hasher.update(cert.public_key().raw);
    Ok(hex::encode(hasher.finalize()))
}

fn base64_encode(data: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(data)
}

fn base64_decode(s: &str) -> Result<Vec<u8>, String> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD
        .decode(s)
        .map_err(|e| format!("base64 decode: {e}"))
}

/// Verifies TLS 1.3 handshake signatures for self-signed client certificates;
/// application layer Hello checks pinned SPKI SHA-256 or active pairing secret.
#[derive(Debug)]
struct AnyCertSignatureVerifier {
    provider: Arc<rustls::crypto::CryptoProvider>,
}

impl ClientCertVerifier for AnyCertSignatureVerifier {
    fn root_hint_subjects(&self) -> &[RustlsDn] {
        &[]
    }

    fn verify_client_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _now: UnixTime,
    ) -> Result<ClientCertVerified, RustlsError> {
        Ok(ClientCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider
            .signature_verification_algorithms
            .supported_schemes()
    }
}

#[derive(Debug)]
struct PinnedServerVerifier {
    provider: Arc<rustls::crypto::CryptoProvider>,
    expected_fp: Option<String>,
}

impl ServerCertVerifier for PinnedServerVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
        if let Some(expected) = &self.expected_fp {
            let actual = spki_fingerprint_sha256(end_entity.as_ref())
                .map_err(RustlsError::General)?;
            if !ct_eq(&actual.to_ascii_lowercase(), &expected.to_ascii_lowercase()) {
                return Err(RustlsError::General(format!(
                    "SPKI fingerprint mismatch: expected {expected}, got {actual}"
                )));
            }
            return Ok(ServerCertVerified::assertion());
        }
        // Fail closed when no pinned SPKI fingerprint was provided (prevent MITM pairing/resume).
        Err(RustlsError::General(
            "Missing expected server SPKI fingerprint — refusing unpinned TLS connection".to_string(),
        ))
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls12_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        rustls::crypto::verify_tls13_signature(
            message,
            cert,
            dss,
            &self.provider.signature_verification_algorithms,
        )
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.provider
            .signature_verification_algorithms
            .supported_schemes()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_and_reloads_ecdsa_p256_identity() {
        let dir = std::env::temp_dir().join(format!("bd_id_test_{}", Uuid::new_v4()));
        let id1 = IdentityManager::load_or_create_in(&dir, "TestPC").expect("create id");
        let id2 = IdentityManager::load_or_create_in(&dir, "TestPC").expect("reload id");
        assert_eq!(id1.device_id, id2.device_id);
        assert_eq!(id1.spki_sha256, id2.spki_sha256);
        assert_eq!(id1.spki_sha256.len(), 64);

        let (sec, pin, _) = id1.start_pairing_window();
        assert_eq!(pin.len(), 6);
        assert!(id1.verify_pair_secret_or_pin(&sec));
        // Single-use token invalidated after successful match
        assert!(!id1.verify_pair_secret_or_pin(&pin));
        let (_, pin2, _) = id1.start_pairing_window();
        for _ in 0..5 {
            assert!(!id1.verify_pair_secret_or_pin("000000"));
        }
        // Locked out after 5 wrong guesses even with the real PIN
        assert!(!id1.verify_pair_secret_or_pin(&pin2));

        let _ = fs::remove_dir_all(&dir);
    }
}
