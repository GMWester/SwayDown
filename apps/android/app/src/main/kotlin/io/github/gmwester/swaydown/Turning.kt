package io.github.gmwester.swaydown

/**
 * Whether a window is far smaller than its display, as only a floating one is. Android may tell of such a window's
 * shape when it is gone already, and nobody has turned the phone then.
 */
fun isSmall(window: Pair<Float, Float>, display: Pair<Float, Float>): Boolean = minOf(window.first, window.second) < minOf(display.first, display.second) * 0.6f

/** How the window is to be held. */
enum class Held { AS_THE_PHONE, SIDEWAYS, UPRIGHT }

/** What should happen now. Null leaves something as it is. */
data class Wish(val full: Boolean? = null, val held: Held? = null)

/**
 * When turning the phone fills the display with the video, and when it leaves it again. [follows] says
 * whether the person lets the display turn with the phone at all. Nothing in here knows Android.
 */
class Turning(private val follows: () -> Boolean) {
    private var full = false

    /** Full screen that was asked for upright. It has nothing to do with how the phone is held. */
    private var pulled = false
    private var windowSideways = false
    private var phoneSideways: Boolean? = null

    /** The window was turned from here. Once the phone is held like this, too, the window follows it again. */
    private var waits: Boolean? = null

    /** The window has turned. [ready] says whether a wide video is there to fill it. */
    fun window(sideways: Boolean, ready: Boolean): Wish {
        if (sideways == windowSideways) return Wish()
        windowSideways = sideways
        return when {
            waits != null || pulled -> Wish()
            sideways && !full && ready -> Wish(full = true)
            !sideways && full -> Wish(full = false)
            else -> Wish()
        }
    }

    /** The phone has turned in the hand, whatever the window does. */
    fun phone(sideways: Boolean): Wish {
        phoneSideways = sideways
        if (waits != sideways || !follows()) return Wish()
        waits = null
        return Wish(held = Held.AS_THE_PHONE)
    }

    /** The video fills the display now, or no longer. */
    fun full(on: Boolean, wide: Boolean, upright: Boolean = false): Wish {
        if (on == full) return Wish()
        full = on
        pulled = on && upright
        waits = null
        return when {
            on && (upright || windowSideways) -> Wish()
            on && !wide -> Wish(held = Held.UPRIGHT)
            on -> {
                waits = true
                Wish(held = Held.SIDEWAYS)
            }
            windowSideways && follows() && phoneSideways != false -> {
                waits = false
                Wish(held = Held.UPRIGHT)
            }
            else -> Wish(held = Held.AS_THE_PHONE)
        }
    }
}
