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

    private var table: Map<String, List<String>> = emptyMap()
    private var column = -1

    /** [language] is the phone's; anything we do not speak gets English. */
    fun load(json: String, language: String) {
        table = Json.parseToJsonElement(json).jsonObject.mapValues { (_, v) -> v.jsonArray.map { it.jsonPrimitive.content } }
        column = if (language == "tr") -1 else OTHERS.indexOf(language).coerceAtLeast(0)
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
