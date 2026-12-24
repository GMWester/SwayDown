package io.github.gmwester.swaydown

import android.graphics.Color
import androidx.annotation.ColorRes
import org.json.JSONObject

/**
 * The colours of everything that is not a page of YouTube's. Those of the theme somebody picked, or else light
 * or dark as the phone is, and YouTube with it. SwayDown's part beside the pages works them out. They are kept
 * for the next start, which needs them before that part is there.
 */
class Look(private val app: SwayDown) {
    private var theme = app.settings.colors?.let { runCatching { JSONObject(it) }.getOrNull() }
    private val listeners = mutableSetOf<() -> Unit>()

    /** What lies on YouTube's page, or takes its place. */
    val page get() = of("--page", R.color.background)
    val ink get() = of("--ink", R.color.text)

    /** What lies above it, such as the small player. */
    val box get() = of("--ground", R.color.raised)
    val text get() = of("--text", R.color.text)
    val line get() = of("--line", R.color.edge)
    val accent get() = of("--accent", R.color.accent)

    /** SwayDown's own window. Without a theme it is green, whatever YouTube is. */
    val window get() = own("--ground") ?: GREEN
    val handle get() = own("--quiet") ?: PALE

    /** Whether the page is light, so that the phone's clock on it has to be dark. */
    val light get() = theme?.let { !it.optBoolean("dark") } ?: app.resources.getBoolean(R.bool.light)

    /** Whether pages are to be dark. Null leaves it to the phone. */
    val dark get() = theme?.optBoolean("dark")

    fun use(new: JSONObject?) {
        if (new?.toString() == theme?.toString()) return
        theme = new
        app.settings.colors = new?.toString()
        listeners.toList().forEach { it() }
    }

    fun listen(listener: () -> Unit) {
        listeners += listener
    }

    fun forget(listener: () -> Unit) {
        listeners -= listener
    }

    private fun of(name: String, @ColorRes phone: Int) = own(name) ?: app.getColor(phone)

    private fun own(name: String): Int? = theme?.optJSONObject("colors")?.optString(name)?.takeIf { it.startsWith("#") }?.let { runCatching { Color.parseColor(it) }.getOrNull() }

    private companion object {
        /** SwayDown's own colours, as its window has them. */
        val GREEN = Color.rgb(13, 59, 54)
        val PALE = Color.rgb(168, 207, 195)
    }
}
