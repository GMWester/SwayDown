package io.github.gmwester.swaydown

import android.annotation.SuppressLint
import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Paint
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import kotlin.math.abs

/** The bar of the small player: what plays, pause, and close. The video itself is drawn above it by the layer. */
@SuppressLint("ViewConstructor")
class SmallPlayer(activity: Activity, private val pages: Pages, private val layer: WatchLayer) : LinearLayout(activity) {
    private val app = activity.application as SwayDown
    private val sound get() = app.player.sounds.getValue(Role.WATCH)

    /** How high it is, in dots. */
    val size = dp(HEIGHT)

    private val title = line(14f, 1f)
    private val channel = line(12f, 0.7f)
    private val words = LinearLayout(activity).apply {
        orientation = VERTICAL
        gravity = Gravity.CENTER_VERTICAL
        addView(title)
        addView(channel)
    }
    private val pause = button(R.string.pause) { sound.order(if (sound.moving) "pause" else "play") }
    private val close = button(R.string.close) { pages.close() }.apply { setImageResource(R.drawable.close) }
    private val edge = Paint()
    private val done = Paint()
    private val tick = object : Runnable {
        override fun run() {
            invalidate()
            if (sound.moving && !isInvisible) postDelayed(this, 500)
        }
    }

    // A finger on it
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private var speeds: VelocityTracker? = null
    private var from = 0f to 0f
    private var upright: Boolean? = null

    init {
        gravity = Gravity.CENTER_VERTICAL
        // The video is at its left, whichever way people write.
        layoutDirection = LAYOUT_DIRECTION_LTR
        setWillNotDraw(false)
        addView(words, LayoutParams(0, WRAP_CONTENT, 1f))
        val square = dp(48f).toInt()
        addView(pause, LayoutParams(square, square))
        addView(close, LayoutParams(square, square))
        contentDescription = activity.getString(R.string.open_video)
        setOnClickListener { pages.show(Shown.LARGE) }
        look()
        tell()
    }

    /** What plays has changed. */
    fun tell() {
        title.text = sound.title ?: pages.stage.title
        channel.text = sound.channel
        channel.isVisible = sound.channel != null
        pause.setImageResource(if (sound.moving) R.drawable.pause else R.drawable.play)
        pause.contentDescription = context.getString(if (sound.moving) R.string.pause else R.string.play)
        removeCallbacks(tick)
        tick.run()
    }

    /** Goes along with the video, and appears in the second half of its way. The words begin beside the small one. */
    fun stand(video: Box, room: Float, progress: Float, aside: Float) {
        translationY = video.bottom - size - top
        translationX = aside * width
        alpha = ((progress * 2 - 1) * (1 - abs(aside))).coerceIn(0f, 1f)
        words.setPadding((room + dp(12f)).toInt(), 0, dp(8f).toInt(), 0)
    }

    fun look() {
        setBackgroundColor(context.getColor(R.color.raised))
        val text = context.getColor(R.color.text)
        title.setTextColor(text)
        channel.setTextColor(text)
        for (one in listOf(pause, close)) one.imageTintList = ColorStateList.valueOf(text)
        edge.color = context.getColor(R.color.edge)
        done.color = context.getColor(R.color.accent)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.drawRect(0f, 0f, width.toFloat(), dp(1f), edge)
        // How far the video is, along the lower edge.
        val length = sound.length
        if (length > 0) canvas.drawRect(0f, height - dp(2f), width * (sound.position.get().toFloat() / length).coerceIn(0f, 1f), height.toFloat(), done)
    }

    // Down and up change the size, and to a side it goes away.

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        follow(event)
        return upright != null
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        follow(event)
        if (upright == null) return super.onTouchEvent(event)
        if (event.actionMasked != MotionEvent.ACTION_CANCEL) {
            if (upright == true) layer.drag(event.rawY - from.second) else layer.push(event.rawX - from.first)
        }
        when (event.actionMasked) {
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                speeds?.computeCurrentVelocity(1000)
                if (upright == true) layer.drop(speeds?.yVelocity ?: 0f) else layer.dropAside(speeds?.xVelocity ?: 0f)
                upright = null
            }
        }
        return true
    }

    private fun follow(event: MotionEvent) {
        // In the display's own places, since this moves along with the finger.
        val still = MotionEvent.obtain(event).apply { setLocation(event.rawX, event.rawY) }
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                speeds?.recycle()
                speeds = VelocityTracker.obtain()
                from = event.rawX to event.rawY
                upright = null
            }
            MotionEvent.ACTION_MOVE -> if (upright == null) {
                val (across, down) = event.rawX - from.first to event.rawY - from.second
                if (maxOf(abs(across), abs(down)) > slop) {
                    upright = abs(down) > abs(across)
                    isPressed = false
                    if (upright == true) layer.grab()
                }
            }
        }
        speeds?.addMovement(still)
        still.recycle()
    }

    private fun line(size: Float, strength: Float) = TextView(context).apply {
        textSize = size
        alpha = strength
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        includeFontPadding = false
        layoutParams = LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(2f).toInt() }
    }

    private fun button(name: Int, press: () -> Unit) = ImageButton(context).apply {
        contentDescription = context.getString(name)
        val ripple = TypedValue().also { context.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, it, true) }
        setBackgroundResource(ripple.resourceId)
        setOnClickListener { press() }
    }

    private fun dp(value: Float) = value * resources.displayMetrics.density

    companion object {
        /** As high as in the official app, in Android's measure. */
        const val HEIGHT = 64f
    }
}
