package com.kuzgun.browser.device

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.kuzgun.browser.MainActivity
import com.kuzgun.browser.R
import com.kuzgun.browser.model.tx

/** "A new version is ready", once per version. Blocking: never on the main thread. */
object UpdateNotice {
    private const val CHANNEL = "updates"
    private const val ID = 8

    fun check(context: Context) {
        val prefs = DevicePrefs(context)
        val release = ApkUpdate(context).check(prefs.betaChannel) ?: return
        if (release.version == prefs.notifiedVersion) return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        manager.createNotificationChannel(NotificationChannel(CHANNEL, tx("Güncellemeler"), NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(context, 2, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val notice = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_kuzgun)
            .setContentTitle(tx("Yeni Güncelleme Hazır (v%s)", release.version))
            .setContentText(tx("Kurmak için KUZGUN'u açın."))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        try {
            manager.notify(ID, notice)
            prefs.notifiedVersion = release.version
        } catch (_: SecurityException) {
            // The permission was taken back in the meantime.
        }
    }
}
