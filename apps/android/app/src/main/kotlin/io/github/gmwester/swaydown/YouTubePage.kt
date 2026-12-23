package io.github.gmwester.swaydown

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.widget.Toast
import androidx.core.net.toUri
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.ExperimentalGeckoViewApi
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PermissionDelegate.ContentPermission
import org.mozilla.geckoview.WebRequestError
import java.io.File
import java.io.IOException

/** The one page of the app. A window can come and go without it noticing. */
@OptIn(ExperimentalGeckoViewApi::class)
class YouTubePage(private val app: SwayDown) :
    GeckoSession.NavigationDelegate, GeckoSession.ProgressDelegate, GeckoSession.ContentDelegate, GeckoSession.PermissionDelegate {

    /** What the page asks of the window that shows it. */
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
    }

    val session = GeckoSession()

    var window: Window? = null
        set(shown) {
            field = shown
            val dark = !app.getSystemService(PowerManager::class.java).isInteractive
            app.diary.note(if (shown != null) "On the display" else if (dark) "Off the display, which is dark" else "Off the display")
            if (shown == null) {
                if (!app.settings[Switch.BACKGROUND]) app.stopPlaying()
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

    /** Where the page was and what was in it, for bringing it back. */
    private val saved = File(app.filesDir, "page.json")
    private var state: GeckoSession.SessionState? = null
    private var canGoBack = false
    private var address = "about:blank"

    /** The address that could not be loaded. */
    private var failed: String? = null

    /** How often in a row uBlock Origin was late. */
    private var late = 0
    private var painted = false
    private var fullScreen = false
    private var moving = false
    private var picture: Pair<Int, Int>? = null

    /** The shape of the latest video. */
    var wide = true
        private set

    /** The page's process has ended, and nobody has looked since. */
    private var gone = false

    init {
        session.navigationDelegate = this
        session.progressDelegate = this
        session.contentDelegate = this
        session.permissionDelegate = this
        session.promptDelegate = Prompts { window?.activity }
        session.mediaSessionDelegate = app.player
    }

    /** Opens YouTube, or the page from before when Android had ended the whole app meanwhile. */
    fun begin(again: Boolean) {
        if (session.isOpen) return
        app.diary.note(if (again) "SwayDown started again, with the page from before" else "SwayDown started")
        if (again) state = read()
        comeBack(null)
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

    /** The page in a state, if there is one. The engine begins with an empty page and tells the state of that, too. */
    private fun GeckoSession.SessionState.shown(): String? = runCatching { this[currentIndex].uri }.getOrNull()?.takeIf(::isPage)

    private fun isPage(address: String) = address.startsWith("https:")

    /** Shows what a switch has changed. */
    fun reload() {
        if (session.isOpen) session.reload()
    }

    /** False if there is nothing to go back to. */
    fun back(): Boolean {
        if (fullScreen) {
            session.exitFullScreen()
            return true
        }
        if (!canGoBack) return false
        failed = null
        session.goBack()
        return true
    }

    fun tryAgain() {
        val address = failed ?: return
        failed = null
        session.loadUri(address)
    }

    private fun read(): GeckoSession.SessionState? = try {
        GeckoSession.SessionState.fromString(saved.readText())
    } catch (_: IOException) {
        null
    }

    override fun onCanGoBack(session: GeckoSession, canGoBack: Boolean) {
        this.canGoBack = canGoBack
    }

    override fun onSessionStateChange(session: GeckoSession, state: GeckoSession.SessionState) {
        if (state.shown() == null) return
        this.state = GeckoSession.SessionState(state)
        // Android may end the app while nobody looks. The page is there again afterwards.
        if (window != null) return
        try {
            saved.writeText(state.toString())
        } catch (_: IOException) {
            // Then it begins at the first page.
        }
    }

    override fun onLocationChange(session: GeckoSession, url: String?, perms: List<ContentPermission>, hasUserGesture: Boolean) {
        address = url ?: "about:blank"
    }

    override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? {
        // The app itself asked for it.
        if (request.isDirectNavigation) return null
        when (decideNavigation(address, request.uri)) {
            Decision.STAY -> {
                if (request.target == GeckoSession.NavigationDelegate.TARGET_WINDOW_CURRENT) return null
                // There is one page, so a new window opens in it.
                session.loadUri(request.uri)
            }
            Decision.BROWSER -> openOutside(externalTarget(request.uri))
            Decision.REFUSE -> {}
        }
        return GeckoResult.deny()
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
        window?.unreachable(true)
        return null
    }

    /** Whether uBlock Origin's fixes were in the page before anything else, told by SwayDown's part beside it. */
    fun fixes(there: Boolean) {
        if (there) {
            late = 0
        } else if (app.settings[Switch.BLOCKING]) {
            app.diary.note(if (late < 3) "uBlock Origin was late, the page is loaded again" else "The page is without uBlock Origin's fixes")
            // The next page has them. Should they ever go by another name, this must not go on for ever.
            if (late++ < 3) Handler(Looper.getMainLooper()).postDelayed(::reload, 100)
        }
    }

    /** How the video is doing, told by SwayDown's part beside the page. */
    fun video(playing: Boolean, width: Int, height: Int, drawn: Int, dropped: Int) {
        if (width > 0 && height > 0) {
            wide = width > height
            // Once for every video and every change of its quality, and once when it stops.
            val now = if (playing) width to height else null
            if (picture != now) app.diary.note("Picture $width x $height, $drawn frames shown, $dropped left out")
            picture = now
        }
        moves(playing && width > 0)
    }

    fun trouble(what: String, code: Int, seconds: Int) =
        app.diary.note(if (what == "waiting") "The video waited $seconds s for data" else "The video could not go on (error $code)")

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

    override fun onKill(session: GeckoSession) = ended("Android ended the page to save memory")

    override fun onCrash(session: GeckoSession) = ended("The page crashed")

    private fun ended(why: String) {
        app.diary.note(why)
        gone = true
        drawn(false)
        moves(false)
        if (fullScreen) onFullScreen(session, false)
        if (window != null) comeBack(address)
    }

    private companion object {
        const val START = "https://m.youtube.com/"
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
