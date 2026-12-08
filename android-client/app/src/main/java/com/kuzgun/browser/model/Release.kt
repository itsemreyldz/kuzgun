package com.kuzgun.browser.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** The same `latest.json` the desktop updater reads; only what the phone needs. */
@Serializable
data class Release(val version: String, val notes: String = "")

object Releases {
    private const val BASE = "https://github.com/itsemreyldz/kuzgun/releases"
    private val json = Json { ignoreUnknownKeys = true }
    private val form = Regex("""\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.]{1,20})?""")

    /** Stable first; the beta channel also looks at the newest pre-release. */
    fun manifests(beta: Boolean): List<String> =
        listOfNotNull("$BASE/latest/download/latest.json", "$BASE/download/beta/latest.json".takeIf { beta })

    /** `null` for anything that is not a manifest with a plain version number. */
    fun parse(text: String): Release? =
        runCatching { json.decodeFromString(Release.serializer(), text) }.getOrNull()?.takeIf { form.matches(it.version) }

    fun apkName(version: String, abis: Array<String>): String? {
        val short = abis.firstNotNullOfOrNull { mapOf("arm64-v8a" to "arm64", "armeabi-v7a" to "armv7", "x86_64" to "x86_64")[it] }
        return short?.let { "KUZGUN_${version}_$it.apk" }
    }

    fun apkUrl(version: String, name: String) = "$BASE/download/v$version/$name"

    /** Semantic order: `2.0.0-beta.2` comes before `2.0.0`. */
    fun isNewer(candidate: String, current: String): Boolean = compare(candidate, current) > 0

    private fun compare(a: String, b: String): Int {
        val (coreA, preA) = split(a)
        val (coreB, preB) = split(b)
        for (i in 0 until 3) {
            val by = (coreA.getOrNull(i) ?: 0).compareTo(coreB.getOrNull(i) ?: 0)
            if (by != 0) return by
        }
        if (preA == null || preB == null) return if (preA == preB) 0 else if (preA == null) 1 else -1
        val partsA = preA.split('.')
        val partsB = preB.split('.')
        for (i in 0 until maxOf(partsA.size, partsB.size)) {
            val x = partsA.getOrNull(i) ?: return -1
            val y = partsB.getOrNull(i) ?: return 1
            val numbers = x.toIntOrNull() to y.toIntOrNull()
            val by = if (numbers.first != null && numbers.second != null) numbers.first!!.compareTo(numbers.second!!) else x.compareTo(y)
            if (by != 0) return by
        }
        return 0
    }

    private fun split(version: String): Pair<List<Int>, String?> {
        val core = version.substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
        return core to version.substringAfter('-', "").ifEmpty { null }
    }
}
