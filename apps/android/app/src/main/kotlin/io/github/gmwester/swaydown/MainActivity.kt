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
import androidx.core.view.updatePadding

/** Shows YouTube, and above it the page with the video. */
class MainActivity : ComponentActivity(), Pages.Window {
    private val pages get() = (application as SwayDown).pages
    private lateinit var root: FrameLayout
    private lateinit var below: PageFrame
    private lateinit var above: PageFrame
    private lateinit var layer: WatchLayer
    private var fullScreen = false

    /** How high the phone's own bar at the bottom is. The keyboard does not count: it lies above everything. */
    private var bars = 0

    override fun onCreate(before: Bundle?) {
        super.onCreate(before)
        below = PageFrame(this, pages.browse, fills = { fill(it, pages.browse) }, moves = ::stand)
        above = PageFrame(this, pages.watch, fills = { fill(it, pages.watch) }, moves = ::stand)
        layer = WatchLayer(above, pages)
        root = FrameLayout(this).apply {
            addView(below, MATCH_PARENT, MATCH_PARENT)
            addView(layer.bar, FrameLayout.LayoutParams(MATCH_PARENT, layer.bar.size.toInt()))
            addView(layer, MATCH_PARENT, MATCH_PARENT)
        }
        setContentView(root)
        below.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> stand() }
        look()

        // The pages keep clear of the phone's bars, its camera and the keyboard. In full screen the
        // video gets all of it.
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            for (frame in listOf(below, above)) {
                if (fullScreen) frame.updatePadding(0, 0, 0, 0) else frame.updatePadding(taken.left, taken.top, taken.right, taken.bottom)
            }
            bars = insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom
            stand()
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
        (application as SwayDown).player.changed = layer.bar::tell
        below.attach()
        above.attach()
        pages.window = this
    }

    override fun onStop() {
        super.onStop()
        (application as SwayDown).player.changed = {}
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
        if (now != Shown.NONE) above.attach()
        if (picture != null) above.coverWith(picture)
        layer.rest(now)
        look()
    }

    /** The small player stands on YouTube's bar at the bottom, or on the phone's own when YouTube shows none. */
    private fun stand() {
        layer.floor = bars + pages.browse.bar * resources.displayMetrics.density
        layer.place()
    }

    /** A page's video wants the whole display, or no longer. */
    private fun fill(yes: Boolean, page: Page) {
        if (fullScreen == yes) return
        fullScreen = yes
        val edges = WindowCompat.getInsetsController(window, root)
        if (yes) {
            edges.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            edges.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            edges.show(WindowInsetsCompat.Type.systemBars())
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
        // Above a large video it is dark in any case.
        if (pages.shown == Shown.LARGE) WindowCompat.getInsetsController(window, root).isAppearanceLightStatusBars = false
        below.look()
        above.look()
        layer.bar.look()
    }
}
