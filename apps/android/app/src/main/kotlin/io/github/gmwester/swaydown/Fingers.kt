package io.github.gmwester.swaydown

import java.util.Locale
import kotlin.math.abs
import kotlin.math.max

/** What a movement is for. */
enum class Meaning {
    /** Down on the video: it becomes small. */
    SHRINK,

    /** Down on what is below the video: it comes to the middle, for upright full screen. */
    PULL,

    /** Sideways on the video: to another time. */
    SEEK,

    /** A double tap with two fingers, on the right and on the left. */
    NEXT_CHAPTER,
    CHAPTER_BEFORE,

    /** Two fingers apart in full screen: the video fills all of it. */
    WIDEN,

    /** And together: the whole picture is there again. */
    NARROW,
}

/** Where a finger begins. */
enum class Spot { VIDEO, BELOW, FULL, ELSEWHERE }

/**
 * Finds out what fingers on the page with the video want, as soon as that is clear. YouTube's page gets
 * every touch until then, and keeps those that are its own: taps, holding, scrolling, and swiping up and
 * down for full screen. In dots of the window. Nothing in here knows Android.
 */
class Fingers(private val slop: Float) {
    private var began = Spot.ELSEWHERE
    private var spot = Spot.ELSEWHERE
    private var distance = 0f

    /** Where the first finger began. */
    var from = 0f to 0f
        private set
    private var seeks = false

    /** Two fingers are down and have not moved. */
    private var pair = false

    /** When two fingers tapped last. */
    private var lastPair = Long.MIN_VALUE

    /** Whether nothing below this finger is left to scroll back. The page answers a moment after the touch. */
    var free: Boolean? = null

    var meaning: Meaning? = null
        private set

    /** Whether the page has nothing to do with it any more. */
    val taken get() = meaning != null || (distance > 0 && (began == Spot.VIDEO || began == Spot.FULL))

    /**
     * How far a finger is from where it began, less the little that makes a movement of it. A phone may
     * notice a fast finger only when it is nearly there. What follows it must not lose that part.
     */
    fun gone(now: Float, from: Float): Float = (now - from).let { if (abs(it) <= slop) 0f else it - if (it > 0) slop else -slop }

    /** Whether a finger that leaves here may have pulled the video, and only the page's answer is missing. */
    fun waits(x: Float, y: Float): Boolean {
        val down = y - from.second
        return meaning == null && spot == Spot.BELOW && free == null && down >= slop && down > abs(x - from.first)
    }

    /** What was made of the last ones, in words. */
    fun told() = "from $from, began $began, now $spot, meant $meaning"

    /** The first finger. [seeks] says whether it may go sideways through the video from here. */
    fun down(x: Float, y: Float, on: Spot, seeks: Boolean = true) {
        began = on
        spot = on
        from = x to y
        this.seeks = seeks
        distance = 0f
        pair = false
        free = null
        meaning = null
    }

    /** One finger moves. */
    fun move(x: Float, y: Float): Meaning? {
        if (meaning != null) return meaning
        if (spot == Spot.ELSEWHERE || distance > 0) return null
        val across = x - from.first
        val down = y - from.second
        if (max(abs(across), abs(down)) < slop) return null
        // Whatever it is now, it stays that until the finger is gone.
        when {
            abs(across) >= abs(down) && spot != Spot.BELOW && seeks -> meaning = Meaning.SEEK
            down <= abs(across) || spot == Spot.FULL -> spot = Spot.ELSEWHERE
            spot == Spot.VIDEO -> meaning = Meaning.SHRINK
            free == true -> meaning = Meaning.PULL
            free == false -> spot = Spot.ELSEWHERE
        }
        return meaning
    }

    /** A second finger, this far from the first. */
    fun more(distance: Float) {
        if (meaning != null) return
        pair = (spot == Spot.VIDEO || spot == Spot.FULL) && this.distance == 0f && distance > 0
        // The first finger may have moved a little before the second one came.
        spot = if (began == Spot.FULL) Spot.FULL else Spot.ELSEWHERE
        this.distance = distance
    }

    /** Two fingers move, and are this far apart now. */
    fun apart(now: Float): Meaning? {
        if (abs(now - distance) > slop) pair = false
        if (meaning == null && spot == Spot.FULL && distance > 0) {
            if (now > distance * 1.2f) meaning = Meaning.WIDEN
            if (now < distance * 0.8f) meaning = Meaning.NARROW
        }
        return meaning
    }

    /** All fingers are gone again, the last one from here. */
    fun up(x: Float, middle: Float, time: Long): Meaning? {
        if (!pair || meaning != null) return null
        pair = false
        val double = lastPair != Long.MIN_VALUE && time - lastPair < DOUBLE
        lastPair = if (double) Long.MIN_VALUE else time
        return if (!double) null else if (x > middle) Meaning.NEXT_CHAPTER else Meaning.CHAPTER_BEFORE
    }

    private companion object {
        /** Between two taps that belong together, in milliseconds. */
        const val DOUBLE = 450L
    }
}

/** Where a finger that went this share of the display's width leads to, in seconds. */
fun seekTarget(at: Double, length: Double, share: Float): Double = (at + share * minOf(EDGE_TO_EDGE, length)).coerceIn(0.0, length)

private const val EDGE_TO_EDGE = 90.0

/** A time as YouTube writes it. */
fun clock(seconds: Double): String {
    val all = seconds.toLong()
    val (hours, minutes) = all / 3600 to all / 60 % 60
    val rest = "%02d".format(Locale.ROOT, all % 60)
    return if (hours > 0) "$hours:${"%02d".format(Locale.ROOT, minutes)}:$rest" else "$minutes:$rest"
}

fun difference(seconds: Double): String = (if (seconds < 0) "-" else "+") + clock(abs(seconds))
