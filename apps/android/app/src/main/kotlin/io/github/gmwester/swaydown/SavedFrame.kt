package io.github.gmwester.swaydown

import android.annotation.SuppressLint
import android.app.Activity
import android.view.GestureDetector
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.core.graphics.drawable.toDrawable
import androidx.core.view.isVisible
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import kotlin.math.abs
import kotlin.math.min

/**
 * A saved video the way YouTube's page shows one: the picture on top, and below it what it is and what else is
 * there. The movements that YouTube's page knows by itself are made here: double taps, holding, and swiping up
 * and down for full screen.
 */
@OptIn(UnstableApi::class)
@SuppressLint("ViewConstructor")
class SavedFrame(private val activity: Activity, private val saved: SavedPlayer, private val fills: (Boolean) -> Unit, private val moves: () -> Unit, private val touches: (free: Boolean) -> Unit) : FrameLayout(activity), SavedPlayer.Window {
    private val density = resources.displayMetrics.density
    private val title = text(18f)
    private val facts = text(14f).apply { alpha = 0.7f }
    private val more = text(17f).apply {
        setText(R.string.also_saved)
        setPadding(0, dp(24), 0, dp(4))
    }
    private val list = SavedList(
        activity,
        LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(4))
            addView(title)
            addView(facts)
            addView(more)
        },
        tell = { more.isVisible = it > 0 },
    )

    /** The picture with its controls, and what a finger does on it. */
    private val video = LayoutInflater.from(activity).inflate(R.layout.saved_player, this, false) as PlayerView
    private val stage = object : FrameLayout(activity) {
        override fun dispatchTouchEvent(event: MotionEvent): Boolean {
            fingers.onTouchEvent(event)
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> several = false
                MotionEvent.ACTION_POINTER_DOWN -> several = true
                MotionEvent.ACTION_UP -> if (held) letGo(event) else swiped(event)
                MotionEvent.ACTION_CANCEL -> letGo(event)
            }
            super.dispatchTouchEvent(event)
            return true
        }
    }
    private val hint = TextView(activity).apply {
        textSize = 17f
        setTextColor(android.graphics.Color.WHITE)
        setBackgroundResource(R.drawable.hint)
        setPadding(dp(14), dp(7), dp(14), dp(7))
        isVisible = false
    }
    private val unhint = Runnable { hint.isVisible = false }

    init {
        setBackgroundColor((activity.application as SwayDown).look.page)
        stage.addView(video, MATCH_PARENT, MATCH_PARENT)
        stage.addView(hint, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.CENTER))
        addView(list, MATCH_PARENT, MATCH_PARENT)
        addView(stage, MATCH_PARENT, WRAP_CONTENT)
        video.setShowNextButton(true)
        video.setShowPreviousButton(true)
        video.setFullscreenButtonClickListener { saved.fillDisplay(it) }
        // Nothing below it is touched through it.
        isClickable = true
    }

    /** Shows the player's picture here, or no longer. */
    fun attach(yes: Boolean) {
        video.player = if (yes) saved.player else null
        if (yes) saved.window = this else if (saved.window === this) saved.window = null
    }

    // What the player asks

    override fun fullScreen(yes: Boolean) = fills(yes)

    override fun keepDisplayOn(yes: Boolean) {
        keepScreenOn = yes
    }

    override fun changed() {
        val now = saved.video
        isVisible = now != null
        if (now == null) return moves()
        val trouble = saved.trouble?.let { activity.getString(if (saved.gone) R.string.file_gone else R.string.cannot_play) }
        title.text = now.title
        facts.text = trouble ?: listOfNotNull(now.channel, now.label.ifEmpty { null }).joinToString(", ")
        if (list.except != now.id) {
            list.except = now.id
            // Seen where there is only sound.
            video.defaultArtwork = null
            (activity.application as SwayDown).saved.picture(now) { if (saved.video === now) video.defaultArtwork = it?.toDrawable(resources) }
        }
        list.isVisible = !saved.fullScreen
        video.setFullscreenButtonState(saved.fullScreen)
        video.setCustomErrorMessage(trouble)
        look()
        requestLayout()
    }

    /** In the small player and the floating window there is no room for buttons. */
    fun buttons(yes: Boolean) {
        if (video.useController != yes) video.useController = yes
    }

    /** Pulled down with nothing left to scroll back, the video goes to the middle of the display. */
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN && event.y > stage.height) touches(!list.canScrollVertically(-1))
        return super.dispatchTouchEvent(event)
    }

    fun look() {
        setBackgroundColor((activity.application as SwayDown).look.page)
        for (one in listOf(title, facts, more)) one.setTextColor((activity.application as SwayDown).look.ink)
        list.look()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val (across, down) = MeasureSpec.getSize(widthMeasureSpec) to MeasureSpec.getSize(heightMeasureSpec)
        // As on YouTube's page: across the display, and a tall one not much higher than wide.
        val high = if (saved.fullScreen) down else min(across / saved.shape, min(across * 1.1f, down * 0.6f)).toInt()
        stage.layoutParams = (stage.layoutParams as LayoutParams).apply { height = high }
        // Two fingers apart: no bars, where that takes only a little off the edges.
        val fills = saved.fullScreen && saved.widens && saved.wide == across > down
        video.resizeMode = if (fills) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT
        list.setPadding(0, high, 0, 0)
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        if (saved.video == null || saved.fullScreen || stage.height == 0) return
        val wide = min(stage.width.toFloat(), stage.height * saved.shape)
        val high = wide / saved.shape
        val place = Place((stage.width - wide) / 2 / density, (stage.height - high) / 2 / density, wide / density, high / density)
        if (place == saved.place) return
        saved.place = place
        moves()
    }

    // Fingers on the picture

    private var before = 1f
    private var held = false
    private var several = false
    private var from = 0f to 0f
    private val fingers = GestureDetector(
        activity,
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(event: MotionEvent): Boolean {
                from = event.x to event.y
                return true
            }

            override fun onDoubleTap(event: MotionEvent): Boolean {
                val player = saved.player
                if (event.x > width / 2) player.seekForward() else player.seekBack()
                tell(if (event.x > width / 2) "+10 s" else "−10 s")
                video.hideController()
                return true
            }

            override fun onLongPress(event: MotionEvent) {
                if (!saved.player.isPlaying) return
                held = true
                before = saved.player.playbackParameters.speed
                saved.player.playbackParameters = PlaybackParameters(2f)
                tell("2×", stays = true)
            }
        },
    )

    /** Up fills the display, and down leaves that. It is the way that counts, however fast the finger was. */
    private fun swiped(event: MotionEvent) {
        val (across, down) = event.x - from.first to event.y - from.second
        if (several || abs(down) < SWIPE * density || abs(down) < abs(across)) return
        if (down < 0 && !saved.fullScreen) saved.fillDisplay(true)
        if (down > 0 && saved.fullScreen) saved.fillDisplay(false)
        // Nor is it a tap.
        event.action = MotionEvent.ACTION_CANCEL
    }

    private fun letGo(event: MotionEvent) {
        if (!held) return
        held = false
        saved.player.playbackParameters = PlaybackParameters(before)
        unhint.run()
        // Letting go is not a tap.
        event.action = MotionEvent.ACTION_CANCEL
    }

    private fun tell(words: String, stays: Boolean = false) {
        removeCallbacks(unhint)
        hint.text = words
        hint.isVisible = true
        if (!stays) postDelayed(unhint, 700)
    }

    private fun text(size: Float) = TextView(activity).apply { textSize = size }

    private fun dp(value: Int) = (value * density).toInt()

    private companion object {
        /** So far a finger goes to mean something, in Android's measure. */
        const val SWIPE = 40
    }
}
