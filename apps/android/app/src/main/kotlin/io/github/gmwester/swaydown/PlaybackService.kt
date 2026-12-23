package io.github.gmwester.swaydown

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.net.wifi.WifiManager
import android.os.PowerManager
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/**
 * Keeps the sound going when nobody looks at the app, and puts the controls on the lock screen.
 * It starts with the first sound and ends ten minutes after the last one.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService(), Player.Listener {
    private val app get() = application as SwayDown
    private lateinit var controls: MediaSession
    private lateinit var focus: SoundFocus
    private lateinit var awake: PowerManager.WakeLock
    private lateinit var online: WifiManager.WifiLock
    private var needed = false

    private val headphonesOut = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            app.diary.note("The headphones were pulled out")
            app.player.pausePage()
        }
    }

    override fun onCreate() {
        super.onCreate()
        focus = SoundFocus(this, app)
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SwayDown:playing").apply { setReferenceCounted(false) }
        @Suppress("DEPRECATION")
        online = applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "SwayDown:playing").apply { setReferenceCounted(false) }
        ContextCompat.registerReceiver(this, headphonesOut, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)

        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this).setChannelName(R.string.playing).build().apply { setSmallIcon(R.drawable.notification) },
        )
        controls = MediaSession.Builder(this, app.player)
            .setSessionActivity(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .build()
        app.player.addListener(this)
        onIsPlayingChanged(app.player.isPlaying)
        addSession(controls)
        app.diary.note("The controls are on the lock screen")
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = controls

    override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (isPlaying) {
            focus.take()
            awake.acquire()
            online.acquire()
        } else {
            // Long enough to load the next video.
            awake.acquire(GAP)
            if (online.isHeld) online.release()
        }
    }

    override fun onUpdateNotification(session: MediaSession, startInForegroundRequired: Boolean) {
        super.onUpdateNotification(session, startInForegroundRequired)
        // The library gives up its place ten minutes after the last sound.
        if (startInForegroundRequired) needed = true else if (needed) pauseAllPlayersAndStopSelf()
    }

    /** Should Android end the app, it must not start this again by itself. Without the page there is nothing to play. */
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        return START_NOT_STICKY
    }

    /** Somebody swiped the app away. They want quiet, not a video without an app. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        app.diary.note("The app was swiped away")
        pauseAllPlayersAndStopSelf()
    }

    override fun onDestroy() {
        app.diary.note("The controls are gone")
        app.player.removeListener(this)
        for (page in app.pages.all) page.stayAwake = false
        unregisterReceiver(headphonesOut)
        focus.leave()
        if (online.isHeld) online.release()
        if (awake.isHeld) awake.release()
        controls.release()
        super.onDestroy()
    }

    private companion object {
        const val GAP = 30_000L
    }
}
