import Foundation
import Network
import CryptoKit

/// Tier 2 Community Companion — Bonjour discovery & PROTOCOL.md v1 TLS 1.3 client for iOS / iPadOS.
public struct DiscoveredPC: Identifiable, Hashable {
    public let id: String
    public let name: String
    public let endpoint: NWEndpoint

    public init(name: String, endpoint: NWEndpoint) {
        self.id = name
        self.name = name
        self.endpoint = endpoint
    }
}

public final class BridgerDroidBridgeClient: ObservableObject {
    @Published public var discoveredPCs: [DiscoveredPC] = []
    @Published public var connectedPCName: String? = nil
    @Published public var statusMessage: String = "Searching local network…"
    @Published public var shareDropURL: String = ""

    private var browser: NWBrowser?
    private var connection: NWConnection?

    public init() {}

    public func startDiscovery() {
        stopDiscovery()
        statusMessage = "Listening for _bridgerdroid._tcp…"
        let params = NWParameters.tcp
        params.includePeerToPeer = true
        let b = NWBrowser(for: .bonjour(type: "_bridgerdroid._tcp", domain: nil), using: params)
        b.browseResultsChangedHandler = { [weak self] results, _ in
            let list: [DiscoveredPC] = results.compactMap { res in
                if case let .service(name, _, _, _) = res.endpoint {
                    return DiscoveredPC(name: name, endpoint: res.endpoint)
                }
                return nil
            }.sorted { $0.name < $1.name }
            DispatchQueue.main.async {
                self?.discoveredPCs = list
                if self?.connectedPCName == nil {
                    self?.statusMessage = list.isEmpty ? "Open BridgerDroid on Windows or Mac on the same Wi-Fi." : "Found \(list.count) PC(s) on local network"
                }
            }
        }
        b.start(queue: .global(qos: .utility))
        self.browser = b
    }

    public func stopDiscovery() {
        browser?.cancel()
        browser = nil
    }

    public func connect(to pc: DiscoveredPC, expectedSPKISha256: String? = nil) {
        disconnect()
        let tls = NWProtocolTLS.Options()
        sec_protocol_options_set_min_tls_protocol_version(tls.securityProtocolOptions, .TLSv13)
        // Pin the PC's self-signed ECDSA P-256 certificate SHA-256 SPKI fingerprint (PROTOCOL.md v1).
        sec_protocol_options_set_verify_block(tls.securityProtocolOptions, { _, trust, complete in
            guard let expected = expectedSPKISha256?.lowercased(), !expected.isEmpty else {
                complete(false)
                return
            }
            let secTrust = sec_trust_copy_ref(trust).takeRetainedValue()
            guard let chain = SecTrustCopyCertificateChain(secTrust) as? [SecCertificate],
                  let leaf = chain.first,
                  let pubKey = SecCertificateCopyKey(leaf),
                  let keyData = SecKeyCopyExternalRepresentation(pubKey, nil) as Data? else {
                complete(false)
                return
            }
            let digest = SHA256.hash(data: keyData).map { String(format: "%02x", $0) }.joined()
            complete(digest == expected)
        }, DispatchQueue.global(qos: .userInitiated))
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        let params = NWParameters(tls: tls, tcp: tcp)
        let conn = NWConnection(to: pc.endpoint, using: params)
        conn.stateUpdateHandler = { [weak self] state in
            DispatchQueue.main.async {
                switch state {
                case .ready:
                    self?.connectedPCName = pc.name
                    self?.statusMessage = "TLS 1.3 link ready · \(pc.name)"
                case .failed(let err):
                    self?.connectedPCName = nil
                    self?.statusMessage = "Connection failed: \(err.localizedDescription)"
                case .cancelled:
                    self?.connectedPCName = nil
                default:
                    self?.statusMessage = "Connecting to \(pc.name)…"
                }
            }
        }
        conn.start(queue: .global(qos: .userInitiated))
        self.connection = conn
    }

    public func disconnect() {
        connection?.cancel()
        connection = nil
        connectedPCName = nil
        statusMessage = "Disconnected"
    }

    /// Encodes a PROTOCOL.md v1 8-byte frame header ("BD", version 1, channel, u32 BE length).
    public static func encodeFrame(channel: UInt8, payload: Data) -> Data {
        var out = Data(capacity: 8 + payload.count)
        out.append(0x42)
        out.append(0x44)
        out.append(0x01)
        out.append(channel & 0x03)
        var lenBE = UInt32(payload.count).bigEndian
        withUnsafeBytes(of: &lenBE) { out.append(contentsOf: $0) }
        out.append(payload)
        return out
    }

    public func sendRawControlPayload(_ payload: Data) {
        guard let conn = connection else { return }
        let frame = Self.encodeFrame(channel: 0, payload: payload)
        conn.send(content: frame, completion: .contentProcessed { _ in })
    }
}
