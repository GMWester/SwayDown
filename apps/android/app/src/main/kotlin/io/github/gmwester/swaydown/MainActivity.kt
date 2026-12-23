package io.github.gmwester.swaydown

import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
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
import org.mozilla.geckoview.GeckoView

/** Shows the page. */
class MainActivity : ComponentActivity(), YouTubePage.Window {
    override val activity get() = this
    private val page get() = (application as SwayDown).page
    private lateinit var frame: FrameLayout
    private lateinit var view: GeckoView
    private lateinit var trouble: View

    /** The app's arrow, until the first page is there. */
    private lateinit var cover: ImageView
    private var fullScreen = false
    private val nextTry = Runnable {
        page.tryAgain()
        keepTrying()
    }

    override fun onCreate(before: Bundle?) {
        super.onCreate(before)
        view = object : GeckoView(this) {
            override fun onWindowVisibilityChanged(visibility: Int) {
                super.onWindowVisibilityChanged(visibility)
                if (visibility != View.VISIBLE) page.left()
            }
        }
        trouble = makeTrouble()
        cover = ImageView(this).apply {
            setImageResource(R.drawable.icon_arrow)
            scaleType = ImageView.ScaleType.CENTER
        }
        frame = FrameLayout(this).apply {
            addView(view, MATCH_PARENT, MATCH_PARENT)
            addView(cover, MATCH_PARENT, MATCH_PARENT)
            addView(trouble, MATCH_PARENT, MATCH_PARENT)
        }
        setContentView(frame)
        look()

        // The page keeps clear of the phone's bars, its camera and the keyboard. In full screen
        // the video gets all of it.
        ViewCompat.setOnApplyWindowInsetsListener(frame) { _, insets ->
            val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            if (fullScreen) frame.updatePadding(0, 0, 0, 0) else frame.updatePadding(taken.left, taken.top, taken.right, taken.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this) { if (!page.back()) moveTaskToBack(true) }

        // A long press on the app's icon offers this.
        val details = ShortcutInfoCompat.Builder(this, "details")
            .setShortLabel(getString(R.string.details_and_switches))
            .setIcon(IconCompat.createWithResource(this, R.mipmap.icon))
            .setIntent(Intent(this, DetailsActivity::class.java).setAction(Intent.ACTION_VIEW))
            .build()
        ShortcutManagerCompat.setDynamicShortcuts(this, listOf(details))

        page.begin(again = before != null)
        view.setSession(page.session)
    }

    override fun onStart() {
        super.onStart()
        page.window = this
    }

    override fun onStop() {
        super.onStop()
        page.window = null
        page.keep()
        frame.removeCallbacks(nextTry)
    }

    override fun onDestroy() {
        view.releaseSession()
        page.left()
        super.onDestroy()
    }

    override fun onConfigurationChanged(changed: Configuration) {
        super.onConfigurationChanged(changed)
        look()
    }

    override fun drawn(yes: Boolean) {
        cover.isVisible = !yes
    }

    override fun unreachable(yes: Boolean) {
        trouble.isVisible = yes
        if (yes) keepTrying() else frame.removeCallbacks(nextTry)
    }

    override fun fullScreen(yes: Boolean) {
        if (fullScreen == yes) return
        fullScreen = yes
        val bars = WindowCompat.getInsetsController(window, frame)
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
        ViewCompat.requestApplyInsets(frame)
    }

    override fun keepDisplayOn(yes: Boolean) {
        frame.keepScreenOn = yes
    }

    private fun keepTrying() {
        frame.removeCallbacks(nextTry)
        frame.postDelayed(nextTry, 5_000)
    }

    /** Light or dark, as the phone is and YouTube with it. */
    private fun look() {
        val style = if (resources.getBoolean(R.bool.light)) SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT) else SystemBarStyle.dark(Color.TRANSPARENT)
        enableEdgeToEdge(style, style)
        val background = getColor(R.color.background)
        window.decorView.setBackgroundColor(background)
        cover.setBackgroundColor(background)
        trouble.setBackgroundColor(background)
        for (text in listOf(R.id.title, R.id.why)) trouble.findViewById<TextView>(text).setTextColor(getColor(R.color.text))
    }

    private fun makeTrouble(): View {
        val space = (24 * resources.displayMetrics.density).toInt()
        fun text(name: Int, words: Int, size: Float) = TextView(this).apply {
            id = name
            setText(words)
            textSize = size
            gravity = Gravity.CENTER
        }
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(space, space, space, space)
            // Nothing below it can be touched.
            isClickable = true
            isVisible = false
            addView(text(R.id.title, R.string.unreachable, 20f))
            addView(text(R.id.why, R.string.unreachable_why, 15f).apply { setPadding(0, space / 2, 0, space) })
            addView(Button(context).apply { setText(R.string.try_again); isAllCaps = false; setOnClickListener { page.tryAgain() } }, WRAP_CONTENT, WRAP_CONTENT)
        }
    }
}
