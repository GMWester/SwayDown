package io.github.gmwester.swaydown

import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding

/** Shows YouTube, and above it the page with the video. */
class MainActivity : ComponentActivity(), Pages.Window {
    private val pages get() = (application as SwayDown).pages
    private lateinit var root: FrameLayout
    private lateinit var below: PageFrame
    private lateinit var above: PageFrame
    private var fullScreen = false

    override fun onCreate(before: Bundle?) {
        super.onCreate(before)
        below = PageFrame(this, pages.browse) { fill(it, pages.browse) }
        above = PageFrame(this, pages.watch) { fill(it, pages.watch) }
        root = FrameLayout(this).apply {
            addView(below, MATCH_PARENT, MATCH_PARENT)
            addView(above, MATCH_PARENT, MATCH_PARENT)
        }
        setContentView(root)
        look()

        // The pages keep clear of the phone's bars, its camera and the keyboard. In full screen the
        // video gets all of it.
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            for (frame in listOf(below, above)) {
                if (fullScreen) frame.updatePadding(0, 0, 0, 0) else frame.updatePadding(taken.left, taken.top, taken.right, taken.bottom)
            }
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this) { if (!pages.back()) moveTaskToBack(true) }

        // A long press on the app's icon offers this.
        val details = ShortcutInfoCompat.Builder(this, "details")
            .setShortLabel(getString(R.string.details_and_switches))
            .setIcon(IconCompat.createWithResource(this, R.mipmap.icon))
            .setIntent(Intent(this, DetailsActivity::class.java).setAction(Intent.ACTION_VIEW))
            .build()
        ShortcutManagerCompat.setDynamicShortcuts(this, listOf(details))

        pages.begin(again = before != null)
    }

    override fun onStart() {
        super.onStart()
        below.attach()
        above.attach()
        pages.window = this
    }

    override fun onStop() {
        super.onStop()
        pages.window = null
        below.leave()
        above.leave()
    }

    override fun onDestroy() {
        below.release()
        above.release()
        super.onDestroy()
    }

    override fun onConfigurationChanged(changed: Configuration) {
        super.onConfigurationChanged(changed)
        look()
    }

    override fun show(now: Shown, picture: String?) {
        if (now == Shown.LARGE) {
            above.attach()
            if (picture != null) above.coverWith(picture)
        }
        above.isVisible = now == Shown.LARGE
    }

    /** A page's video wants the whole display, or no longer. */
    private fun fill(yes: Boolean, page: Page) {
        if (fullScreen == yes) return
        fullScreen = yes
        val bars = WindowCompat.getInsetsController(window, root)
        if (yes) {
            bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            bars.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            bars.show(WindowInsetsCompat.Type.systemBars())
        }
        // A wide video is held sideways, whichever way the phone is locked. A tall one stays upright.
        requestedOrientation = when {
            !yes -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            page.wide -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            else -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
        }
        ViewCompat.requestApplyInsets(root)
    }

    /** Light or dark, as the phone is and YouTube with it. */
    private fun look() {
        val style = if (resources.getBoolean(R.bool.light)) SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT) else SystemBarStyle.dark(Color.TRANSPARENT)
        enableEdgeToEdge(style, style)
        window.decorView.setBackgroundColor(getColor(R.color.background))
        below.look()
        above.look()
    }
}
