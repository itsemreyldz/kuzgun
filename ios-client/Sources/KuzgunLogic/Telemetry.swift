import Foundation

public enum Telemetry {
    /// Stable 5-digit node number from a seed (FNV-1a over UTF-16 units; mirrors shared-ui/src/lib/telemetry.ts). Not a secret.
    public static func nodeId(_ seed: String) -> String {
        var h: UInt32 = 0x811c9dc5
        for unit in seed.utf16 {
            h ^= UInt32(unit)
            h = h &* 0x01000193
        }
        let n = String(h % 100_000)
        return String(repeating: "0", count: max(0, 5 - n.count)) + n
    }
}
