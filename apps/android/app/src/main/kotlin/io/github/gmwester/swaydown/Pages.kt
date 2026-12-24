package io.github.gmwester.swaydown

import android.os.PowerManager
import java.io.File

/** What there is to see of the page with the video. */
enum class Shown { NONE, SMALL, LARGE }

/** YouTube, and above it the page with the video. They outlive the window that shows them. */
class Pages(private val app: SwayDown) {
    /** What both together ask of the window. */
    interface Window {
        /** The video comes, goes or changes its size. A new one brings the picture that was tapped. */
        fun show(now: Shown, picture: String? = null)
    }

    val browse = Page(app, Role.BROWSE)
    val watch = Page(app, Role.WATCH)
    val all = listOf(browse, watch)

    /** A saved video takes the place of YouTube's page with one. */
    val saved = SavedPlayer(app)
    val stage: Stage get() = if (saved.video != null) saved else watch

    /** What the page with the video plays. */
    val sound get() = app.player.sounds.getValue(Role.WATCH)

    var shown = Shown.NONE
        private set

    var window: Window? = null
        set(new) {
            field = new
            val dark = !app.getSystemService(PowerManager::class.java).isInteractive
            app.diary.note(if (new != null) "On the display" else if (dark) "Off the display, which is dark" else "Off the display")
            if (new == null && !app.settings[Switch.BACKGROUND]) app.stopPlaying()
            if (new != null) show(shown) else remember()
        }

    /** The video that was open when the app was left, for the case that Android ends the app meanwhile. */
    private val open = File(app.filesDir, "video.txt")

    /** That video is back. It waits: Android does not end the app while something plays. */
    private var resting = false

    private fun remember() {
        val video = if (shown == Shown.NONE || saved.video != null) null else videoIn(watch.address)
        // Its place in the video goes along, in the way YouTube's own addresses say it.
        val time = if (sound.length > 0) "&t=${sound.position.get() / 1000}s" else ""
        if (video == null) open.delete() else open.writeText(Regex("&t=[^&]*").replace(video, "") + time)
    }

    /**
     * Opens YouTube, or everything as it was when Android had ended the whole app meanwhile. Another app
     * may have sent somebody here with a [link], which then goes before what was there.
     */
    fun begin(again: Boolean, link: String?) {
        if (browse.session.isOpen) {
            if (link != null) open(link)
            return
        }
        app.diary.note(if (again) "SwayDown started again, with the page from before" else "SwayDown started")
        val video = link?.let(::videoOf)
        browse.begin(again, link.takeIf { video == null })
        if (video != null) {
            open(video)
        } else if (again && link == null && open.exists()) {
            open(open.readText())
            resting = true
        }
    }

    /** Opens an address of YouTube on the page it belongs to. */
    fun open(address: String, picture: String? = null) {
        val video = videoOf(address)
        if (video == null) {
            browse.go(address)
            if (shown == Shown.LARGE) show(Shown.SMALL)
        } else {
            app.diary.note("A video was opened")
            resting = false
            saved.stop()
            watch.go(video)
            show(Shown.LARGE, picture)
        }
    }

    /** Plays a saved video in the place of YouTube's page with one. */
    fun openSaved(video: Saved) {
        app.diary.note("A saved video was opened")
        resting = false
        if (saved.video == null) {
            if (watch.fullScreen) watch.session.exitFullScreen()
            watch.order("pause", null)
            watch.giveUp()
        }
        saved.play(video)
        show(Shown.LARGE)
    }

    /** Ends the video. Its page stays for the next one, asleep. */
    fun close() {
        app.player.quiet(Role.WATCH)
        saved.stop()
        watch.giveUp()
        show(Shown.NONE)
    }

    /** Shows the video large, small, or not at all. */
    fun show(now: Shown, picture: String? = null) {
        // One that could not be loaded is nothing to keep an eye on.
        if (now == Shown.SMALL && saved.video == null && watch.missing) return close()
        if (now != Shown.LARGE) leaveFullScreen()
        shown = now
        window?.show(now, picture)
        browse.room(if (now == Shown.SMALL) SmallPlayer.HEIGHT else 0f)
        wakeSeen()
    }

    /** What nobody can see need not move, and YouTube stops its previews by itself then. */
    fun wakeSeen() {
        if (window == null) return
        if (browse.session.isOpen) browse.session.setActive(shown != Shown.LARGE)
        if (watch.session.isOpen) watch.session.setActive(shown != Shown.NONE && saved.video == null)
    }

    /** False if the video does not fill the display. */
    private fun leaveFullScreen(): Boolean {
        if (!stage.fullScreen) return false
        // YouTube's page does more than its own button then.
        if (stage === watch) watch.session.exitFullScreen() else stage.fillDisplay(false)
        return true
    }

    /** Lets somebody point at something to hide it, on the page they look at. */
    fun pick() = (if (shown == Shown.LARGE) watch else browse).pick(pressed = false)

    /** A finger moves the video, and YouTube comes to light below it. */
    fun uncover() {
        if (browse.session.isOpen) browse.session.setActive(true)
    }

    /** A page has been loaded anew and knows nothing yet. */
    fun connected(page: Page) {
        if (page === browse && shown == Shown.SMALL) browse.room(SmallPlayer.HEIGHT)
        if (page === watch && resting) watch.rest()
        if (app.settings.widens) page.widen(true)
    }

    /** Whether something a page is about to show is for the other one. */
    fun belongsElsewhere(page: Page, address: String): Boolean = app.settings[Switch.LAYER] && when (page.role) {
        Role.BROWSE -> videoIn(address) != null
        // Signing in below a video happens where the video is and leads back to it.
        Role.WATCH -> videoIn(address) == null && isPlainPage(address)
    }

    /** The page's address if it is a video with a page of its own. */
    private fun videoOf(address: String) = if (app.settings[Switch.LAYER]) videoIn(address) else null

    /** Somebody signed in or out on a page. The other one should know, too. */
    fun signedIn(on: Page) {
        val other = if (on === browse) watch else browse
        if (other === browse) other.reload() else other.outdated = true
    }

    /** What the back button does. False if there is nothing left to go back to. */
    fun back(): Boolean = when {
        leaveFullScreen() -> true
        shown == Shown.LARGE -> { show(Shown.SMALL); true }
        browse.fullScreen -> { browse.session.exitFullScreen(); true }
        else -> browse.back()
    }

    /** A switch was turned. */
    fun reload() {
        if (!app.settings[Switch.LAYER] && shown != Shown.NONE) close()
        browse.reload()
        watch.outdated = true
    }
}
