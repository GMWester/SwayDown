package io.github.gmwester.swaydown

import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sign

// Where a video is while it changes its size, and where it comes to rest. In dots of the window.
// Nothing in here knows Android, so all of it can be tried without a phone.

data class Box(val left: Float, val top: Float, val right: Float, val bottom: Float) {
    val width get() = right - left
    val height get() = bottom - top

    fun contains(x: Float, y: Float) = x >= left && x < right && y >= top && y < bottom
}

/** The video in the small player: as high as the player, and as wide as its shape makes it. */
fun smallBox(video: Box, left: Float, floor: Float, height: Float): Box =
    Box(left, floor - height, left + height * video.width / video.height, floor)

/** The video on its way from large (0) to small (1). */
fun between(large: Box, small: Box, progress: Float): Box {
    val share = progress.coerceIn(0f, 1f)
    // Exactly at the ends, whatever the arithmetic makes of it.
    if (share == 0f) return large
    if (share == 1f) return small
    fun mix(from: Float, to: Float) = from + (to - from) * share
    return Box(mix(large.left, small.left), mix(large.top, small.top), mix(large.right, small.right), mix(large.bottom, small.bottom))
}

/** The video in the middle of the display, as wide as the display allows. */
fun middleBox(video: Box, width: Float, height: Float): Box {
    val scale = minOf(width / video.width, height / video.height)
    val across = video.width * scale / 2
    val down = video.height * scale / 2
    return Box(width / 2 - across, height / 2 - down, width / 2 + across, height / 2 + down)
}

/** The shape of a floating window for a video. Android allows none that is more than 2.39 times as long as wide. */
fun floatingShape(video: Box): Pair<Int, Int> = (video.width / video.height).coerceIn(1 / 2.38f, 2.38f).times(1000).roundToInt() to 1000

/** Whether a video that was pulled down goes on to the middle when the finger lets go. */
fun isPulled(share: Float, speed: Float): Boolean = if (abs(speed) > THROWN) speed > 0 else share > 0.4f

/** Large or small, when the finger lets go. The speed is in whole ways per second, down is positive. */
fun restAfter(progress: Float, speed: Float): Shown = when {
    speed > THROWN -> Shown.SMALL
    speed < -THROWN -> Shown.LARGE
    progress > 0.5f -> Shown.SMALL
    else -> Shown.LARGE
}

/** Whether a small player that was pushed to a side is gone. In widths of the display, and per second. */
fun isAway(share: Float, speed: Float): Boolean = when {
    abs(speed) > THROWN * 1.5f -> sign(speed) == sign(share) || share == 0f
    else -> abs(share) > 0.35f
}

private const val THROWN = 1f
