package com.kuzgun.browser.model

import java.util.Locale

/** What a spoken sentence may do. Anything else does nothing: heard words never become a search by themselves. */
sealed interface VoiceCommand {
    data object NewTab : VoiceCommand
    data object PrivateTab : VoiceCommand
    data object CloseTab : VoiceCommand
    data object Back : VoiceCommand
    data object Reload : VoiceCommand
    data object Summarize : VoiceCommand
    data object Lock : VoiceCommand
    data class Search(val text: String) : VoiceCommand
}

object Voice {
    private val exact: Map<String, VoiceCommand> = mapOf(
        "yeni sekme" to VoiceCommand.NewTab, "new tab" to VoiceCommand.NewTab,
        "gizli sekme" to VoiceCommand.PrivateTab, "private tab" to VoiceCommand.PrivateTab,
        "sekmeyi kapat" to VoiceCommand.CloseTab, "close tab" to VoiceCommand.CloseTab,
        "geri" to VoiceCommand.Back, "geri git" to VoiceCommand.Back, "back" to VoiceCommand.Back, "go back" to VoiceCommand.Back,
        "yenile" to VoiceCommand.Reload, "reload" to VoiceCommand.Reload,
        "özetle" to VoiceCommand.Summarize, "sayfayı özetle" to VoiceCommand.Summarize, "summarize" to VoiceCommand.Summarize,
        "kilitle" to VoiceCommand.Lock, "kasayı kilitle" to VoiceCommand.Lock, "lock" to VoiceCommand.Lock,
    )

    fun parse(heard: String, locale: Locale = Locale("tr", "TR")): VoiceCommand? {
        val said = heard.trim().trimEnd('.', '!', '?').trim()
        val lower = said.lowercase(locale)
        exact[lower]?.let { return it }
        exact[said.lowercase(Locale.ROOT)]?.let { return it }
        val search = when {
            lower.startsWith("ara ") -> said.substring(4)
            lower.startsWith("search ") -> said.substring(7)
            else -> return null
        }.trim()
        return if (search.isEmpty()) null else VoiceCommand.Search(search)
    }
}
