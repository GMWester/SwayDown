package io.github.gmwester.swaydown

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.view.Gravity
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewOutlineProvider
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import androidx.core.graphics.Insets
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import org.mozilla.geckoview.GeckoView
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Shows the window for downloads in a sheet that comes up from below. It goes with a swipe down on its upper
 * part, with a tap beside it, or with Back. What lies below goes on meanwhile.
 */
@SuppressLint("ViewConstructor")
class Sheet(activity: Activity, private val page: DownloadPage) : FrameLayout(activity) {
    private val dot = resources.displayMetrics.density
    private val look = (activity.application as SwayDown).look
    private val shade = View(activity).apply {
        setBackgroundColor(Color.BLACK)
        contentDescription = activity.getString(R.string.close)
        setOnClickListener { page.show(false) }
    }
    private val view = GeckoView(activity).apply {
        // It moves and has round corners, which the faster way to draw cannot do.
        setViewBackend(GeckoView.BACKEND_TEXTURE_VIEW)
        coverUntilFirstPaint(look.window)
    }
    private val box = Box(activity)

    init {
        addView(shade, MATCH_PARENT, MATCH_PARENT)
        addView(box, LayoutParams(MATCH_PARENT, MATCH_PARENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL))
        isVisible = false
    }

    /** What the phone's bars and its camera take. */
    var edges: Insets = Insets.NONE
        set(new) {
            if (field == new) return
            field = new
            requestLayout()
        }

    override fun onMeasure(width: Int, height: Int) {
        val (across, down) = MeasureSpec.getSize(width) to MeasureSpec.getSize(height)
        box.layoutParams = (box.layoutParams as LayoutParams).apply {
            this.width = min(across, (WIDEST * dot).toInt())
            // A strip of what lies below stays in sight.
            this.height = down - edges.top - (STRIP * dot).toInt()
        }
        box.updatePadding(bottom = edges.bottom)
        super.onMeasure(width, height)
    }

    fun open(yes: Boolean) {
        if (yes == (isVisible && !leaving)) return
        if (yes) {
            leaving = false
            if (view.session == null) view.setSession(page.session)
            if (!isVisible) {
                isVisible = true
                shade.alpha = 0f
                box.translationY = max(height, resources.displayMetrics.heightPixels).toFloat()
            }
            view.requestFocus()
            slide(0f, ::arrived)
        } else {
            leaving = true
            slide(box.height.toFloat()) {
                isVisible = false
                leaving = false
                // Without it the page would be taken for one that can be seen.
                view.releaseSession()
            }
        }
    }

    private var leaving = false

    private fun slide(to: Float, then: () -> Unit) {
        val animate = box.animate().translationY(to).setDuration(TIME).setInterpolator(DecelerateInterpolator(1.6f))
        animate.setUpdateListener { shadeBy() }.withEndAction { then() }.start()
    }

    /** The page learns where on the display it is only when something is laid out. Screen readers go by it. */
    private fun arrived() = view.requestLayout()

    private fun shadeBy() {
        shade.alpha = DARKEST * (1 - (box.translationY / max(1, box.height)).coerceIn(0f, 1f))
    }

    fun release() {
        view.releaseSession()
    }

    fun look() {
        box.setBackgroundColor(look.window)
        box.pen.color = look.handle
        view.coverUntilFirstPaint(look.window)
        box.invalidate()
    }

    /** The sheet itself: a handle on top, and the page below it. */
    private inner class Box(activity: Activity) : FrameLayout(activity) {
        private val slop = ViewConfiguration.get(activity).scaledTouchSlop
        val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = look.handle }
        private var from = 0f
        private var speed: VelocityTracker? = null

        init {
            setBackgroundColor(look.window)
            setPadding(0, (TOP * dot).toInt(), 0, 0)
            clipToOutline = true
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) {
                    val round = ROUND * dot
                    outline.setRoundRect(0, 0, view.width, view.height + round.toInt(), round)
                }
            }
            // Touches beside the page are not for what lies below.
            isClickable = true
            addView(view, MATCH_PARENT, MATCH_PARENT)
        }

        override fun dispatchDraw(canvas: Canvas) {
            super.dispatchDraw(canvas)
            val (across, down) = 16 * dot to 2 * dot
            canvas.drawRoundRect(width / 2f - across, 10 * dot - down, width / 2f + across, 10 * dot + down, down, down, pen)
        }

        /** A swipe down that begins at the handle or the names of the sections takes the sheet along. */
        override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> from = if (event.y < (TOP + TABS) * dot) event.rawY else Float.NaN
                MotionEvent.ACTION_MOVE -> return !from.isNaN() && event.rawY - from > slop
            }
            return false
        }

        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(event: MotionEvent): Boolean {
            if (from.isNaN()) return true
            val moved = MotionEvent.obtain(event).apply { setLocation(rawX, rawY) }
            val tracker = speed ?: VelocityTracker.obtain().also { speed = it }
            tracker.addMovement(moved)
            moved.recycle()
            when (event.actionMasked) {
                MotionEvent.ACTION_MOVE -> {
                    animate().cancel()
                    translationY = max(0f, event.rawY - from)
                    shadeBy()
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    tracker.computeCurrentVelocity(1000)
                    val fast = tracker.yVelocity / dot
                    tracker.recycle()
                    speed = null
                    val goes = event.actionMasked == MotionEvent.ACTION_UP && (fast > FAST || (translationY > height * FAR && fast > -FAST))
                    if (goes) page.show(false) else if (abs(translationY) > 0) slide(0f, ::arrived)
                }
            }
            return true
        }
    }

    private companion object {
        const val DARKEST = 0.5f
        const val TIME = 220L

        // In Android's measure.
        const val WIDEST = 560
        const val STRIP = 40
        const val ROUND = 18f
        const val TOP = 20
        const val TABS = 48

        /** So far, or so fast, it goes for good. */
        const val FAR = 0.25f
        const val FAST = 700f
    }
}
