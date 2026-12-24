package io.github.gmwester.swaydown

import android.app.ForegroundServiceStartNotAllowedException
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.PowerManager
import android.text.format.Formatter
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/** What the downloads are doing, for the notification. */
class Busy(val active: Int, val title: String, val done: Long, val total: Long, val saved: Int)

/**
 * Keeps the downloads going when nobody looks at the app, and shows how far they are. Android allows that for
 * six hours a day. What is left goes on when the app is opened again.
 */
class DownloadService : Service() {
    private val app get() = application as SwayDown
    private lateinit var awake: PowerManager.WakeLock
    private lateinit var online: WifiManager.WifiLock

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SwayDown:downloading").apply { setReferenceCounted(false) }
        @Suppress("DEPRECATION")
        online = applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "SwayDown:downloading").apply { setReferenceCounted(false) }
        // Android ends an app whose service does not show itself, also when there is nothing left to do by now.
        try {
            ServiceCompat.startForeground(this, ON_THEIR_WAY, about(this, latest), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0)
        } catch (problem: IllegalStateException) {
            // The six hours are over, and nobody has opened the app since.
            refused(app, problem)
            return stopSelf()
        }
        running = this
        if (latest.active == 0) return stopSelf()
        awake.acquire(A_DAY)
        online.acquire()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) app.engine.tell("stopDownloads")
        return START_NOT_STICKY
    }

    /** The six hours are over. */
    override fun onTimeout(startId: Int, type: Int) {
        app.diary.note("Android wants the downloads to rest")
        app.engine.tell("pauseDownloads")
        stopSelf()
    }

    override fun onDestroy() {
        running = null
        if (online.isHeld) online.release()
        if (awake.isHeld) awake.release()
        super.onDestroy()
    }

    companion object {
        private const val STOP = "stop"
        private const val ON_THEIR_WAY = 2
        private const val SAVED = 3
        private const val A_DAY = 24 * 3600_000L

        private var latest = Busy(0, "", 0, 0, 0)
        private var running: DownloadService? = null

        /** Whether something is on its way, as far as the app was told. */
        val busy get() = latest.active > 0

        /** Something about the downloads is new. */
        fun tell(app: SwayDown, busy: Busy) {
            val before = latest.active
            latest = busy
            val notes = app.getSystemService(NotificationManager::class.java)
            when {
                busy.active > 0 && before == 0 -> {
                    notes.createNotificationChannel(NotificationChannel(CHANNEL, app.getString(R.string.downloads), NotificationManager.IMPORTANCE_LOW))
                    notes.cancel(SAVED)
                    try {
                        app.startForegroundService(Intent(app, DownloadService::class.java))
                    } catch (problem: IllegalStateException) {
                        // Only while the app is on the display. They go on for as long as Android lets them.
                        refused(app, problem)
                    }
                }
                busy.active > 0 -> notes.notify(ON_THEIR_WAY, about(app, busy))
                before > 0 -> {
                    // One that has not begun yet sees by itself that there is nothing to do.
                    running?.stopSelf()
                    // There may be one without a service, when Android did not allow that.
                    notes.cancel(ON_THEIR_WAY)
                    // Whoever looks at the app sees it there.
                    if (busy.saved > 0 && app.pages.window == null) notes.notify(SAVED, saved(app, busy))
                }
            }
        }

        private fun refused(app: SwayDown, problem: IllegalStateException) {
            if (Build.VERSION.SDK_INT < 31 || problem !is ForegroundServiceStartNotAllowedException) throw problem
            app.diary.note("Android did not allow the downloads to go on in the background")
        }

        private const val CHANNEL = "downloads"

        private fun note(context: Context) = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.notification)
            .setContentIntent(PendingIntent.getActivity(context, 1, Intent(context, MainActivity::class.java).setAction(MainActivity.DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE))

        private fun about(context: Context, busy: Busy): Notification = note(context)
            .setContentTitle(if (busy.active == 1) busy.title else context.resources.getQuantityString(R.plurals.on_their_way, busy.active, busy.active))
            .setContentText(if (busy.total > 0) context.getString(R.string.so_far, Formatter.formatShortFileSize(context, busy.done), Formatter.formatShortFileSize(context, busy.total)) else busy.title)
            .setProgress(1000, if (busy.total > 0) (busy.done * 1000 / busy.total).toInt() else 0, busy.total <= 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, context.getString(R.string.stop), PendingIntent.getService(context, 2, Intent(context, DownloadService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE))
            .build()

        private fun saved(context: Context, busy: Busy): Notification = note(context)
            .setContentTitle(if (busy.saved == 1) busy.title else context.resources.getQuantityString(R.plurals.saved, busy.saved, busy.saved))
            .setContentText(if (busy.saved == 1) context.resources.getQuantityString(R.plurals.saved, 1, 1) else null)
            .setAutoCancel(true)
            .build()
    }
}
