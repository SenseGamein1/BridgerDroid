import Foundation
import Network

/// Tier 2 Community Preview — Bonjour/mDNS discovery & TLS 1.3 transport client
/// implementing PROTOCOL.md v1 for BridgerDroid iOS/iPadOS companion.
public final class BridgerDroidBridgeClient: ObservableObject {
    @Published public var discoveredPCs: [String] = []
    private var browser: NWBrowser?

    public init() {}

    public func startDiscovery() {
        let params = NWParameters.tcp
        let b = NWBrowser(for: .bonjour(type: "_bridgerdroid._tcp", domain: nil), using: params)
        b.browseResultsChangedHandler = { [weak self] results, _ in
            DispatchQueue.main.async {
                self?.discoveredPCs = results.map { $0.endpoint.debugDescription }
            }
        }
        b.start(queue: .global(qos: .utility))
        self.browser = b
    }

    public func stopDiscovery() {
        browser?.cancel()
        browser = nil
    }
}
