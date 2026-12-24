package io.github.gmwester.swaydown

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.graphics.Canvas
import android.graphics.Color
import android.os.Build
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.TextView
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import kotlin.math.abs
import kotlin.math.hypot

/**
 * The page with the video: large over everything, small above YouTube's bar, or on its way between the
 * two. Pulled down on what is below it, the video comes to the middle, for upright full screen. The page
 * itself never learns of any movement. It keeps its size, and this draws what is to be seen of it.
 */
@SuppressLint("ViewConstructor")
class WatchLayer(private val frame: PageFrame, private val pages: Pages, private val uncovers: () -> Unit) : FrameLayout(frame.activity) {
    /** The bar the small video stands on. */
    val bar = SmallPlayer(frame.activity, pages, this)

    private val density get() = resources.displayMetrics.density
    private val fingers = Fingers(ViewConfiguration.get(context).scaledTouchSlop.toFloat())
    private var pace = Pace()

    /** While it moves by itself: the movement, and whether it ends large. */
    private var way: Animator? = null
    private var grows = false

    /** How small the video was when a finger took hold of it. */
    private var before = 0f

    /** A pull that was over before the page had answered: how far it went, and how fast. */
    private var late: Pair<Float, Float>? = null

    /** The time at which a finger began to go through the video, and the one it has reached, in seconds. */
    private var began = 0.0
    private var target = 0.0

    /** The length of that video, in milliseconds. The next one may begin before the finger is gone. */
    private var reach = 0L
    private val hint = TextView(context).apply {
        setTextColor(Color.WHITE)
        textSize = 20f
        gravity = Gravity.CENTER
        setShadowLayer(6f, 0f, 0f, Color.BLACK)
        val space = (12 * density).toInt()
        setPadding(space, space / 2, space, space / 2)
        setBackgroundResource(R.drawable.hint)
        isVisible = false
    }

    /** From large (0) to small (1). */
    var progress = 1f
        private set(new) {
            val before = covers
            field = new.coerceIn(0f, 1f)
            if (covers != before) uncovers()
            place()
        }

    /** Whether it lies behind the phone's clock. On its way the page below comes to light there. */
    val covers get() = isVisible && progress < 0.1f

    /** From where it is on its page (0) to the middle of the display (1). */
    private var pulled = 0f
        set(new) {
            field = new.coerceIn(0f, 1f)
            invalidate()
        }

    /** Full screen was asked for by pulling, so it is to be upright. */
    var upright = false
        private set
    private val giveUp = Runnable { settle(false) }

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
        addView(hint, LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.TOP or Gravity.CENTER_HORIZONTAL))
        isInvisible = true
        bar.isInvisible = true
    }

    /**
     * Android shows the whole app in a small window. Only the video is to be seen of it then.
     *
     * Since Android 11 the app hears of that before its window becomes small. Asked, Android says yes as soon as
     * somebody leaves, and says so for good when they are back before anything has become small. Older versions
     * make the window small first, so there the app has to ask.
     */
    val floats: Boolean
        get() {
            if (Build.VERSION.SDK_INT >= 30) return told
            val said = frame.activity.isInPictureInPictureMode
            if (!said) over = false
            return said && !over
        }

    /** The app has heard that it floats, and not yet that this is over. */
    var told = false
        private set

    /** Older versions still say yes for a moment when the app has heard already that it is over. */
    private var over = false

    /** The app has heard that it floats, or no longer. */
    fun floated(now: Boolean) {
        told = now
        over = !now
        requestLayout()
        place()
        // By then Android itself knows it, too.
        if (!now) postDelayed(::place, 500)
    }

    /** Where the video is to be seen right now, in dots of the window. */
    val seen get() = if (pages.stage.fullScreen) large else between(large, small, progress)

    private val large: Box
        get() {
            // In full screen the page puts the picture in the middle.
            if (pages.stage.fullScreen) return middleBox(shape, frame.width.toFloat(), frame.height.toFloat())
            val across = (width - frame.paddingLeft - frame.paddingRight) / density
            // Until there is one: at the top, in the shape most of them have.
            val place = pages.stage.place ?: Place(0f, 0f, across, across * 9 / 16)
            val left = frame.paddingLeft + place.x * density
            val top = frame.paddingTop + place.y * density
            return Box(left, top, left + place.width * density, top + place.height * density)
        }

    /** The latest video, as large as its page showed it. */
    private val shape get() = pages.stage.place?.let { Box(0f, 0f, it.width, it.height) } ?: Box(0f, 0f, 16f, 9f)

    private val small get() = smallBox(large, frame.paddingLeft + aside, height - floor, bar.size)

    // Drawing

    /** Something has moved: the video, its page, or what is around it. */
    fun place() {
        if (width == 0 || large.height <= 0) return
        val now = between(large, small, progress)
        bar.stand(now, small.width, progress, aside / width)
        invalidate()
    }

    /** The page keeps its size while it floats, so that nothing on it has to be arranged anew. */
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        if (!floats || frame.width == 0) return super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
        frame.measure(MeasureSpec.makeMeasureSpec(frame.width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(frame.height, MeasureSpec.EXACTLY))
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        if (floats) frame.layout(0, 0, frame.measuredWidth, frame.measuredHeight) else super.onLayout(changed, left, top, right, bottom)
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        super.onSizeChanged(width, height, oldWidth, oldHeight)
        post(::place)
    }

    override fun dispatchDraw(canvas: Canvas) {
        if (floats) return drawFloating(canvas)
        if (pulled > 0) return drawPulled(canvas)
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

    /** Nothing but the video, over the whole window. */
    private fun drawFloating(canvas: Canvas) {
        canvas.drawColor(Color.BLACK)
        val from = large
        val now = middleBox(from, width.toFloat(), height.toFloat())
        val saved = canvas.save()
        canvas.clipRect(now.left, now.top, now.right, now.bottom)
        drawAt(canvas, from, now)
        canvas.restoreToCount(saved)
    }

    /** The page sinks away with the video and makes room for the black of full screen. */
    private fun drawPulled(canvas: Canvas) {
        val from = large
        val now = between(from, middleBox(from, width.toFloat(), height.toFloat()), pulled)
        canvas.drawColor(Color.BLACK)
        val faded = canvas.saveLayerAlpha(0f, 0f, width.toFloat(), height.toFloat(), ((1 - pulled) * 255).toInt())
        canvas.translate(0f, now.top - from.top)
        super.dispatchDraw(canvas)
        canvas.restoreToCount(faded)
        val saved = canvas.save()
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
        removeCallbacks(giveUp)
        pulled = 0f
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
    fun grab() {
        way?.cancel()
        way = null
        translationY = 0f
        before = progress
        bar.isInvisible = false
        pages.uncover()
    }

    /** It has moved the video this far down from where that was, in dots. */
    fun drag(by: Float) {
        val length = small.top - large.top
        if (length > 0) progress = before + by / length
    }

    fun drop(speed: Float) {
        val length = small.top - large.top
        val ways = if (length > 0) speed / length else 0f
        course += ", let go after $progress of the way at $ways ways a second"
        pages.show(restAfter(progress, ways))
    }

    fun push(by: Float) {
        aside = by
    }

    fun dropAside(speed: Float) {
        if (isAway(aside / width, speed / width)) pages.close() else pages.show(Shown.SMALL)
    }

    /** Lets go of a video that was pulled down: on to full screen, or back up. */
    private fun settle(on: Boolean) {
        way?.cancel()
        removeCallbacks(giveUp)
        val from = pulled
        grows = true
        way = ValueAnimator.ofFloat(from, if (on) 1f else 0f).apply {
            duration = (SHORTEST + abs((if (on) 1 else 0) - from) * (LONGEST - SHORTEST)).toLong()
            interpolator = DecelerateInterpolator(1.6f)
            addUpdateListener { pulled = it.animatedValue as Float }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (way !== animation) return
                    way = null
                    if (!on) return
                    upright = true
                    pages.stage.fillDisplay(true)
                    // Should the page not follow, the video goes back to where it was.
                    postDelayed(giveUp, 1_500)
                }
            })
            start()
        }
    }

    /** The page has filled the display, or left it. From here on its own picture is the right one. */
    fun filled(on: Boolean) {
        removeCallbacks(giveUp)
        if (way == null) pulled = 0f
        if (!on) upright = false
    }

    /** The page's answer to a touch. */
    fun answered(free: Boolean) {
        if (fingers.free == null) fingers.free = free
        val (by, speed) = late ?: return
        late = null
        if (free) pull(by, speed)
    }

    /** The end of a pull. */
    private fun pull(by: Float, speed: Float) {
        pulled = by / depth
        settle(isPulled(pulled, speed / depth))
    }

    /** Where everything is, in words. */
    fun told() = "large $large, small $small, progress $progress, pulled $pulled, aside $aside, on its way ${way != null}, the last finger ${fingers.told()}, $course"

    /** The course of the last touch, for the same purpose. */
    private var course = ""
    private var moves = 0
    private fun note(event: MotionEvent) {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> { course = "down"; moves = 0 }
            MotionEvent.ACTION_MOVE -> { moves++; return }
            else -> course += ", $moves moves, ${MotionEvent.actionToString(event.action)} after ${event.eventTime - event.downTime} ms"
        }
    }

    // Touching

    /** Small, it is only a picture on its bar, and the page below is as if it were not there. */
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        note(event)
        if (event.actionMasked != MotionEvent.ACTION_DOWN || (progress == 0f && way == null)) return super.dispatchTouchEvent(event)
        // On its way up it already covers what is below, but it is no use touching it yet.
        fingers.down(0f, 0f, Spot.ELSEWHERE)
        return way != null && grows
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        follow(event)
        return fingers.taken
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        follow(event)
        return true
    }

    private fun follow(event: MotionEvent) {
        val (x, y) = event.x to event.y
        if (event.actionMasked == MotionEvent.ACTION_DOWN) pace = Pace()
        pace.follow(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> touch(x, y)
            MotionEvent.ACTION_POINTER_DOWN -> fingers.more(if (event.pointerCount == 2) distance(event) else 0f)
            MotionEvent.ACTION_MOVE -> {
                val before = fingers.meaning
                val meaning = if (event.pointerCount == 2) fingers.apart(distance(event)) else fingers.move(x, y)
                if (before == null && meaning != null) begin(meaning)
                lead(x, y)
            }
            MotionEvent.ACTION_UP -> {
                lead(x, y)
                leave(x, y, event.eventTime, let = true)
            }
            MotionEvent.ACTION_CANCEL -> leave(x, y, event.eventTime, let = false)
        }
    }

    /** The first finger. */
    private fun touch(x: Float, y: Float) {
        late = null
        val full = pages.stage.fullScreen
        val video = if (full) Box(0f, 0f, width.toFloat(), height.toFloat()) else large
        val line = y > video.bottom - pages.stage.lineHeight() * density
        fingers.down(x, y, seeks = !line && pages.sound.length > 0, on = when {
            // There, swiping down is YouTube's own way back.
            full -> Spot.FULL
            video.contains(x, y) -> Spot.VIDEO
            y >= video.bottom && pages.stage.place != null -> Spot.BELOW
            else -> Spot.ELSEWHERE
        })
    }

    /** It is clear now what the fingers want. */
    private fun begin(meaning: Meaning) {
        when (meaning) {
            Meaning.SHRINK -> grab()
            Meaning.SEEK -> {
                began = pages.sound.position.get() / 1000.0
                reach = pages.sound.length
            }
            // Upright, a wide video stays whole in any case.
            Meaning.WIDEN, Meaning.NARROW -> if (pages.stage.wide == width > height) pages.stage.widen(meaning == Meaning.WIDEN)
            Meaning.PULL, Meaning.NEXT_CHAPTER, Meaning.CHAPTER_BEFORE -> {}
        }
    }

    /** What the finger moves goes along with it. */
    private fun lead(x: Float, y: Float) {
        when (fingers.meaning) {
            Meaning.SHRINK -> drag(fingers.gone(y, fingers.from.second))
            Meaning.PULL -> pulled = fingers.gone(y, fingers.from.second) / depth
            Meaning.SEEK -> seek(fingers.gone(x, fingers.from.first) / width)
            else -> {}
        }
    }

    /** The last finger is gone, or Android wants it for something else and nothing of it is to count. */
    private fun leave(x: Float, y: Float, time: Long, let: Boolean) {
        val speed = if (let) pace.down else 0f
        when (fingers.meaning) {
            Meaning.SHRINK -> drop(speed)
            Meaning.PULL -> if (let) pull(fingers.gone(y, fingers.from.second), speed) else settle(false)
            Meaning.SEEK -> {
                hint.isVisible = false
                if (let && pages.sound.length == reach) pages.sound.seek(target)
            }
            null -> if (let) {
                if (fingers.waits(x, y)) late = fingers.gone(y, fingers.from.second) to speed
                when (fingers.up(x, width / 2f, time)) {
                    Meaning.NEXT_CHAPTER -> pages.stage.chapter(next = true)
                    Meaning.CHAPTER_BEFORE -> pages.stage.chapter(next = false)
                    else -> {}
                }
            }
            else -> {}
        }
    }

    /** Shows where letting go would lead, after this share of the display's width. */
    private fun seek(share: Float) {
        target = seekTarget(began, reach / 1000.0, share)
        hint.text = "${clock(target)}\n${difference(target - began)}"
        hint.translationY = (if (pages.stage.fullScreen) 0f else large.top) + 24 * density
        hint.isVisible = true
    }

    private fun distance(event: MotionEvent) = hypot(event.getX(1) - event.getX(0), event.getY(1) - event.getY(0))

    /** How far a pulled video has to go. */
    private val depth get() = large.let { middleBox(it, width.toFloat(), height.toFloat()).top - it.top }.coerceAtLeast(1f)

    private companion object {
        const val SHORTEST = 120
        const val LONGEST = 320
    }
}

/** Takes along the whole way of the first finger since the last event, in the display's own places. */
fun Pace.follow(event: MotionEvent) {
    val (across, down) = event.rawX - event.x to event.rawY - event.y
    for (step in 0 until event.historySize) at(event.getHistoricalEventTime(step), event.getHistoricalX(step) + across, event.getHistoricalY(step) + down)
    at(event.eventTime, event.rawX, event.rawY)
}
