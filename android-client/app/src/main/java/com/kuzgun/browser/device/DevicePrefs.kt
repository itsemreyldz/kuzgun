package com.kuzgun.browser.device

import android.content.Context

/** Choices that belong to this phone, not to the vault. Nothing secret. */
class DevicePrefs(context: Context) {
    private val prefs = context.getSharedPreferences("device", Context.MODE_PRIVATE)

    var shakeToShred: Boolean
        get() = prefs.getBoolean("shake_to_shred", false)
        set(value) = prefs.edit().putBoolean("shake_to_shred", value).apply()

    var dataSaver: Boolean
        get() = prefs.getBoolean("data_saver", false)
        set(value) = prefs.edit().putBoolean("data_saver", value).apply()

    var backgroundPlayback: Boolean
        get() = prefs.getBoolean("background_playback", true)
        set(value) = prefs.edit().putBoolean("background_playback", value).apply()

    /** Pages in their dark style, dark backgrounds pure black for AMOLED screens. */
    var amoledNight: Boolean
        get() = prefs.getBoolean("amoled_night", false)
        set(value) = prefs.edit().putBoolean("amoled_night", value).apply()

    /** Screenshots and screen recording are blocked (FLAG_SECURE) until the user allows them. */
    var allowScreenshots: Boolean
        get() = prefs.getBoolean("allow_screenshots", false)
        set(value) = prefs.edit().putBoolean("allow_screenshots", value).apply()

    var betaChannel: Boolean
        get() = prefs.getBoolean("beta_channel", false)
        set(value) = prefs.edit().putBoolean("beta_channel", value).apply()

    /** The id of the search engine in [com.kuzgun.browser.model.Input.ENGINES]. */
    var searchEngine: String
        get() = prefs.getString("search_engine", "").orEmpty()
        set(value) = prefs.edit().putString("search_engine", value).apply()

    /** A language code from [com.kuzgun.browser.model.Lang]; empty follows the phone. */
    var language: String
        get() = prefs.getString("language", "").orEmpty()
        set(value) = prefs.edit().putString("language", value).apply()

    /** The version the user has already been told about. */
    var notifiedVersion: String
        get() = prefs.getString("notified_version", "").orEmpty()
        set(value) = prefs.edit().putString("notified_version", value).apply()
}
