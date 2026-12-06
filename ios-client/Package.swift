// swift-tools-version:5.9
import PackageDescription

// Pure-Swift logic shared by the iOS app (address bar rules, ring geometry, vault JSON models).
// Foundation only, so `swift test` runs on macOS/Linux without the Rust core or an iOS simulator.
let package = Package(
    name: "KuzgunLogic",
    platforms: [.iOS(.v17), .macOS(.v13)],
    products: [.library(name: "KuzgunLogic", targets: ["KuzgunLogic"])],
    targets: [
        .target(name: "KuzgunLogic", path: "Sources/KuzgunLogic"),
        .testTarget(name: "KuzgunLogicTests", dependencies: ["KuzgunLogic"], path: "Tests/KuzgunLogicTests"),
    ]
)
