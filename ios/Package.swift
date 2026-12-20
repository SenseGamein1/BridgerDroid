// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BridgerDroidiOS",
    platforms: [.iOS(.v16)],
    products: [.library(name: "BridgerDroidiOS", targets: ["BridgerDroidiOS"])],
    targets: [.target(name: "BridgerDroidiOS", path: "Sources")]
)
