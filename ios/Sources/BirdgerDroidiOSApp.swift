import SwiftUI

/// Tier 2 Community Preview — Open in Xcode 15+ to build for iPhone/iPad.
/// For zero-install iOS file/photo/text sharing right now, use BirdgerDroid Web ShareDrop.
@main
struct BirdgerDroidiOSApp: App {
    @StateObject private var client = BirdgerDroidBridgeClient()

    var body: some Scene {
        WindowGroup {
            NavigationStack {
                List {
                    Section("Discovered PCs (Bonjour _birdgerdroid._tcp)") {
                        if client.discoveredPCs.isEmpty {
                            Text("Searching local network...").foregroundStyle(.secondary)
                        } else {
                            ForEach(client.discoveredPCs, id: \.self) { Text($0) }
                        }
                    }
                    Section("Community Preview") {
                        Text("This SwiftUI scaffold tracks PROTOCOL.md v1. For instant zero-install sharing from Safari, scan the ShareDrop QR code on BirdgerDroid Desktop.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .navigationTitle("BirdgerDroid")
                .onAppear { client.startDiscovery() }
                .onDisappear { client.stopDiscovery() }
            }
        }
    }
}
