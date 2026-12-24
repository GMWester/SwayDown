package io.github.gmwester.swaydown

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.Gravity
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.TextureView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.isVisible
import org.mozilla.geckoview.GeckoView

/** Shows one page, with a cover until there is something to see, and a message while YouTube can't be reached. */
@SuppressLint("ViewConstructor")
class PageFrame(override val activity: Activity, private val page: Page, private val fills: (Boolean) -> Unit, private val moves: () -> Unit, private val drawable: (new: Boolean) -> Unit = {}, private val touches: (Boolean) -> Unit = {}) : FrameLayout(activity), Page.Window {
    private val view = object : GeckoView(activity) {
        override fun onWindowVisibilityChanged(visibility: Int) {
            super.onWindowVisibilityChanged(visibility)
            if (visibility != View.VISIBLE) page.left()
        }
    }
    private val message = makeMessage()
    private val trouble = makeTrouble()

    /** The app's arrow, or the picture of the video that was tapped. */
    private val picture = ImageView(activity)
    private val cover = FrameLayout(activity).apply { addView(picture) }
    private val dark = Paint().apply { color = Color.BLACK }
    private val uncover = Runnable { cover.isVisible = false }
    private val nextTry = Runnable {
        page.tryAgain()
        keepTrying()
    }

    init {
        // The other way to draw is a little faster, but cannot be cut, shrunk or faded.
        if (page.role == Role.WATCH) view.setViewBackend(GeckoView.BACKEND_TEXTURE_VIEW)
        // The engine wakes a page as soon as it can be drawn, even if it lies below another one.
        (view.getChildAt(0) as? SurfaceView)?.holder?.addCallback(object : SurfaceHolder.Callback {
            private var new = false
            override fun surfaceCreated(holder: SurfaceHolder) {
                new = true
            }
            override fun surfaceDestroyed(holder: SurfaceHolder) {}
            override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
                drawable(new)
                new = false
            }
        })
        addView(view, MATCH_PARENT, MATCH_PARENT)
        addView(cover, MATCH_PARENT, MATCH_PARENT)
        addView(trouble, MATCH_PARENT, MATCH_PARENT)
        if (page.role == Role.BROWSE) {
            picture.setImageResource(R.drawable.icon_arrow)
            picture.scaleType = ImageView.ScaleType.CENTER
        } else {
            picture.scaleType = ImageView.ScaleType.CENTER_CROP
            picture.setBackgroundColor(Color.BLACK)
        }
        look()
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        // A video is at the top, in the shape most of them have.
        if (page.role == Role.WATCH) picture.layoutParams = LayoutParams(MATCH_PARENT, (width - paddingLeft - paddingRight) * 9 / 16)
    }

    /** Puts the page into the frame, once there is one. */
    fun attach() {
        if (page.session.isOpen && view.session == null) view.setSession(page.session)
        if (page.window != this) tell(there = true)
        page.window = this
    }

    /**
     * The engine puts a page to sleep and wakes it by the place it draws on, which comes and goes with the
     * window. Only the upper page's stays. So the engine is told the same of it as of the lower page's, or a
     * paused video would come back black, with all of its page.
     */
    private fun tell(there: Boolean) {
        val picture = view.getChildAt(0) as? TextureView ?: return
        val place = picture.surfaceTexture ?: return
        val engine = picture.surfaceTextureListener ?: return
        if (there) engine.onSurfaceTextureAvailable(place, picture.width, picture.height) else engine.onSurfaceTextureDestroyed(place)
    }

    /**
     * Once more, as soon as the lower page can be drawn on again, a moment after the window has come. A video
     * that moves renews its picture by itself.
     */
    fun drawAgain() {
        removeCallbacks(look)
        // A video that is just beginning would be stopped by that, and draws its page in any case.
        if (page.moving || page.begins || page.place == null) return
        // Only for finding out: which way to wake the page is the right one.
        val cure = runCatching { java.io.File(activity.filesDir, "cure.txt").readText().trim() }.getOrNull()
        if (cure != null) {
            when (cure) {
                "both" -> { tell(there = false); tell(there = true) }
                "slowly" -> { tell(there = false); postDelayed({ tell(there = true) }, 150) }
                "sleep" -> { page.session.setActive(false); postDelayed({ page.session.setActive(true) }, 150) }
                "here" -> tell(there = true)
            }
            var seen = if (isBlack()) "#" else "."
            val record = object : Runnable {
                override fun run() {
                    seen += if (isBlack()) "#" else "."
                    if (seen.length < 30) postDelayed(this, 100) else (activity.application as SwayDown).diary.note("Cure $cure: $seen")
                }
            }
            postDelayed(record, 100)
            return
        }
        looks = LOOKS
        tell(there = false)
        tell(there = true)
        postDelayed(look, A_MOMENT)
    }

    /** The engine misses that now and then, and leaves everything black. Then it is woken in other ways, too. */
    private var looks = 0
    private val look = object : Runnable {
        override fun run() {
            // A page that is only just opening is black by nature.
            if (page.window != this@PageFrame || page.moving || page.begins) return
            val tried = LOOKS - looks
            if (!isBlack() || looks == 0) {
                if (tried > 0) (activity.application as SwayDown).diary.note(if (isBlack()) "The page stayed black" else "The page was black, and is back after $tried tries")
                return
            }
            looks--
            when (tried) {
                0, 1 -> {
                    tell(there = false)
                    tell(there = true)
                }
                2, 3 -> {
                    page.session.setActive(false)
                    postDelayed({ if (page.window == this@PageFrame) page.session.setActive(true) }, 60)
                }
                else -> {
                    // A new place to draw on.
                    val place = indexOfChild(view)
                    removeView(view)
                    addView(view, place, LayoutParams(MATCH_PARENT, MATCH_PARENT))
                }
            }
            postDelayed(this, A_MOMENT)
        }
    }

    /** Whether there is nothing at all to be seen of the page. A dark one is not quite black, and has words on it. */
    private fun isBlack(): Boolean {
        val small = (view.getChildAt(0) as? TextureView)?.getBitmap(24, 48) ?: return false
        val dots = IntArray(small.width * small.height).also { small.getPixels(it, 0, small.width, 0, 0, small.width, small.height) }
        small.recycle()
        return dots.all { it and 0xffffff == 0 }
    }

    fun takeFocus() = view.requestFocus()

    /** The window goes off the display. The page may go on. */
    fun leave() {
        page.window = null
        tell(there = false)
        removeCallbacks(nextTry)
        removeCallbacks(look)
    }

    fun release() {
        view.releaseSession()
        page.left()
    }

    /** Hides what was there before until the new video plays. */
    fun coverWith(address: String?) {
        removeCallbacks(uncover)
        picture.setImageDrawable(null)
        cover.isVisible = true
        // Whatever happens, YouTube says it better than a cover.
        postDelayed(uncover, LONG_ENOUGH)
        if (address != null) (activity.application as SwayDown).engine.picture(address) { if (cover.isVisible) picture.setImageBitmap(it) }
    }

    override fun drawn(yes: Boolean) {
        if (page.role == Role.BROWSE) cover.isVisible = !yes
    }

    override fun keepDisplayOn(yes: Boolean) {
        view.keepScreenOn = yes
        if (yes && page.role == Role.WATCH) uncover.run()
    }

    override fun fullScreen(yes: Boolean) = fills(yes)

    override fun moved() = moves()

    override fun touched(free: Boolean) = touches(free)

    /** Whether the strips behind the phone's clock and its buttons are dark, as the page there is. */
    var darkAbove = page.role == Role.WATCH
        set(yes) {
            if (field != yes) invalidate()
            field = yes
        }
    var darkBelow = false
        set(yes) {
            if (field != yes) invalidate()
            field = yes
        }

    override fun dispatchDraw(canvas: Canvas) {
        if (darkAbove) canvas.drawRect(0f, 0f, width.toFloat(), paddingTop.toFloat(), dark)
        if (darkBelow) canvas.drawRect(0f, (height - paddingBottom).toFloat(), width.toFloat(), height.toFloat(), dark)
        super.dispatchDraw(canvas)
    }

    override fun unreachable(yes: Boolean) {
        trouble.isVisible = yes
        if (yes) keepTrying() else removeCallbacks(nextTry)
    }

    private fun keepTrying() {
        removeCallbacks(nextTry)
        postDelayed(nextTry, 5_000)
    }

    /** Light or dark, as the phone is and YouTube with it. */
    fun look() {
        val background = context.getColor(R.color.background)
        for (part in listOf(this, cover, trouble)) part.setBackgroundColor(background)
        for (text in listOf(R.id.title, R.id.why, R.id.saved)) message.findViewById<TextView>(text).setTextColor(context.getColor(R.color.text))
    }

    private fun makeMessage(): View {
        val space = (24 * resources.displayMetrics.density).toInt()
        fun text(name: Int, words: Int, size: Float) = TextView(context).apply {
            id = name
            setText(words)
            textSize = size
            gravity = Gravity.CENTER
        }
        return LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(space, 2 * space, space, space)
            addView(text(R.id.title, R.string.unreachable, 20f))
            addView(text(R.id.why, R.string.unreachable_why, 15f).apply { setPadding(0, space / 2, 0, space) })
            addView(Button(context).apply { setText(R.string.try_again); isAllCaps = false; setOnClickListener { page.tryAgain() } }, WRAP_CONTENT, WRAP_CONTENT)
            addView(text(R.id.saved, R.string.saved_instead, 17f).apply { setPadding(0, space, 0, 0); isVisible = false })
        }
    }

    /** In YouTube's place are the saved videos then. Above it, a video that cannot be loaded only says so. */
    private fun makeTrouble() = FrameLayout(context).apply {
        // Nothing below it can be touched.
        isClickable = true
        isVisible = false
        val inside = if (page.role == Role.WATCH) message else SavedList(activity, message) { message.findViewById<View>(R.id.saved).isVisible = it > 0 }
        addView(inside, MATCH_PARENT, MATCH_PARENT)
    }

    private companion object {
        const val LONG_ENOUGH = 5_000L
        const val A_MOMENT = 400L
        const val LOOKS = 6
    }
}
