package io.github.gmwester.swaydown

import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.WebRequestError
import java.io.File
import java.io.IOException

/** The one page of the app. A window can come and go without it noticing. */
class YouTubePage(private val app: SwayDown) :
    GeckoSession.NavigationDelegate, GeckoSession.ProgressDelegate, GeckoSession.ContentDelegate {

    /** What the page asks of the window that shows it. */
    interface Window {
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

    /** The address that could not be loaded. */
    private var failed: String? = null

    /** The page's process has ended, and nobody has looked since. */
    private var gone = false

    init {
        session.navigationDelegate = this
        session.progressDelegate = this
        session.contentDelegate = this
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
    }
}
