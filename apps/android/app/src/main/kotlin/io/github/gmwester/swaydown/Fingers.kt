package io.github.gmwester.swaydown

import kotlin.math.abs
import kotlin.math.max

/** What a movement that began on the video is for. */
enum class Meaning {
    /** Down: the video becomes small. */
    SHRINK,
}

/**
 * Finds out what a finger on the video wants, as soon as that is clear. YouTube's page gets every touch
 * until then, and keeps those that are its own: taps, holding, and swiping up for full screen. In dots
 * of the window. Nothing in here knows Android.
 */
class Fingers(private val slop: Float) {
    private var from: Pair<Float, Float>? = null

    var meaning: Meaning? = null
        private set

    fun down(x: Float, y: Float, onVideo: Boolean) {
        meaning = null
        from = if (onVideo) x to y else null
    }

    /** A second finger. */
    fun more() {
        if (meaning == null) from = null
    }

    fun move(x: Float, y: Float): Meaning? {
        val (fromX, fromY) = from ?: return null
        if (meaning != null) return meaning
        val across = x - fromX
        val down = y - fromY
        if (max(abs(across), abs(down)) < slop) return null
        // Whatever it is now, it stays that until the finger is gone.
        if (down > abs(across)) meaning = Meaning.SHRINK else from = null
        return meaning
    }
}
