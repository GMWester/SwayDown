package io.github.gmwester.swaydown

/**
 * How fast a finger is when it lets go: how far it went in the last moment. Android has a measure of its own,
 * but that draws a curve through the last movements, and takes a finger that stops suddenly for one on its way
 * back. Nothing in here knows Android.
 */
class Pace {
    private class Spot(val time: Long, val x: Float, val y: Float)

    private val last = ArrayDeque<Spot>()

    /** The finger is here now. The time is in milliseconds. */
    fun at(time: Long, x: Float, y: Float) {
        last.addLast(Spot(time, x, y))
        // The latest one before that moment stays, to measure from.
        while (last.size > 2 && last[1].time <= time - MOMENT) last.removeFirst()
    }

    /** In dots per second. Right and down are positive. */
    val across get() = over { it.x }
    val down get() = over { it.y }

    private fun over(place: (Spot) -> Float): Float {
        val (from, to) = (last.firstOrNull() ?: return 0f) to last.last()
        return if (to.time == from.time) 0f else (place(to) - place(from)) * 1000 / (to.time - from.time)
    }

    private companion object {
        const val MOMENT = 60L
    }
}
