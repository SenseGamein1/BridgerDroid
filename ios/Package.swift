// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BirdgerDroidiOS",
    platforms: [.iOS(.v16)],
    products: [.library(name: "BirdgerDroidiOS", targets: ["BirdgerDroidiOS"])],
    targets: [.target(name: "BirdgerDroidiOS", path: "Sources")]
)
