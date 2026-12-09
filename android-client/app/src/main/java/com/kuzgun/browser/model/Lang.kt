package com.kuzgun.browser.model

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Six languages, as on the desktop: Turkish is the source text, `assets/lang.json`
 * carries the other five in the order of [OTHERS]. LangTest fails on a missing entry.
 */
object Lang {
    val OTHERS = listOf("en", "de", "ru", "es", "fr")

    /** What the language picker offers: code and the language's own name. */
    val CHOICES = listOf("tr" to "Türkçe", "en" to "English", "de" to "Deutsch", "ru" to "Русский", "es" to "Español", "fr" to "Français")

    private var table: Map<String, List<String>> = emptyMap()
    private var column = -1

    /** [language] is the user's choice or else the phone's; anything we do not speak gets English. */
    fun load(json: String, language: String) {
        table = Json.parseToJsonElement(json).jsonObject.mapValues { (_, v) -> v.jsonArray.map { it.jsonPrimitive.content } }
        choose(language)
    }

    /** The language of the texts shown: capital letters must follow it (Turkish has a dotted capital İ). */
    var locale: java.util.Locale = java.util.Locale.getDefault()
        private set

    /** The phone's own language code. */
    fun phone(): String = java.util.Locale.getDefault().language

    /** Switches the language of every text shown from now on. */
    fun choose(language: String) {
        column = if (language == "tr") -1 else OTHERS.indexOf(language).coerceAtLeast(0)
        locale = java.util.Locale.forLanguageTag(if (column < 0) "tr" else OTHERS[column])
    }

    fun text(turkish: String): String = if (column < 0) turkish else table[turkish]?.getOrNull(column) ?: turkish
}

/** [turkish] in the phone's language; `%s` and `%d` take [args]. */
fun tx(turkish: String, vararg args: Any): String {
    val text = Lang.text(turkish)
    return if (args.isEmpty()) text else text.format(*args)
}

/** Marks a text kept in a list, to be shown with `tx` later. */
fun mark(turkish: String): String = turkish
