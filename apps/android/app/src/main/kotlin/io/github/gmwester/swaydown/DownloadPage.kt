package io.github.gmwester.swaydown

import android.app.Activity
import android.net.Uri
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession

/** SwayDown's window for downloads. It is a page of the extension, and a [Sheet] shows it above YouTube. */
class DownloadPage(private val app: SwayDown) : GeckoSession.NavigationDelegate, GeckoSession.ContentDelegate {
    /** What the page asks of whoever shows it. */
    interface Window {
        val activity: Activity
        fun open(yes: Boolean)

        /** Lets somebody pick a folder. Null when they changed their mind. */
        fun pickFolder(then: (Uri?) -> Unit)

        /** Asks whether SwayDown may save files, where Android wants to know that. */
        fun mayWrite(then: () -> Unit)

        /** Asks once whether a notification may show how far the downloads are. */
        fun mayTell()
    }

    val session = GeckoSession()
    var open = false
        private set
    var window: Window? = null
        set(new) {
            field = new
            if (open) new?.open(true)
            // What Android has cut off goes on when somebody is here again.
            if (new != null) app.engine.tell("goOnDownloading")
        }

    /** The address of the extension's own pages, known once it is in its place. */
    var home: String? = null

    init {
        session.navigationDelegate = this
        session.contentDelegate = this
        session.promptDelegate = Prompts { window?.activity }
    }

    fun show(yes: Boolean) {
        if (yes) load() ?: return
        open = yes
        if (session.isOpen) session.setActive(yes)
        window?.open(yes)
    }

    /** The settings of uBlock Origin while they are there instead. */
    private var guest: String? = null

    /** Shows uBlock Origin's own settings in it, until it is closed. */
    fun visit(address: String) {
        guest = address
        session.loadUri(address)
    }

    /** Loads it out of sight. Its first question wakes the part of the extension that it talks to. */
    fun wake() {
        if (open) return
        app.diary.note("The extensions are started again for the downloads")
        app.engine.allowExtensions()
        if (session.isOpen) session.close()
        load()
        session.setActive(false)
    }

    private fun load(): Unit? {
        val home = home ?: return null
        if (session.isOpen && guest == null) return Unit
        guest = null
        if (!session.isOpen) session.open(app.engine.runtime)
        session.loadUri("${home}window.html")
        return Unit
    }

    /** Nothing but the window itself is shown there. */
    override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny>? =
        if (listOfNotNull(home, guest?.substringBeforeLast('/')).any(request.uri::startsWith)) null else GeckoResult.deny()

    // Android may end the extension's process to save memory. The next time the window opens, it is loaded anew.
    override fun onCrash(session: GeckoSession) = gone()
    override fun onKill(session: GeckoSession) = gone()

    private fun gone() {
        session.close()
        show(false)
    }
}
