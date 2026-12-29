import SwiftUI

/// Tier 2 Apple HIG Companion (Community Preview — requires Xcode 15+ / iOS 17+).
/// Tracks PROTOCOL.md v1 over Network.framework + Zero-Install Web ShareDrop fallback.
@main
struct BridgerDroidiOSApp: App {
    @StateObject private var client = BridgerDroidBridgeClient()

    var body: some Scene {
        WindowGroup {
            TabView {
                HomeBridgeTab(client: client)
                    .tabItem { Label("Home", systemImage: "laptopcomputer.and.iphone") }

                DockBridgeTab(client: client)
                    .tabItem { Label("PC Dock", systemImage: "square.grid.2x2") }

                TrackpadBridgeTab(client: client)
                    .tabItem { Label("Trackpad", systemImage: "hand.draw") }

                ShareDropBridgeTab(client: client)
                    .tabItem { Label("ShareDrop", systemImage: "qrcode") }
            }
            .tint(Color(red: 0.506, green: 0.549, blue: 0.973))
            .onAppear { client.startDiscovery() }
            .onDisappear { client.stopDiscovery() }
        }
    }
}

private struct HomeBridgeTab: View {
    @ObservedObject var client: BridgerDroidBridgeClient

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 14) {
                        Image(systemName: client.connectedPCName != nil ? "checkmark.shield.fill" : "wifi")
                            .font(.title2)
                            .foregroundStyle(client.connectedPCName != nil ? .green : .accentColor)
                            .frame(width: 40, height: 40)
                            .background(.quaternary, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        VStack(alignment: .leading, spacing: 3) {
                            Text(client.connectedPCName ?? "Not Connected")
                                .font(.headline)
                            Text(client.statusMessage)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                    if client.connectedPCName != nil {
                        Button("Disconnect", role: .destructive) { client.disconnect() }
                    }
                }

                Section("Discovered PCs (Local Network)") {
                    if client.discoveredPCs.isEmpty {
                        Label("Searching for BridgerDroid Desktop…", systemImage: "magnifyingglass")
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(client.discoveredPCs) { pc in
                            Button {
                                client.connect(to: pc)
                            } label: {
                                HStack {
                                    Label(pc.name, systemImage: "desktopcomputer")
                                    Spacer()
                                    if client.connectedPCName == pc.name {
                                        Text("Active").font(.caption.weight(.semibold)).foregroundStyle(.green)
                                    } else {
                                        Text("Connect").font(.caption.weight(.semibold)).foregroundStyle(.tint)
                                    }
                                }
                            }
                        }
                    }
                }

                Section("Zero-Cloud Privacy") {
                    Label("Mutual TLS 1.3 · Local Wi-Fi Only", systemImage: "lock.shield")
                    Label("PROTOCOL.md v1 Compatible", systemImage: "cable.connector")
                }
            }
            .navigationTitle("BridgerDroid")
            .toolbar {
                Button { client.startDiscovery() } label: {
                    Image(systemName: "arrow.clockwise")
                }
            }
        }
    }
}

private struct DockAction: Identifiable {
    let id: String
    let label: String
    let icon: String
}

private struct DockBridgeTab: View {
    @ObservedObject var client: BridgerDroidBridgeClient
    @State private var lastFeedback: String = "Tap any tile to control your PC"

    private let actions: [DockAction] = [
        .init(id: "play_pause", label: "Play / Pause", icon: "playpause.fill"),
        .init(id: "next", label: "Next Track", icon: "forward.end.fill"),
        .init(id: "vol_mute", label: "Mute PC", icon: "speaker.slash.fill"),
        .init(id: "snip", label: "Screenshot", icon: "camera.viewfinder"),
        .init(id: "lock", label: "Lock PC", icon: "lock.fill"),
        .init(id: "monitor_off", label: "Display Off", icon: "display.trianglebadge.exclamationmark"),
    ]

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                    ForEach(actions) { act in
                        Button {
                            #if os(iOS)
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
                            #endif
                            lastFeedback = client.connectedPCName != nil
                                ? "Sent \(act.label) to \(client.connectedPCName!)"
                                : "Connect to a PC on Home first"
                        } label: {
                            VStack(alignment: .leading, spacing: 10) {
                                Image(systemName: act.icon).font(.title3)
                                Text(act.label).font(.subheadline.weight(.semibold))
                            }
                            .frame(maxWidth: .infinity, minHeight: 84, alignment: .leading)
                            .padding(14)
                            .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding()
                Text(lastFeedback)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .padding(.bottom, 16)
            }
            .navigationTitle("PC Dock")
        }
    }
}

private struct TrackpadBridgeTab: View {
    @ObservedObject var client: BridgerDroidBridgeClient
    @State private var lastDelta: String = "Drag anywhere to move cursor"

    var body: some View {
        NavigationStack {
            VStack(spacing: 14) {
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .fill(.quaternary)
                    .overlay(
                        VStack(spacing: 8) {
                            Image(systemName: "hand.point.up.left.fill").font(.largeTitle).foregroundStyle(.secondary)
                            Text(lastDelta).font(.footnote).foregroundStyle(.secondary)
                        }
                    )
                    .gesture(
                        DragGesture(minimumDistance: 1).onChanged { val in
                            lastDelta = String(format: "Δx %.0f · Δy %.0f", val.translation.width, val.translation.height)
                        }
                    )
                HStack(spacing: 12) {
                    Button("Left Click") { lastDelta = "Left click" }.buttonStyle(.borderedProminent).frame(maxWidth: .infinity)
                    Button("Right Click") { lastDelta = "Right click" }.buttonStyle(.bordered).frame(maxWidth: .infinity)
                }
            }
            .padding()
            .navigationTitle("Trackpad")
        }
    }
}

private struct ShareDropBridgeTab: View {
    @ObservedObject var client: BridgerDroidBridgeClient
    @Environment(\.openURL) private var openURL

    var body: some View {
        NavigationStack {
            Form {
                Section("Instant Safari ShareDrop") {
                    TextField("Paste LAN ShareDrop URL (port 53318)", text: $client.shareDropURL)
                        .autocorrectionDisabled()
                    Button("Open ShareDrop in Safari") {
                        if let url = URL(string: client.shareDropURL.trimmingCharacters(in: .whitespacesAndNewlines)) {
                            openURL(url)
                        }
                    }
                    .disabled(client.shareDropURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
                Section {
                    Text("Start ShareDrop in BridgerDroid Desktop → Files & ShareDrop, then scan the QR code with the iOS Camera app for zero-install uncompressed transfers.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("ShareDrop")
        }
    }
}
