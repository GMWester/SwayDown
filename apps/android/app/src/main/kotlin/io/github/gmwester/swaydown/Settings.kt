package io.github.gmwester.swaydown

import android.content.Context
import android.content.pm.PackageManager
import androidx.annotation.StringRes
import androidx.core.content.edit

/** What SwayDown adds to YouTube, all of which can be switched off, and what of YouTube need not be there. */
enum class Switch(val key: String, @StringRes val title: Int, @StringRes val why: Int? = null) {
    BLOCKING("blocking", R.string.blocking, R.string.blocking_why),
    BACKGROUND("background", R.string.background, R.string.background_why),
    PLAIN_LINKS("plainLinks", R.string.plain_links, R.string.plain_links_why),

    /** A video on a page of its own above YouTube. */
    LAYER("layer", R.string.layer, R.string.layer_why),

    /** A video in a window above other apps. Only the app itself has to do with it, not its pages. */
    FLOATING("floating", R.string.floating, R.string.floating_why),

    /** SwayDown's button below a video. */
    DOWNLOADS("downloads", R.string.download_button, R.string.download_button_why),

    /** The way to custom feeds, for those who have them. */
    FEEDS("feeds", R.string.feeds, R.string.feeds_why),

    /** Without the site's buttons for YouTube's own app. */
    NO_OPEN_APP("noOpenApp", R.string.no_open_app, R.string.no_open_app_why),

    // In YouTube's bar at the bottom.
    SHORTS("shorts", R.string.shorts),
    SUBSCRIPTIONS("subscriptions", R.string.subscriptions),
    ;

    val inBar get() = this == SHORTS || this == SUBSCRIPTIONS

    companion object {
        /** Those that mean something on this phone. */
        fun here(context: Context) = entries.filter { it != FLOATING || context.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }
    }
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

    /** Whether somebody was asked if a notification may show the downloads. Once is enough. */
    var askedToTell: Boolean
        get() = kept.getBoolean("askedToTell", false)
        set(yes) = kept.edit { putBoolean("askedToTell", yes) }

    /** The theme somebody picked and its colours, as SwayDown's part beside the pages tells them. */
    var look: String?
        get() = kept.getString("look", null)
        set(new) = kept.edit { putString("look", new) }
    var colors: String?
        get() = kept.getString("colors", null)
        set(new) = kept.edit { putString("colors", new) }

    operator fun get(switch: Switch): Boolean = kept.getBoolean(switch.key, true)

    operator fun set(switch: Switch, on: Boolean) {
        if (get(switch) == on) return
        kept.edit { putBoolean(switch.key, on) }
        app.diary.note("${switch.key} switched ${if (on) "on" else "off"}")
        changed(switch)
    }
}
