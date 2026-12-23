package io.github.gmwester.swaydown

import java.net.URLDecoder

// What stays in the app and what opens in the person's browser. The desktop app has the same rules
// in apps/desktop/src/main/navigation.ts, and tests/fixtures/addresses.json holds both to them.

enum class Decision { STAY, BROWSER, REFUSE }

/** Decides about a page change. */
fun decideNavigation(current: String, target: String): Decision {
    val address = Address.of(target) ?: return Decision.REFUSE
    if (address.scheme == "mailto") return Decision.BROWSER
    if (address.scheme != "https" && address.scheme != "http") return Decision.REFUSE

    if (address.isYouTube) return if (address.leavesYouTube) Decision.BROWSER else Decision.STAY
    if (address.isGoogleSignIn) return Decision.STAY
    // The only way off YouTube inside this app is signing in, and a work or school account does
    // that on its organisation's page. Never without encryption.
    val from = Address.of(current)
    if (from?.scheme == "https" && !from.isYouTube) return if (address.scheme == "https") Decision.STAY else Decision.REFUSE
    return Decision.BROWSER
}

/** The address to open outside: past YouTube's click counter. */
fun externalTarget(link: String): String {
    val address = Address.of(link) ?: return link
    if (!address.isYouTube || !address.leavesYouTube) return link
    val target = address.asked("q") ?: return link
    return if (Address.of(target)?.scheme in setOf("https", "http")) target.replace(" ", "%20") else link
}

/** The parts of an address. Java's own parser refuses characters that are common in real ones. */
private class Address(val scheme: String, private val host: String, private val path: String, private val query: String) {
    val isYouTube = host == "youtu.be" || Regex("(^|.*\\.)youtube(-nocookie)?\\.com").matches(host)

    val leavesYouTube get() = path == "/redirect" && Regex("(^|&)q=").containsMatchIn(query)

    /** Google pages that are part of signing in, or of proving to be a person. */
    val isGoogleSignIn
        get() = scheme == "https" && (
            Regex("accounts\\.google(\\.[a-z]{2,3}){1,2}").matches(host) ||
                host in setOf("myaccount.google.com", "gds.google.com", "consent.google.com") ||
                (host == "www.google.com" && Regex("/(sorry|recaptcha|accounts)/.*").matches(path))
            )

    fun asked(name: String): String? = query.split("&").firstOrNull { it.startsWith("$name=") }?.let {
        try {
            URLDecoder.decode(it.substringAfter("="), "UTF-8")
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    companion object {
        private val SHAPE = Regex("^([a-zA-Z][a-zA-Z0-9+.-]*):(?://(?:[^/?#@\\\\]*@)?(\\[[^]]*]|[^/?#:\\\\]*)(?::\\d*)?)?([^?#]*)(?:\\?([^#]*))?")

        fun of(link: String): Address? = SHAPE.find(link)?.destructured?.let { (scheme, host, path, query) ->
            Address(scheme.lowercase(), host.lowercase(), path, query)
        }
    }
}
