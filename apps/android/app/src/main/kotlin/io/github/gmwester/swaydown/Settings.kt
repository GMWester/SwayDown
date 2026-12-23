package io.github.gmwester.swaydown

import android.content.Context
import androidx.core.content.edit

/** What SwayDown adds to YouTube. All of it can be switched off. */
enum class Switch(val key: String) {
    BLOCKING("blocking"),
    BACKGROUND("background"),
    PLAIN_LINKS("plainLinks"),
}

/** The person's choices. Everything is on until they say otherwise. */
class Settings(context: Context) {
    private val kept = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    /** Called after a switch was turned. */
    var changed: (Switch) -> Unit = {}

    operator fun get(switch: Switch): Boolean = kept.getBoolean(switch.key, true)

    operator fun set(switch: Switch, on: Boolean) {
        if (get(switch) == on) return
        kept.edit { putBoolean(switch.key, on) }
        changed(switch)
    }
}
