package io.github.gmwester.swaydown

import android.app.Application
import android.content.res.Configuration
import java.io.File

/**
 * The app. It owns the page, so that the page outlives the window that shows it.
 *
 * The engine starts further processes of this app for its own work. Nothing here may do anything
 * in those by itself, which is why all of it is made on first use.
 */
class SwayDown : Application() {
    val diary by lazy { Diary(File(filesDir, "diary.txt")) }
    private val startedEngine = lazy { Engine(this) }
    val engine by startedEngine
    val page by lazy { YouTubePage(this) }

    override fun onConfigurationChanged(changed: Configuration) {
        super.onConfigurationChanged(changed)
        // Dark mode, turning, language.
        if (startedEngine.isInitialized()) engine.runtime.configurationChanged(changed)
    }
}
