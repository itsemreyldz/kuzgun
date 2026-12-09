package com.kuzgun.browser.model

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

class LangTest {
    private val json = File("src/main/assets/lang.json").readText()
    private val table = Json.parseToJsonElement(json).jsonObject

    private val keys: Set<String> = File("src/main/java/com/kuzgun/browser").walk()
        .filter { it.extension == "kt" }
        .flatMap { file -> KEY.findAll(file.readText()).map { it.groupValues[1] } }
        .toSet()

    @Test
    fun everyShownTextIsInAllFiveLanguages() {
        assertEquals("texts without a translation", emptyList<String>(), keys.filterNot { it in table })
        assertEquals("translations nothing shows", emptyList<String>(), table.keys.filterNot { it in keys })
        for ((key, value) in table) {
            val translations = value.jsonArray.map { it.jsonPrimitive.content }
            assertEquals(key, Lang.OTHERS.size, translations.size)
            // The same blanks as the source, or formatting would fail on that phone.
            translations.forEach { assertEquals("$key → $it", blanks(key), blanks(it)) }
        }
    }

    @Test
    fun turkishStaysAndAnUnknownLanguageGetsEnglish() {
        Lang.load(json, "tr")
        assertEquals("Sayfa 3", tx("Sayfa %s", "3"))
        Lang.load(json, "ja")
        assertEquals("Page 3", tx("Sayfa %s", "3"))
        Lang.load(json, "de")
        assertEquals("Seite 3", tx("Sayfa %s", "3"))
        Lang.load(json, "tr")
    }

    @Test
    fun theChosenLanguageIsUsedFromNowOn() {
        Lang.load(json, "tr")
        Lang.choose("de")
        assertEquals("Seite 3", tx("Sayfa %s", "3"))
        Lang.choose("en")
        assertEquals("Page 3", tx("Sayfa %s", "3"))
        Lang.choose("tr")
        assertEquals("Sayfa 3", tx("Sayfa %s", "3"))
        assertEquals(listOf("tr") + Lang.OTHERS, Lang.CHOICES.map { it.first })
    }

    private fun blanks(text: String) = Regex("%s").findAll(text).count()

    private companion object {
        val KEY = Regex("""\b(?:tx|mark)\(\s*"((?:[^"\\]|\\.)*)"""")
    }
}
