package io.github.gmwester.swaydown

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.widget.Toast
import androidx.core.net.toUri
import org.json.JSONObject
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.ExperimentalGeckoViewApi
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PermissionDelegate.ContentPermission
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebRequestError
import java.io.File
import java.io.IOException

/** Which of the app's two pages it is. */
enum class Role {
    /** YouTube itself. */
    BROWSE,

    /** The one above it, which only ever shows a video. */
    WATCH,
}

/** A page of YouTube. A window can come and go without it noticing. */
@OptIn(ExperimentalGeckoViewApi::class)
class Page(private val app: SwayDown, val role: Role) :
    GeckoSession.NavigationDelegate, GeckoSession.ProgressDelegate, GeckoSession.ContentDelegate, GeckoSession.PermissionDelegate,
    WebExtension.MessageDelegate, WebExtension.PortDelegate, Stage {

    /** What the page asks of whoever shows it. */
    interface Window {
        val activity: Activity

        /** YouTube could not be loaded, or now it could. */
        fun unreachable(yes: Boolean)

        /** Whether there is anything to see yet. */
        fun drawn(yes: Boolean)

        /** The video wants the whole display, or no longer. */
        fun fullScreen(yes: Boolean)

        /** A picture is moving, which nobody can watch on a dark display. */
        fun keepDisplayOn(yes: Boolean)

        /** The video on it, or YouTube's bar at the bottom, is somewhere else now. */
        fun moved()

        /** Whether the finger that touched the page last has nothing left to scroll back. */
        fun touched(free: Boolean)
    }

    val session = GeckoSession()

    var window: Window? = null
        set(shown) {
            field = shown
            if (shown == null) {
                // Asks for the latest state, which is kept as soon as it comes.
                if (session.isOpen) session.flushSessionState()
                return
            }
            shown.drawn(painted)
            shown.unreachable(failed != null)
            shown.fullScreen(fullScreen)
            shown.keepDisplayOn(moving)
            if (gone) comeBack(address)
        }

    /**
     * Whether the page goes on when no window shows it. The engine then takes it for visible, and so
     * does YouTube, which would stop the video otherwise.
     */
    var stayAwake = false
        set(on) {
            if (field == on) return
            field = on
            // The answer is whether a window went away meanwhile without the engine being told.
            val overdue = session.sessionPictureInPicture.setKeepActive(on)
            if (!on && overdue) session.setActive(false)
        }

    /** The window that showed the page is going. It takes the focus with it, and the page gets it back. */
    fun left() {
        if (stayAwake) session.setFocused(true)
    }

    private val sound get() = app.player.sounds.getValue(role)

    /** Where the page was and what was in it, for bringing it back. */
    private val saved = File(app.filesDir, "page.json")
    private var state: GeckoSession.SessionState? = null
    private var canGoBack = false
    var address = "about:blank"
        private set

    /** What the page calls itself, without YouTube's name. */
    override var title = ""
        private set

    /** SwayDown's part beside the page that is there now. */
    private var line: WebExtension.Port? = null

    /** The address that could not be loaded. */
    private var failed: String? = null

    /** Another address was asked for, and is not there yet. */
    private var leaving = false

    /** How often in a row uBlock Origin was late. */
    private var late = 0
    private var painted = false

    /** The picture of its video is moving. */
    var moving = false
        private set

    private var picture: Pair<Int, Int>? = null

    override var fullScreen = false
        private set
    override var wide = true
        private set
    override var place: Place? = null
        private set

    /** How high YouTube's bar at the bottom is, in Android's measure. */
    var bar = 0f
        private set

    /** The page's process has ended, and nobody has looked since. */
    private var gone = false

    /** The last step of signing in or out is on its way. */
    private var signs = false

    /** Somebody signed in or out on the other page. This one learns of it when it loads the next time. */
    var outdated = false

    init {
        session.navigationDelegate = this
        session.progressDelegate = this
        session.contentDelegate = this
        session.permissionDelegate = this
        session.promptDelegate = Prompts { window?.activity }
    }

    /** Opens a [link], the page from before when Android had ended the whole app meanwhile, or YouTube's first one. */
    fun begin(again: Boolean, link: String?) {
        if (session.isOpen) return
        if (again && link == null) state = read()
        comeBack(link)
    }

    /** Opens the page as it was. The engine tells its state only now and then, so the address may be newer. */
    private fun comeBack(address: String?) {
        gone = false
        session.open(app.engine.runtime)
        app.engine.whenReady {
            val before = state
            val shown = before?.shown()
            val newest = address?.takeIf(::isPage)
            if (before != null && shown != null) session.restoreState(before)
            if (shown == null || (newest != null && newest != shown)) session.loadUri(newest ?: START)
        }
    }

    /**
     * Shows another address, given in full or without YouTube's name. YouTube's own way of moving is
     * the faster one: it leaves the page in its place.
     */
    fun go(to: String) {
        went = SystemClock.uptimeMillis()
        val full = if (to.startsWith("/")) HOME + to else to
        val line = line
        when {
            !session.isOpen || gone -> {
                state = null
                comeBack(full)
            }
            line != null && to.startsWith("/") && failed == null && !outdated && app.settings[Switch.LAYER] ->
                line.postMessage(JSONObject().put("kind", "go").put("address", to))
            else -> {
                failed = null
                outdated = false
                leaving = true
                session.loadUri(full)
            }
        }
    }

    private var went = 0L

    /** Whether it was sent to another address only a moment ago. */
    val begins get() = SystemClock.uptimeMillis() - went < A_MOMENT

    /** Leaves room below the last entry, in Android's measure. */
    fun room(height: Float) {
        line?.postMessage(JSONObject().put("kind", "room").put("height", height.toDouble()))
    }

    /** YouTube's own is at the lower edge of the video, and higher up in full screen. */
    override fun lineHeight() = if (fullScreen) 96f else 44f

    /** As YouTube's own button does it. */
    override fun fillDisplay(on: Boolean) = order("full", on)

    override fun widen(on: Boolean) {
        app.settings.widens = on
        order("fill", on)
    }

    /** The video is to wait until somebody starts it. */
    fun rest() {
        line?.postMessage(JSONObject().put("kind", "rest"))
    }

    override fun chapter(next: Boolean) = order("chapter", next)

    private fun order(what: String, on: Boolean) {
        line?.postMessage(JSONObject().put("kind", what).put("on", on))
    }

    override fun order(what: String, to: Double?) {
        line?.postMessage(JSONObject().put("kind", "order").put("what", what).apply { if (to != null) put("to", to) })
    }

    /** The page in a state, if there is one. The engine begins with an empty page and tells the state of that, too. */
    private fun GeckoSession.SessionState.shown(): String? = runCatching { this[currentIndex].uri }.getOrNull()?.takeIf(::isPage)

    private fun isPage(address: String) = address.startsWith("https:")

    /** Shows what a switch has changed. */
    fun reload() {
        if (session.isOpen) session.reload()
    }

    /** False if there is nothing to go back to. */
    fun back(): Boolean {
        if (!canGoBack) return false
        failed = null
        leaving = true
        session.goBack()
        return true
    }

    fun tryAgain() {
        val address = failed ?: return
        failed = null
        session.loadUri(address)
    }

    /** Whether its address could not be loaded. */
    val missing get() = failed != null

    /** Nobody waits for it any longer. */
    fun giveUp() {
        failed = null
        window?.unreachable(false)
    }

    private fun read(): GeckoSession.SessionState? = try {
        GeckoSession.SessionState.fromString(saved.readText())
    } catch (_: IOException) {
        null
    }

    // What the engine tells

    override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) {
        this.canGoBack = canGoBack
    }

    override fun onSessionStateChange(session: GeckoSession, state: GeckoSession.SessionState) {
        if (state.shown() == null) return
        this.state = GeckoSession.SessionState(state)
        // Android may end the app while nobody looks. The page is there again afterwards. Of a video it
        // is enough to know which one, and that is remembered elsewhere.
        if (window != null || role == Role.WATCH) return
        try {
            saved.writeText(state.toString())
        } catch (_: IOException) {
            // Then it begins at the first page.
        }
    }

    override fun onTitleChange(session: GeckoSession, title: String?) {
        this.title = title.orEmpty().removeSuffix("YouTube").removeSuffix(" - ")
        app.player.changed()
    }

    override fun onLocationChange(session: GeckoSession, url: String?, perms: List<ContentPermission>, hasUserGesture: Boolean) {
        address = url ?: "about:blank"
        leaving = false
        window?.moved()
        if (signs) app.pages.signedIn(this)
        signs = false
        // The page's own scripts hand over what belongs to the other one. Should YouTube find a way past them:
        if (app.pages.belongsElsewhere(this, address)) {
            app.pages.open(address)
            if (canGoBack) session.goBack()
        }
    }

    override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
        // Leads on at once, so that the page never says it was there.
        if (isSigningIn(request.uri)) signs = true
        // The app itself asked for it.
        if (request.isDirectNavigation) return null
        when (decideNavigation(address, request.uri)) {
            Decision.STAY -> when {
                app.pages.belongsElsewhere(this, request.uri) -> app.pages.open(request.uri)
                request.target == GeckoSession.NavigationDelegate.TARGET_WINDOW_CURRENT -> return null
                // A new window opens in the same place.
                else -> session.loadUri(request.uri)
            }
            Decision.BROWSER -> openOutside(externalTarget(request.uri))
            Decision.REFUSE -> {}
        }
        return GeckoResult.deny()
    }

    /** Lets somebody hide something: what they point at, or what they have just pressed for long. */
    fun pick(pressed: Boolean) {
        line?.postMessage(JSONObject().put("kind", "pick").put("pressed", pressed))
    }

    /** Somebody pressed a link or a picture for long. */
    override fun onContextMenu(session: GeckoSession, screenX: Int, screenY: Int, element: GeckoSession.ContentDelegate.ContextElement) {
        val activity = window?.activity ?: return
        val link = element.linkUri
        // A finger that rests on a video is YouTube's double speed.
        if (link == null && element.type == GeckoSession.ContentDelegate.ContextElement.TYPE_VIDEO) return
        val plain = link?.let(::plainLink)
        val choices = (if (link == null || plain == null) emptyList() else choicesFor(activity, link, plain)) + (R.string.hide_this to { pick(pressed = true) })
        AlertDialog.Builder(activity)
            .setItems(choices.map { (words) -> activity.getString(words) }.toTypedArray()) { _, which -> choices[which].second() }
            .show()
    }

    /** What can be done with a video or a playlist. */
    private fun choicesFor(activity: Activity, link: String, plain: String): List<Pair<Int, () -> Unit>> {
        val shared = if (app.settings[Switch.PLAIN_LINKS]) plain else link
        return listOf(
            R.string.download to { app.engine.look(link) },
            R.string.copy_link to {
                activity.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(null, shared))
                // Newer versions of Android say so themselves.
                if (Build.VERSION.SDK_INT < 33) Toast.makeText(activity, R.string.copied, Toast.LENGTH_SHORT).show()
            },
            R.string.share to {
                activity.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, shared), null))
            },
        )
    }

    private fun openOutside(link: String) {
        val activity = window?.activity ?: return
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, link.toUri()).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(activity, R.string.no_browser, Toast.LENGTH_LONG).show()
        }
    }

    /** Pages that stay in the app may play and store. None of them needs to know where the person is. */
    override fun onContentPermissionRequest(session: GeckoSession, perm: ContentPermission): GeckoResult<Int> =
        GeckoResult.fromValue(if (perm.permission in ALLOWED) ContentPermission.VALUE_ALLOW else ContentPermission.VALUE_DENY)

    override fun onAndroidPermissionsRequest(session: GeckoSession, permissions: Array<String>?, callback: GeckoSession.PermissionDelegate.Callback) =
        callback.reject()

    override fun onMediaPermissionRequest(
        session: GeckoSession,
        uri: String,
        video: Array<GeckoSession.PermissionDelegate.MediaSource>?,
        audio: Array<GeckoSession.PermissionDelegate.MediaSource>?,
        callback: GeckoSession.PermissionDelegate.MediaCallback,
    ) = callback.reject()

    override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
        // Only the kind of problem, not the address.
        app.diary.note("YouTube could not be loaded (${error.category}, ${error.code})")
        failed = uri ?: START
        leaving = false
        window?.unreachable(true)
        return null
    }

    // What SwayDown's part beside the page tells

    override fun onConnect(port: WebExtension.Port) {
        line = port
        port.setDelegate(this)
        app.pages.connected(this)
    }

    override fun onDisconnect(port: WebExtension.Port) {
        if (line !== port) return
        line = null
        // The page is gone, and its video with it. The next one may bring another.
        if (role == Role.BROWSE || app.pages.stage === this) sound.empty()
    }

    override fun onPortMessage(message: Any, port: WebExtension.Port) {
        if (port !== line) return
        val told = message as? JSONObject ?: return
        val kind = told.optString("kind")
        if (role == Role.WATCH && app.pages.stage !== this && kind in setOf("video", "empty", "about", "place")) {
            // A saved video is on. This one may have begun just then.
            if (told.optBoolean("playing")) order("pause", null)
            return
        }
        when (kind) {
            "video" -> {
                val playing = told.optBoolean("playing")
                video(playing, told.optInt("width"), told.optInt("height"), told.optInt("drawn"), told.optInt("dropped"))
                val length = if (told.isNull("length")) null else told.optDouble("length")
                sound.video(playing, told.optBoolean("sound"), told.optDouble("at", 0.0), length, told.optDouble("speed", 1.0).toFloat())
            }
            "empty" -> {
                moves(false)
                sound.empty()
            }
            "about" -> sound.about(told.optString("title"), told.optString("channel"), if (told.isNull("picture")) null else told.optString("picture"), told.optBoolean("next"), told.optBoolean("previous"))
            "fixes" -> fixes(told.optBoolean("there"))
            "trouble" -> app.diary.note(if (told.optString("what") == "waiting") "The video waited ${told.optInt("seconds")} s for data" else "The video could not go on (error ${told.optInt("code")})")
            "place" -> {
                fun part(name: String) = told.optDouble(name).toFloat()
                place = Place(part("x"), part("y"), part("width"), part("height"))
                window?.moved()
            }
            "finger" -> window?.touched(told.optBoolean("free"))
            "bar" -> {
                bar = told.optDouble("height").toFloat()
                window?.moved()
            }
            "open" -> app.pages.open(told.optString("address"), told.optString("picture").takeIf { it.startsWith("https:") })
        }
    }

    /** Whether uBlock Origin's fixes were in the page before anything else. */
    private fun fixes(there: Boolean) {
        if (there) {
            late = 0
        } else if (app.settings[Switch.BLOCKING]) {
            app.diary.note(if (late < 3) "uBlock Origin was late, the page is loaded again" else "The page is without uBlock Origin's fixes")
            // The next page has them, and it may be on its way already. Should they ever go by another name,
            // this must not go on for ever.
            if (late++ < 3) Handler(Looper.getMainLooper()).postDelayed({ if (!leaving) reload() }, 100)
        }
    }

    private fun video(playing: Boolean, width: Int, height: Int, drawn: Int, dropped: Int) {
        if (width > 0 && height > 0) {
            wide = width > height
            // Once for every video and every change of its quality, and once when it stops.
            val now = if (playing) width to height else null
            if (picture != now) app.diary.note("Picture $width x $height, $drawn frames shown, $dropped left out")
            picture = now
        }
        moves(playing && width > 0)
    }

    private fun moves(yes: Boolean) {
        moving = yes
        window?.keepDisplayOn(yes)
    }

    override fun onPageStart(session: GeckoSession, url: String) = moves(false)

    override fun onFirstContentfulPaint(session: GeckoSession) = drawn(true)

    private fun drawn(yes: Boolean) {
        painted = yes
        window?.drawn(yes)
    }

    override fun onFullScreen(session: GeckoSession, fullScreen: Boolean) {
        this.fullScreen = fullScreen
        window?.fullScreen(fullScreen)
    }

    override fun onPageStop(session: GeckoSession, success: Boolean) {
        if (success && failed == null) window?.unreachable(false)
    }

    override fun onKill(session: GeckoSession) = ended("Android ended a page to save memory")

    override fun onCrash(session: GeckoSession) = ended("A page crashed")

    private fun ended(why: String) {
        app.diary.note(why)
        gone = true
        line = null
        drawn(false)
        moves(false)
        if (role == Role.BROWSE || app.pages.stage === this) sound.empty()
        if (fullScreen) onFullScreen(session, false)
        if (window != null) comeBack(address)
    }

    private companion object {
        const val HOME = "https://m.youtube.com"
        const val START = "$HOME/"

        /** So long a new video may take to begin, in milliseconds. */
        const val A_MOMENT = 4_000L
        val ALLOWED = setOf(
            GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_AUDIBLE,
            GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_INAUDIBLE,
            GeckoSession.PermissionDelegate.PERMISSION_PERSISTENT_STORAGE,
            GeckoSession.PermissionDelegate.PERMISSION_STORAGE_ACCESS,
            // Films with copy protection.
            GeckoSession.PermissionDelegate.PERMISSION_MEDIA_KEY_SYSTEM_ACCESS,
        )
    }
}
