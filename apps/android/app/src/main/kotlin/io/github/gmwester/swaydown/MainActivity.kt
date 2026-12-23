package io.github.gmwester.swaydown

import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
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
    private val nextTry = Runnable {
        page.tryAgain()
        keepTrying()
    }

    override fun onCreate(before: Bundle?) {
        super.onCreate(before)
        view = GeckoView(this).apply { coverUntilFirstPaint(getColor(R.color.background)) }
        trouble = makeTrouble()
        frame = FrameLayout(this).apply {
            addView(view, MATCH_PARENT, MATCH_PARENT)
            addView(trouble, MATCH_PARENT, MATCH_PARENT)
        }
        setContentView(frame)
        look()

        // The page keeps clear of the phone's bars, its camera and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(frame) { _, insets ->
            val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            frame.updatePadding(taken.left, taken.top, taken.right, taken.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this) { if (!page.back()) moveTaskToBack(true) }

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
        super.onDestroy()
    }

    override fun onConfigurationChanged(changed: Configuration) {
        super.onConfigurationChanged(changed)
        look()
    }

    override fun unreachable(yes: Boolean) {
        trouble.isVisible = yes
        if (yes) keepTrying() else frame.removeCallbacks(nextTry)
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
