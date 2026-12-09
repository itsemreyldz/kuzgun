package com.kuzgun.browser.model

import java.net.URI
import java.net.URLEncoder

/** Address-bar rules, identical to shared-ui/src/lib/url.ts. */
object Input {
    const val SEARCH_URL = "https://duckduckgo.com/?q="

    /** The engines the address bar can search with; the first one is the default. */
    class Engine(val id: String, val name: String, val url: String)

    val ENGINES = listOf(
        Engine("duckduckgo", "DuckDuckGo", SEARCH_URL),
        Engine("startpage", "Startpage", "https://www.startpage.com/do/search?q="),
        Engine("brave", "Brave Search", "https://search.brave.com/search?q="),
        Engine("qwant", "Qwant", "https://www.qwant.com/?q="),
        Engine("google", "Google", "https://www.google.com/search?q="),
        Engine("bing", "Bing", "https://www.bing.com/search?q="),
    )

    fun engine(id: String): Engine = ENGINES.firstOrNull { it.id == id } ?: ENGINES.first()
    const val MIN_PASSWORD_LENGTH = 10

    private val domain = Regex(
        "^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,}(?::\\d{1,5})?(?:[/?#].*)?$",
        RegexOption.IGNORE_CASE,
    )
    private val local = Regex(
        "^(?:localhost|\\d{1,3}(?:\\.\\d{1,3}){3})(?::\\d{1,5})?(?:[/?#].*)?$",
        RegexOption.IGNORE_CASE,
    )
    private val anyScheme = Regex("^[a-z][a-z0-9+.-]*:", RegexOption.IGNORE_CASE)
    private val hostPort = Regex("^[^/\\s]+:\\d{1,5}(?:[/?#]|$)")
    private val httpScheme = Regex("^https?://", RegexOption.IGNORE_CASE)

    /**
     * Typed text → an http(s) URL or a search query. `javascript:`, `file:`
     * and every other scheme are treated as search text, never navigated.
     */
    fun normalize(raw: String, searchUrl: String = SEARCH_URL): String? {
        val text = raw.trim()
        if (text.isEmpty()) return null
        if (httpScheme.containsMatchIn(text)) return parseHttp(text)
        if (anyScheme.containsMatchIn(text) && !hostPort.containsMatchIn(text)) return search(text, searchUrl)
        if (local.matches(text)) return parseHttp("http://$text")
        if (!text.any(Char::isWhitespace) && domain.matches(text)) return parseHttp("https://$text")
        return search(text, searchUrl)
    }

    private fun search(text: String, searchUrl: String) = searchUrl + URLEncoder.encode(text, "UTF-8").replace("+", "%20")

    private fun parseHttp(candidate: String): String? = try {
        val u = URI(candidate)
        if ((u.scheme == "http" || u.scheme == "https") && !u.host.isNullOrEmpty()) u.toString() else null
    } catch (_: Exception) {
        null
    }

    fun host(url: String): String = try {
        URI(url).host.orEmpty()
    } catch (_: Exception) {
        ""
    }

    fun titleFor(url: String): String = host(url).removePrefix("www.").ifEmpty { url }

    private val common = listOf(
        "password", "parola", "sifre", "şifre", "123456", "qwerty", "letmein", "admin", "kuzgun",
        "iloveyou", "welcome", "istanbul", "ankara",
    )

    /** `null` when the master password is acceptable, otherwise the reason. */
    fun passwordProblem(pw: String): String? {
        val chars = pw.codePointCount(0, pw.length)
        if (chars < MIN_PASSWORD_LENGTH) return tx("En az %s karakter olmalı.", MIN_PASSWORD_LENGTH.toString())
        val lower = pw.lowercase()
        if (common.any { lower.contains(it) } && chars < 16) return tx("Çok tahmin edilebilir; daha uzun, kişisel bir cümle seçin.")
        if (pw.toSet().size <= 3) return tx("Çok tekrarlı; farklı karakterler kullanın.")
        return null
    }
}
