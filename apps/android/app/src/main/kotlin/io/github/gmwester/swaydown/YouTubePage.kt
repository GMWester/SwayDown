package io.github.gmwester.swaydown

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.widget.Toast
import androidx.core.net.toUri
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoSession.PermissionDelegate.ContentPermission
import org.mozilla.geckoview.WebRequestError
import java.io.File
import java.io.IOException

/** The one page of the app. A window can come and go without it noticing. */
class YouTubePage(private val app: SwayDown) :
    GeckoSession.NavigationDelegate, GeckoSession.ProgressDelegate, GeckoSession.ContentDelegate, GeckoSession.PermissionDelegate {

    /** What the page asks of the window that shows it. */
    interface Window {
        val activity: Activity

        /** YouTube could not be loaded, or now it could. */
        fun unreachable(yes: Boolean)
    }

    val session = GeckoSession()

    var window: Window? = null
        set(shown) {
            field = shown
            if (shown == null) return
            shown.unreachable(failed != null)
            if (gone) comeBack()
        }

    /** Where the page was and what was in it, for bringing it back. */
    private val saved = File(app.filesDir, "page.json")
    private var state: GeckoSession.SessionState? = null
    private var canGoBack = false
    private var address = "about:blank"

    /** The address that could not be loaded. */
    private var failed: String? = null

    /** The page's process has ended, and nobody has looked since. */
    private var gone = false

    init {
        session.navigationDelegate = this
        session.progressDelegate = this
        session.contentDelegate = this
        session.permissionDelegate = this
        session.promptDelegate = Prompts { window?.activity }
    }

    /** Opens YouTube, or the page from before when Android had ended the whole app meanwhile. */
    fun begin(again: Boolean) {
        if (session.isOpen) return
        if (again) state = read()
        comeBack()
    }

    private fun comeBack() {
        gone = false
        session.open(app.engine.runtime)
        when (val before = state) {
            null -> session.loadUri(START)
            else -> session.restoreState(before)
        }
    }

    /** False if there is nothing to go back to. */
    fun back(): Boolean {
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

    /** Keeps the page for the case that Android ends the app while nobody looks. */
    fun keep() {
        try {
            state?.let { saved.writeText(it.toString()) }
        } catch (_: IOException) {
            // Then it begins at the first page.
        }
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
        this.state = GeckoSession.SessionState(state)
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

    override fun onPageStop(session: GeckoSession, success: Boolean) {
        if (success && failed == null) window?.unreachable(false)
    }

    override fun onKill(session: GeckoSession) = ended("Android ended the page to save memory")

    override fun onCrash(session: GeckoSession) = ended("The page crashed")

    private fun ended(why: String) {
        app.diary.note(why)
        gone = true
        if (window != null) comeBack()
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
