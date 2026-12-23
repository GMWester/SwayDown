package io.github.gmwester.swaydown

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.graphics.Canvas
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import androidx.core.view.isInvisible
import kotlin.math.abs

/**
 * The page with the video: large over everything, small above YouTube's bar, or on its way between the
 * two. The page itself never learns of it. It keeps its size, and this draws what is to be seen of it.
 */
@SuppressLint("ViewConstructor")
class WatchLayer(private val frame: PageFrame, private val pages: Pages) : FrameLayout(frame.activity) {
    /** The bar the small video stands on. */
    val bar = SmallPlayer(frame.activity, pages, this)

    private val fingers = Fingers(ViewConfiguration.get(context).scaledTouchSlop.toFloat())
    private val density get() = resources.displayMetrics.density
    private var speeds: VelocityTracker? = null

    /** While it moves by itself: the movement, and whether it ends large. */
    private var way: Animator? = null
    private var grows = false

    /** Where the finger that moves the video began, and how small the video was then. */
    private var grabbed = 0f
    private var before = 0f

    /** From large (0) to small (1). */
    var progress = 1f
        private set(new) {
            field = new.coerceIn(0f, 1f)
            place()
        }

    /** How far the small video was pushed to a side, in dots. */
    private var aside = 0f
        set(new) {
            field = new
            place()
        }

    /** What the window's edges and YouTube's bar at the bottom take away from the small player. */
    var floor = 0f
        set(new) {
            field = new
            place()
        }

    init {
        addView(frame, MATCH_PARENT, MATCH_PARENT)
        isInvisible = true
        bar.isInvisible = true
    }

    private val large: Box
        get() {
            val across = (width - frame.paddingLeft - frame.paddingRight) / density
            // Until there is one: at the top, in the shape most of them have.
            val place = pages.watch.place ?: Place(0f, 0f, across, across * 9 / 16)
            val left = frame.paddingLeft + place.x * density
            val top = frame.paddingTop + place.y * density
            return Box(left, top, left + place.width * density, top + place.height * density)
        }

    private val small get() = smallBox(large, frame.paddingLeft + aside, height - floor, bar.size)

    // Drawing

    /** Something has moved: the video, its page, or what is around it. */
    fun place() {
        if (width == 0 || large.height <= 0) return
        val now = between(large, small, progress)
        bar.stand(now, small.width, progress, aside / width)
        invalidate()
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        post(::place)
    }

    override fun dispatchDraw(canvas: Canvas) {
        if (progress == 0f) return super.dispatchDraw(canvas)
        val from = large
        val now = between(from, small, progress)
        // What is around the video goes first, so that the page below comes to light.
        val rest = 1 - progress * 2
        if (rest > 0) {
            val saved = canvas.saveLayerAlpha(0f, 0f, width.toFloat(), height.toFloat(), (rest * 255).toInt())
            drawAt(canvas, from, now)
            canvas.restoreToCount(saved)
        }
        val saved = canvas.saveLayerAlpha(now.left, now.top, now.right, now.bottom, ((1 - abs(aside) / width) * 255).toInt().coerceIn(0, 255))
        canvas.clipRect(now.left, now.top, now.right, now.bottom)
        drawAt(canvas, from, now)
        canvas.restoreToCount(saved)
    }

    /** The whole page, so that its video is where it is to be seen. */
    private fun drawAt(canvas: Canvas, from: Box, now: Box) {
        val scale = now.width / from.width
        canvas.translate(now.left - from.left * scale, now.top - from.top * scale)
        canvas.scale(scale, scale)
        super.dispatchDraw(canvas)
    }

    // Moving

    /** Goes to where it is to rest, from wherever it is. */
    fun rest(now: Shown) {
        way?.cancel()
        if (now == Shown.NONE) {
            isInvisible = true
            bar.isInvisible = true
            aside = 0f
            progress = 1f
            return
        }
        // A new one comes up from below.
        val rises = isInvisible
        if (rises) {
            progress = if (now == Shown.LARGE) 0f else 1f
            isInvisible = false
        }
        bar.isInvisible = false
        grows = now == Shown.LARGE
        val goal = if (grows) 0f else 1f
        val lift = if (rises && now == Shown.LARGE) height.toFloat() else 0f
        translationY = lift
        run(from = progress, to = goal, lift, aside)
    }

    private fun run(from: Float, to: Float, lift: Float, pushed: Float) {
        val distance = maxOf(abs(to - from), if (lift > 0) 1f else 0f, abs(pushed) / width.coerceAtLeast(1))
        if (distance == 0f) return finished(to)
        way = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = (SHORTEST + distance * (LONGEST - SHORTEST)).toLong()
            interpolator = DecelerateInterpolator(1.6f)
            addUpdateListener {
                val share = it.animatedValue as Float
                aside = pushed * (1 - share)
                progress = from + (to - from) * share
                translationY = lift * (1 - share)
            }
            addListener(object : AnimatorListenerAdapter() {
                private var cancelled = false
                override fun onAnimationCancel(animation: Animator) {
                    cancelled = true
                }

                override fun onAnimationEnd(animation: Animator) {
                    if (!cancelled) finished(to)
                }
            })
            start()
        }
    }

    private fun finished(at: Float) {
        way = null
        translationY = 0f
        progress = at
        bar.isInvisible = at == 0f
    }

    /** A finger takes hold of the video. */
    fun grab(y: Float) {
        way?.cancel()
        way = null
        translationY = 0f
        grabbed = y
        before = progress
        bar.isInvisible = false
        pages.uncover()
    }

    fun drag(y: Float) {
        val length = small.top - large.top
        if (length > 0) progress = before + (y - grabbed) / length
    }

    fun drop(speed: Float) {
        val length = small.top - large.top
        pages.show(restAfter(progress, if (length > 0) speed / length else 0f))
    }

    fun push(by: Float) {
        aside = by
    }

    fun dropAside(speed: Float) {
        if (isAway(aside / width, speed / width)) pages.close() else pages.show(Shown.SMALL)
    }

    // Touching

    /** Small, it is only a picture on its bar, and the page below is as if it were not there. */
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked != MotionEvent.ACTION_DOWN || (progress == 0f && way == null)) return super.dispatchTouchEvent(event)
        // On its way up it already covers what is below, but it is no use touching it yet.
        fingers.down(0f, 0f, onVideo = false)
        return way != null && grows
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        val (x, y) = event.x to event.y
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                speeds?.recycle()
                speeds = VelocityTracker.obtain()
                // In full screen a swipe down is YouTube's own way back.
                fingers.down(x, y, onVideo = large.contains(x, y) && !pages.watch.fullScreen)
            }
            MotionEvent.ACTION_POINTER_DOWN -> fingers.more()
            MotionEvent.ACTION_MOVE -> if (fingers.move(x, y) == Meaning.SHRINK) {
                grab(y)
                speeds?.addMovement(event)
                return true
            }
        }
        speeds?.addMovement(event)
        return false
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        speeds?.addMovement(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> if (fingers.meaning == Meaning.SHRINK) drag(event.y)
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (fingers.meaning == Meaning.SHRINK) {
                    speeds?.computeCurrentVelocity(1000)
                    drop(speeds?.yVelocity ?: 0f)
                }
                speeds?.recycle()
                speeds = null
            }
        }
        return true
    }

    private companion object {
        const val SHORTEST = 120
        const val LONGEST = 320
    }
}
