package io.github.gmwester.swaydown

/** Where the picture of a video is on its page, in Android's measure, which is also the page's. */
data class Place(val x: Float, val y: Float, val width: Float, val height: Float)

/** What the layer above YouTube shows: YouTube's own page of a video, or a saved one in the app's player. */
interface Stage {
    /** Where the picture is. Null until there is one. */
    val place: Place?

    /** Whether the latest video is wider than high. */
    val wide: Boolean
    val fullScreen: Boolean

    /** What to call it as long as nothing better is known. */
    val title: String

    /** How far up from the lower edge of the picture a finger is meant for the time line, in Android's measure. */
    fun lineHeight(): Float

    /** Fills the display with the video, or leaves that. */
    fun fillDisplay(on: Boolean)

    /** Whether a video in full screen may lose its edges to leave no bars. */
    fun widen(on: Boolean)

    /** The next chapter of the video, or this one's start and then the one before. */
    fun chapter(next: Boolean)

    /** What was pressed on the lock screen, or in the small player. */
    fun order(what: String, to: Double? = null)
}
