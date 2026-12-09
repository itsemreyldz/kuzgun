package com.kuzgun.browser.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InputTest {
    @Test fun blankIsRejected() {
        assertNull(Input.normalize(""))
        assertNull(Input.normalize("   "))
    }

    @Test fun bareDomainGetsHttps() {
        assertEquals("https://example.com", Input.normalize("example.com"))
        assertEquals("https://sub.example.org/path?q=1", Input.normalize("sub.example.org/path?q=1"))
    }

    @Test fun explicitHttpIsKept() {
        assertEquals("http://example.com/a", Input.normalize("http://example.com/a"))
        assertEquals("https://example.com", Input.normalize("  https://example.com  "))
    }

    @Test fun localhostAndIpUseHttp() {
        assertEquals("http://localhost:8080", Input.normalize("localhost:8080"))
        assertEquals("http://192.168.1.1", Input.normalize("192.168.1.1"))
    }

    @Test fun plainTextBecomesASearch() {
        assertEquals("https://duckduckgo.com/?q=kuzgun%20tarayici", Input.normalize("kuzgun tarayici"))
        assertEquals("https://duckduckgo.com/?q=hello", Input.normalize("hello"))
    }

    @Test fun dangerousSchemesNeverNavigate() {
        for (raw in listOf("javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "intent://x#Intent;end", "content://x")) {
            val out = Input.normalize(raw)
            assertNotNull(raw, out)
            assertTrue(raw, out!!.startsWith(Input.SEARCH_URL))
        }
    }

    @Test fun hostPortWithoutSchemeIsNotTreatedAsScheme() {
        assertEquals("https://example.com:8443/x", Input.normalize("example.com:8443/x"))
    }

    @Test fun hostAndTitle() {
        assertEquals("example.com", Input.host("https://example.com/a"))
        assertEquals("example.com", Input.titleFor("https://www.example.com/a"))
        assertEquals("not a url", Input.titleFor("not a url"))
    }

    @Test fun passwordRules() {
        assertNotNull(Input.passwordProblem("short"))
        assertNotNull(Input.passwordProblem("password1234"))
        assertNotNull(Input.passwordProblem("aaaaaaaaaaaa"))
        assertNull(Input.passwordProblem("mavi-kuzgun-gece-yarisi"))
        assertNull(Input.passwordProblem("kuzgun-kuzgun-kuzgun-kuzgun")) // long enough to override the common-word rule
    }

    @Test fun searchGoesToTheChosenEngine() {
        val brave = Input.engine("brave")
        assertEquals("https://search.brave.com/search?q=kuzgun%20tarayici", Input.normalize("kuzgun tarayici", brave.url))
        assertEquals("https://www.google.com/search?q=a%26b", Input.normalize("a&b", Input.engine("google").url))
        // An address stays an address, whatever engine is chosen.
        assertEquals("https://example.com", Input.normalize("example.com", brave.url))
        // Other schemes are searched for, never opened.
        assertTrue(Input.normalize("javascript:alert(1)", brave.url)!!.startsWith(brave.url))
    }

    @Test fun anUnknownEngineFallsBackToTheDefault() {
        assertEquals(Input.ENGINES.first().id, Input.engine("").id)
        assertEquals(Input.SEARCH_URL, Input.engine("nope").url)
        assertEquals(Input.ENGINES.size, Input.ENGINES.map { it.id }.toSet().size)
        Input.ENGINES.forEach { assertTrue(it.name, it.url.startsWith("https://") && it.url.endsWith("=")) }
    }

    @Test fun passwordLengthCountsCodePoints() {
        // 9 emoji = 9 code points (18 UTF-16 units): still too short.
        assertNotNull(Input.passwordProblem("😀😁😂🤣😃😄😅😆😉"))
    }
}
