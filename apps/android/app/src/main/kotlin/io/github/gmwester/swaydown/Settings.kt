package io.github.gmwester.swaydown

import android.content.Context
import androidx.core.content.edit

/** What SwayDown adds to YouTube, all of which can be switched off, and what of YouTube need not be there. */
enum class Switch(val key: String) {
    BLOCKING("blocking"),
    BACKGROUND("background"),
    PLAIN_LINKS("plainLinks"),

    /** A video on a page of its own above YouTube. */
    LAYER("layer"),

    /** A video in a window above other apps. Only the app itself has to do with it, not its pages. */
    FLOATING("floating"),

    /** Without the site's buttons for YouTube's own app. */
    NO_OPEN_APP("noOpenApp"),

    // In YouTube's bar at the bottom.
    SHORTS("shorts"),
    SUBSCRIPTIONS("subscriptions"),
}

/** The person's choices. Everything is on until they say otherwise. */
class Settings(private val app: SwayDown) {
    private val kept = app.getSharedPreferences("settings", Context.MODE_PRIVATE)

    /** Called after a switch was turned. */
    var changed: (Switch) -> Unit = {}

    /** Whether a video fills the display to every edge in full screen. Chosen with two fingers, for all videos. */
    var widens: Boolean
        get() = kept.getBoolean("widens", false)
        set(on) = kept.edit { putBoolean("widens", on) }

    operator fun get(switch: Switch): Boolean = kept.getBoolean(switch.key, true)

    operator fun set(switch: Switch, on: Boolean) {
        if (get(switch) == on) return
        kept.edit { putBoolean(switch.key, on) }
        app.diary.note("${switch.key} switched ${if (on) "on" else "off"}")
        changed(switch)
    }
}
