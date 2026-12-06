package com.kuzgun.browser.model

/** Stable 5-digit node number from a seed (FNV-1a; mirrors shared-ui/src/lib/telemetry.ts). Not a secret. */
object Telemetry {
    fun nodeId(seed: String): String {
        var h = 0x811c9dc5L
        for (ch in seed) {
            h = h xor ch.code.toLong()
            h = (h * 0x01000193L) and 0xFFFFFFFFL
        }
        return (h % 100000).toString().padStart(5, '0')
    }
}
