import SwiftUI

/// Tier 2 Community Preview — Open in Xcode 15+ to build for iPhone/iPad.
/// For zero-install iOS file/photo/text sharing right now, use BridgerDroid Web ShareDrop.
@main
struct BridgerDroidiOSApp: App {
    @StateObject private var client = BridgerDroidBridgeClient()

    var body: some Scene {
        WindowGroup {
            NavigationStack {
                List {
                    Section("Discovered PCs (Bonjour _bridgerdroid._tcp)") {
                        if client.discoveredPCs.isEmpty {
                            Text("Searching local network...").foregroundStyle(.secondary)
                        } else {
                            ForEach(client.discoveredPCs, id: \.self) { Text($0) }
                        }
                    }
                    Section("Community Preview") {
                        Text("This SwiftUI scaffold tracks PROTOCOL.md v1. For instant zero-install sharing from Safari, scan the ShareDrop QR code on BridgerDroid Desktop.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .navigationTitle("BridgerDroid")
                .onAppear { client.startDiscovery() }
                .onDisappear { client.stopDiscovery() }
            }
        }
    }
}
