package com.kuzgun.browser.model

/** The rules of KUZGUN Drop that need no Android class, so the tests run on the JVM. */
object DropLogic {
    /** The longest text the computer accepts (the shared clipboard's limit). */
    const val MAX_TEXT = 64 * 1024

    sealed interface Shared {
        data class Tab(val url: String) : Shared
        data class Text(val text: String) : Shared
    }

    /** What another app shared: a lone web address is a tab to open, anything else is text. */
    fun shared(text: String): Shared? {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return null
        val web = (trimmed.startsWith("https://", true) || trimmed.startsWith("http://", true)) && trimmed.none { it.isWhitespace() || it.isISOControl() }
        return if (web) Shared.Tab(trimmed) else Shared.Text(trimmed.take(MAX_TEXT))
    }

    private const val FALLBACK = "paylaşılan"

    /** A file name another app gave, made safe to hand to the computer: no folders, no characters Windows refuses. */
    fun fileName(raw: String): String {
        val name = raw.substringAfterLast('/').substringAfterLast('\\')
            .map { if (it.isISOControl() || it in ":*?\"<>|") '_' else it }.joinToString("").trim().trim('.')
        if (name.isEmpty()) return FALLBACK
        if (name.length <= 255) return name
        val dot = name.lastIndexOf('.').takeIf { it > 0 && name.length - it <= 16 } ?: name.length
        return name.substring(0, 255 - (name.length - dot)) + name.substring(dot)
    }

    /** `2.5 MB` or `120 KB`. */
    fun size(bytes: Long): String =
        if (bytes >= 1_000_000) String.format(java.util.Locale.ROOT, "%.1f MB", bytes / 1_000_000.0) else "${maxOf(1L, Math.round(bytes / 1000.0))} KB"
}
