package com.kuzgun.browser.device

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import com.kuzgun.browser.MainActivity
import com.kuzgun.browser.R
import com.kuzgun.browser.model.tx

/**
 * Keeps a playing page audible with the screen off, with lock-screen controls.
 * Runs only while something plays or is paused. The lock screen never shows the
 * page's title: it could say what is being watched.
 */
class MediaPlayback : Service() {
    private var session: MediaSession? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        session = MediaSession(this, "kuzgun").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = controls?.play() ?: Unit
                override fun onPause() = controls?.pause() ?: Unit
                override fun onStop() = controls?.stop() ?: Unit
            })
            isActive = true
        }
        val channel = NotificationChannel(CHANNEL, tx("Oynatma"), NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_PLAY -> controls?.play()
            ACTION_PAUSE -> controls?.pause()
        }
        val playing = intent?.getBooleanExtra(EXTRA_PLAYING, true) ?: true
        val shown = notification(if (intent?.action == ACTION_PAUSE) false else playing)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(ID, shown, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else {
            startForeground(ID, shown)
        }
        return START_NOT_STICKY
    }

    private fun notification(playing: Boolean): Notification {
        session?.setPlaybackState(
            PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_STOP or PlaybackState.ACTION_PLAY_PAUSE)
                .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                .build(),
        )
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val toggle = PendingIntent.getService(
            this, 1, Intent(this, MediaPlayback::class.java).setAction(if (playing) ACTION_PAUSE else ACTION_PLAY), PendingIntent.FLAG_IMMUTABLE,
        )
        val label = if (playing) tx("Duraklat") else tx("Oynat")
        val icon = if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_kuzgun)
            .setContentTitle("KUZGUN")
            .setContentText(if (playing) tx("Bir sekme çalıyor") else tx("Duraklatıldı"))
            .setContentIntent(open)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, icon), label, toggle).build())
            .setStyle(Notification.MediaStyle().setMediaSession(session?.sessionToken).setShowActionsInCompactView(0))
            .build()
    }

    override fun onDestroy() {
        session?.release()
        session = null
        super.onDestroy()
    }

    /** What the engine offers for the page that plays. */
    interface Controls {
        fun play()
        fun pause()
        fun stop()
    }

    companion object {
        private const val CHANNEL = "playback"
        private const val ID = 7
        private const val ACTION_PLAY = "com.kuzgun.browser.PLAY"
        private const val ACTION_PAUSE = "com.kuzgun.browser.PAUSE"
        private const val EXTRA_PLAYING = "playing"

        @Volatile
        var controls: Controls? = null

        /** Android allows starting this only while KUZGUN is on screen or already playing. */
        fun show(context: Context, playing: Boolean) {
            runCatching { context.startForegroundService(Intent(context, MediaPlayback::class.java).putExtra(EXTRA_PLAYING, playing)) }
        }

        fun end(context: Context) {
            controls = null
            context.stopService(Intent(context, MediaPlayback::class.java))
        }
    }
}
