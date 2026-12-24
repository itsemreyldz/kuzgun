package com.kuzgun.browser.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VaultJsonTest {
    // Shape produced by core-vault's `VaultData` (snake_case keys).
    private val sample = """
        {
          "schema_version": 2,
          "settings": {
            "auto_update": true, "shield_enabled": true, "block_third_party_cookies": false,
            "fingerprint_guard": true, "ghost_decoy": "weather"
          },
          "theme": { "accent": "#4CC9FF", "ghost_accent": "#FF2A5F", "glass_opacity": 0.8 },
          "bookmarks": [ { "id": "0123456789abcdef", "title": "Örnek", "url": "https://example.com", "created_ms": 1700000000000 } ],
          "filter_serial": 42,
          "a_field_from_a_newer_core": { "x": 1 }
        }
    """.trimIndent()

    @Test fun parsesCoreJsonAndIgnoresUnknownKeys() {
        val v = VaultJson.parse(sample)
        assertEquals(2, v.schemaVersion)
        assertEquals(DecoyKind.Weather, v.settings.ghostDecoy)
        assertEquals(false, v.settings.blockThirdPartyCookies)
        assertEquals("#4CC9FF", v.theme.accent)
        assertEquals(0.8f, v.theme.glassOpacity, 0.0001f)
        assertEquals("Örnek", v.bookmarks.single().title)
        assertEquals(42L, v.filterSerial)
    }

    @Test fun missingSectionsFallBackToDefaults() {
        val v = VaultJson.parse("""{"schema_version":2}""")
        assertTrue(v.settings.autoUpdate)           // auto-update is on by default
        assertTrue(v.settings.shieldEnabled)
        assertEquals("#345FE5", v.theme.accent)
        assertEquals(Theme.DARK_ACCENT, v.theme.shownAccent)
        assertEquals("#345FE5", v.theme.copy(accentAuto = false).shownAccent)
        assertTrue(v.bookmarks.isEmpty())
    }

    @Test fun encodesWithTheKeysTheCoreExpects() {
        val s = VaultJson.encode(Settings(autoUpdate = false, ghostDecoy = DecoyKind.Weather))
        assertTrue(s, s.contains("\"auto_update\":false"))
        assertTrue(s, s.contains("\"ghost_decoy\":\"weather\""))
        val t = VaultJson.encode(Theme(glassOpacity = 0.5f))
        assertTrue(t, t.contains("\"ghost_accent\":\"#E11D48\""))
        assertTrue(t, t.contains("\"glass_opacity\":0.5"))
    }

    @Test fun savingSettingsKeepsTheDesktopOnlyChoices() {
        val v = VaultJson.parse("""{"schema_version":5,"settings":{"dpi_optimize":true,"search_cockpit":false,"extensions_enabled":true},"hardware_seed":4000000000}""")
        assertEquals(4000000000L, v.hardwareSeed)
        val s = VaultJson.encode(v.settings.copy(autoUpdate = false))
        assertTrue(s, s.contains("\"dpi_optimize\":true"))
        assertTrue(s, s.contains("\"search_cockpit\":false"))
        assertTrue(s, s.contains("\"game_mode_auto\":true"))
        assertTrue(s, s.contains("\"extensions_enabled\":true"))
    }

    @Test fun telemetryMatchesTheWebImplementation() {
        assertEquals("20331", Telemetry.nodeId("abc"))
        assertEquals("08373", Telemetry.nodeId("kuzgun"))
    }

    @Test fun telemetryNodeIdIsStableFiveDigits() {
        val a = Telemetry.nodeId("/data/user/0/com.kuzgun.browser/files")
        assertEquals(5, a.length)
        assertTrue(a.all(Char::isDigit))
        assertEquals(a, Telemetry.nodeId("/data/user/0/com.kuzgun.browser/files"))
    }
}
