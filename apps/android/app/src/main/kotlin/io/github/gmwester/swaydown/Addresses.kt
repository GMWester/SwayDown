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

/**
 * The page on YouTube that plays the video of an address, with everything else the address says, or
 * null when it is not the address of a video. Shorts and YouTube Music have players of their own. The
 * page's scripts have the same rule in packages/core/src/youtube-url.ts.
 */
fun videoIn(link: String): String? {
    if (link.startsWith("/")) return videoIn("https://m.youtube.com$link")
    val address = Address.of(link) ?: return null
    if (!address.isYouTube || address.host == "music.youtube.com" || address.scheme !in setOf("https", "http")) return null
    val parts = address.path.split("/").filter { it.isNotEmpty() }
    val id = when {
        address.host == "youtu.be" -> parts.firstOrNull()
        parts.firstOrNull() == "watch" -> address.asked("v")
        parts.firstOrNull() in setOf("live", "embed") -> parts.getOrNull(1)
        else -> null
    }
    if (id == null || !Regex("[\\w-]+").matches(id)) return null
    if (address.path == "/watch") return "/watch?${address.query}"
    return "/watch?v=$id" + if (address.query.isEmpty()) "" else "&${address.query}"
}

/**
 * The address on the web of a link another app has for YouTube, also in the forms only YouTube's own app
 * knows. Null for anything that is not YouTube.
 */
fun webAddress(link: String): String? {
    val address = Address.of(link) ?: return null
    if (address.scheme == "https" || address.scheme == "http") {
        val known = address.host in setOf("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be")
        return if (known) "https" + link.substring(link.indexOf(':')) else null
    }
    if (address.scheme !in setOf("vnd.youtube", "vnd.youtube.launch", "youtube")) return null
    val rest = link.substringAfter(':').trimStart('/')
    val inside = Regex("^(?:(?:www|m)\\.)?youtube\\.com/?").find(rest)
    return when {
        rest.isEmpty() -> "https://m.youtube.com/"
        inside != null -> "https://m.youtube.com/" + rest.substring(inside.range.last + 1)
        rest.startsWith("watch?") -> "https://m.youtube.com/$rest"
        // The id of a video, and what goes with it.
        Regex("^[\\w-]{11}($|[?&#])").containsMatchIn(rest) -> "https://m.youtube.com/watch?v=" + rest.replaceFirst('?', '&')
        else -> null
    }
}

/** The link to a video or a playlist with nothing else in it. Null for any other page. */
fun plainLink(link: String): String? {
    val address = Address.of(link)?.takeIf { it.isYouTube } ?: return null
    val (first, second) = address.path.split('/').filter { it.isNotEmpty() }.let { it.getOrNull(0) to it.getOrNull(1) }
    val video = when {
        address.host == "youtu.be" -> first
        first in setOf("shorts", "live", "embed") -> second
        else -> address.asked("v")
    }
    val list = address.asked("list")
    fun usable(id: String?) = id != null && Regex("[\\w-]+").matches(id)
    return when {
        usable(video) -> "https://www.youtube.com/watch?v=$video"
        first == "playlist" && usable(list) -> "https://www.youtube.com/playlist?list=$list"
        else -> null
    }
}

/** Shorts fill the whole display with black around them, and YouTube has no bar at the bottom there. */
fun isShort(link: String): Boolean = Address.of(link)?.let { it.isYouTube && it.path.startsWith("/shorts/") } ?: false

/** A page of YouTube's site for phones, and no step of signing in. */
fun isPlainPage(link: String): Boolean {
    val address = Address.of(link) ?: return false
    return address.scheme == "https" && address.host in setOf("m.youtube.com", "www.youtube.com", "youtube.com") && address.path != "/signin" && !address.leavesYouTube
}

/** The step on YouTube that signs somebody in or out. */
fun isSigningIn(link: String): Boolean = Address.of(link)?.let {
    it.isYouTube && ((it.path == "/signin" && it.asked("action_handle_signin") == "true") || it.path == "/logout")
} ?: false

/** The address to open outside: past YouTube's click counter. */
fun externalTarget(link: String): String {
    val address = Address.of(link) ?: return link
    if (!address.isYouTube || !address.leavesYouTube) return link
    val target = address.asked("q") ?: return link
    return if (Address.of(target)?.scheme in setOf("https", "http")) target.replace(" ", "%20") else link
}

/** The parts of an address. Java's own parser refuses characters that are common in real ones. */
private class Address(val scheme: String, val host: String, val path: String, val query: String) {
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
