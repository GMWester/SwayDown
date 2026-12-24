package io.github.gmwester.swaydown

import android.app.Application
import android.content.Intent
import android.content.res.Configuration
import java.io.File

/**
 * The app. It owns the pages, so that they outlive the window that shows them.
 *
 * The engine starts further processes of this app for its own work. Nothing here may do anything
 * in those by itself, which is why all of it is made on first use.
 */
class SwayDown : Application() {
    val diary by lazy { Diary(File(filesDir, "diary.txt")) }
    val settings by lazy { Settings(this).apply { changed = { engineIfStarted?.apply(it) } } }
    private val startedEngine = lazy { Engine(this) }
    val engine by startedEngine
    val engineIfStarted get() = if (startedEngine.isInitialized()) engine else null
    val pages by lazy { Pages(this) }
    val player by lazy { PagePlayer(this) }
    val tools by lazy { Tools(this) }
    val host by lazy { Host(this) }
    val downloads by lazy { DownloadPage(this) }
    val saved by lazy { SavedVideos(this) }
    val look by lazy { Look(this) }

    /** A page plays something. From here on it goes on without a window, unless that is switched off. */
    fun startedPlaying(role: Role) {
        for (page in pages.all) page.stayAwake = page.role == role && settings[Switch.BACKGROUND] && (page.role == Role.BROWSE || page === pages.stage)
        try {
            startService(Intent(this, PlaybackService::class.java))
        } catch (_: IllegalStateException) {
            // Android only allows it while the app is on screen.
            diary.note("Android did not allow the controls")
        }
    }

    fun stopPlaying() {
        player.pausePage()
        stopService(Intent(this, PlaybackService::class.java))
    }

    override fun onCreate() {
        super.onCreate()
        val before = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, problem ->
            diary.note("SwayDown crashed: ${problem.stackTraceToString().lines().take(12).joinToString(" | ") { it.trim() }}")
            before?.uncaughtException(thread, problem)
        }
    }

    override fun onConfigurationChanged(changed: Configuration) {
        super.onConfigurationChanged(changed)
        // Dark mode, turning, language.
        engineIfStarted?.runtime?.configurationChanged(changed)
    }
}
