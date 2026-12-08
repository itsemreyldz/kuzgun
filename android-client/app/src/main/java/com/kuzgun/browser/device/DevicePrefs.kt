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

    var betaChannel: Boolean
        get() = prefs.getBoolean("beta_channel", false)
        set(value) = prefs.edit().putBoolean("beta_channel", value).apply()

    /** The version the user has already been told about. */
    var notifiedVersion: String
        get() = prefs.getString("notified_version", "").orEmpty()
        set(value) = prefs.edit().putString("notified_version", value).apply()
}
