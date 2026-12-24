package io.github.gmwester.swaydown

import android.Manifest
import android.app.Activity
import android.app.PictureInPictureParams
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Point
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.util.Rational
import android.view.OrientationEventListener
import android.view.Surface
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.Insets
import androidx.core.graphics.drawable.IconCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.isInvisible
import androidx.core.view.updatePadding
import androidx.lifecycle.Lifecycle
import java.io.FileDescriptor
import java.io.PrintWriter

/** Shows YouTube, and above it the page with the video. */
class MainActivity : ComponentActivity(), Pages.Window, DownloadPage.Window {
    private val pages get() = (application as SwayDown).pages
    private lateinit var root: FrameLayout
    private lateinit var below: PageFrame
    private lateinit var above: PageFrame
    private lateinit var saved: SavedFrame
    private lateinit var layer: WatchLayer
    private lateinit var sheet: Sheet
    private var picked: (Uri?) -> Unit = {}
    private val folders = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { picked(it) }
    private var allowed: () -> Unit = {}
    private val rights = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed() }
    private var fullScreen = false
    private lateinit var sensor: OrientationEventListener
    private val turning = Turning { Settings.System.getInt(contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1 }

    /** Whether the phone's clock and its buttons are dark. */
    private var signs: Pair<Boolean, Boolean>? = null

    /** What the phone's bars, its camera and the keyboard take from the pages. */
    private var edges = Insets.NONE

    /** How high the phone's own bar at the bottom is. The keyboard does not count: it lies above everything. */
    private var floor = 0

    override fun onCreate(before: Bundle?) {
        super.onCreate(before)
        below = PageFrame(this, pages.browse, fills = { fill(it, pages.browse) }, moves = ::stand, drawable = ::drawable)
        above = PageFrame(this, pages.watch, fills = { fill(it, pages.watch) }, moves = ::stand, touches = { layer.answered(it) })
        saved = SavedFrame(this, pages.saved, fills = { fill(it, pages.saved) }, moves = ::stand, touches = { layer.answered(it) })
        above.addView(saved, MATCH_PARENT, MATCH_PARENT)
        layer = WatchLayer(above, pages, uncovers = ::bars)
        sheet = Sheet(this, (application as SwayDown).downloads)
        root = FrameLayout(this).apply {
            addView(below, MATCH_PARENT, MATCH_PARENT)
            addView(layer.bar, FrameLayout.LayoutParams(MATCH_PARENT, layer.bar.size.toInt()))
            addView(layer, MATCH_PARENT, MATCH_PARENT)
            addView(sheet, MATCH_PARENT, MATCH_PARENT)
        }
        setContentView(root)
        below.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> stand() }
        look()

        // The pages keep clear of the phone's bars, its camera and the keyboard. In full screen the
        // video gets all of it.
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            // The page keeps its size while it floats, and with it its edges.
            if (layer.floats) return@setOnApplyWindowInsetsListener WindowInsetsCompat.CONSUMED
            val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            edges = if (fullScreen) Insets.NONE else taken
            above.updatePadding(edges.left, edges.top, edges.right, edges.bottom)
            // Sideways, the camera and the phone's buttons are at its ends.
            layer.bar.updatePadding(left = taken.left, right = taken.right)
            sheet.edges = taken
            floor = insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom
            stand()
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this) {
            val downloads = (application as SwayDown).downloads
            when {
                downloads.open && !fullScreen -> downloads.show(false)
                !pages.back() && !float() -> moveTaskToBack(true)
            }
        }

        sensor = object : OrientationEventListener(this) {
            override fun onOrientationChanged(degrees: Int) {
                // Some tablets are sideways when they stand upright.
                val turned = (degrees + if (standsSideways()) 90 else 0) % 180
                when {
                    degrees == ORIENTATION_UNKNOWN -> {}
                    turned in 60..120 -> follow(turning.phone(sideways = true))
                    turned !in 30..150 -> follow(turning.phone(sideways = false))
                }
            }
        }

        // A long press on the app's icon offers this.
        val details = ShortcutInfoCompat.Builder(this, "details")
            .setShortLabel(getString(R.string.details_and_switches))
            .setIcon(IconCompat.createWithResource(this, R.mipmap.icon))
            .setIntent(Intent(this, DetailsActivity::class.java).setAction(Intent.ACTION_VIEW))
            .build()
        ShortcutManagerCompat.setDynamicShortcuts(this, listOf(details))

        // From the list of recent apps, Android hands over once more what somebody was sent here with long ago.
        val news = before == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0
        pages.begin(again = before != null, link = if (news) link(intent) else null)
        if (news) download(intent)
    }

    /** Another app, or Android itself, sends somebody here with a link. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        link(intent)?.let { pages.open(it) }
        download(intent)
    }

    /** The notification leads to the downloads, and a video or a playlist that was shared is to become one. */
    private fun download(intent: Intent) {
        if (intent.action == DOWNLOADS) (application as SwayDown).engine.tell("showDownloads")
        shared(intent)?.takeIf { plainLink(it) != null }?.let { (application as SwayDown).engine.look(it) }
    }

    /** A page to open: a link to it, or one that was shared and is nothing to download, like a channel. */
    private fun link(intent: Intent): String? = when (intent.action) {
        Intent.ACTION_VIEW -> intent.dataString
        else -> shared(intent)?.takeIf { plainLink(it) == null }
    }?.let(::webAddress)

    /** The link in what another app has shared. */
    private fun shared(intent: Intent): String? =
        intent.takeIf { it.action == Intent.ACTION_SEND }?.getStringExtra(Intent.EXTRA_TEXT)?.let { Regex("https?://\\S+").find(it)?.value }

    override fun onStart() {
        super.onStart()
        (application as SwayDown).player.changed = {
            layer.bar.tell()
            describe()
        }
        below.attach()
        above.attach()
        saved.attach(true)
        pages.window = this
        (application as SwayDown).downloads.window = this
        (application as SwayDown).look.listen(looks)
        look()
    }

    override fun onResume() {
        super.onResume()
        here = SystemClock.uptimeMillis()
        describe()
        // Whoever is back at once is here before the app has heard that it floats. Then it never does, and the
        // page may have lost its picture all the same.
        if (layer.told) return
        layer.floated(false)
        above.makeSure()
    }

    override fun onPause() {
        super.onPause()
        here = null
    }

    override fun onStop() {
        super.onStop()
        (application as SwayDown).player.changed = {}
        sensor.disable()
        pages.window = null
        (application as SwayDown).downloads.window = null
        (application as SwayDown).look.forget(looks)
        below.leave()
        above.leave()
        saved.attach(false)
    }

    override fun onDestroy() {
        below.release()
        above.release()
        sheet.release()
        super.onDestroy()
    }

    override fun onConfigurationChanged(changed: Configuration) {
        super.onConfigurationChanged(changed)
        if (layer.floats) return
        look()
        val size = displaySize()
        val dots = changed.densityDpi / 160f
        if (isSmall(changed.screenWidthDp * dots to changed.screenHeightDp * dots, size.x.toFloat() to size.y.toFloat())) return
        // Two apps on one display are often wider than high without anybody having turned the phone.
        val ready = pages.shown == Shown.LARGE && pages.stage.wide && pages.stage.place != null && !isInMultiWindowMode
        follow(turning.window(changed.orientation == Configuration.ORIENTATION_LANDSCAPE, ready))
    }

    private fun follow(wish: Wish) {
        when (wish.held) {
            Held.SIDEWAYS -> requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            Held.UPRIGHT -> requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            Held.AS_THE_PHONE -> requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            null -> {}
        }
        if (wish.full != null) pages.stage.fillDisplay(wish.full)
    }

    /** The whole display as it is turned now, whatever this window is like. */
    @Suppress("DEPRECATION")
    private fun displaySize() = Point().also(windowManager.defaultDisplay::getRealSize)

    /** Whether this device stands sideways when its display says it is upright. */
    @Suppress("DEPRECATION")
    private fun standsSideways(): Boolean {
        val turned = windowManager.defaultDisplay.rotation.let { it == Surface.ROTATION_90 || it == Surface.ROTATION_270 }
        val size = displaySize()
        return (size.x > size.y) != turned
    }

    override fun show(now: Shown, picture: String?) {
        if (now != Shown.NONE) above.attach()
        if (picture != null) above.coverWith(picture)
        layer.rest(now)
        saved.buttons(now == Shown.LARGE)
        look()
        stand()
        // Keys go to what is to be seen, and only that is read out.
        val (seen, covered) = if (now == Shown.LARGE) above to below else below to above
        seen.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        covered.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        seen.takeFocus()
        if (now == Shown.LARGE) sensor.enable() else sensor.disable()
        describe()
    }

    /** YouTube can be drawn on, also while it lies below a video. */
    private fun drawable(new: Boolean) {
        if (new) above.makeSure()
        pages.wakeSeen()
    }

    // The window for downloads

    override val activity: Activity get() = this

    override fun open(yes: Boolean) {
        sheet.open(yes)
        bars()
    }

    override fun pickFolder(then: (Uri?) -> Unit) {
        picked = then
        // It begins where the videos are. Some devices have nothing to pick a folder with.
        runCatching { folders.launch(Shelf.BEGIN) }.onFailure { then(null) }
    }

    override fun mayWrite(then: () -> Unit) {
        allowed = then
        rights.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
    }

    override fun mayTell() {
        val settings = (application as SwayDown).settings
        if (Build.VERSION.SDK_INT < 33 || settings.askedToTell || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        settings.askedToTell = true
        allowed = {}
        rights.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    // The floating window

    private val floats
        get() = (application as SwayDown).settings[Switch.FLOATING] && pages.shown != Shown.NONE && pages.sound.moving &&
            packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

    /** What the floating window is to be like. Newer versions of Android open it by themselves when the app is left. */
    private fun window(): PictureInPictureParams {
        val video = layer.seen
        val (across, down) = floatingShape(video)
        val from = Rect(video.left.toInt(), video.top.toInt(), video.right.toInt(), video.bottom.toInt())
        return PictureInPictureParams.Builder().setAspectRatio(Rational(across, down)).setSourceRectHint(from).apply {
            if (Build.VERSION.SDK_INT >= 31) setAutoEnterEnabled(floats)
        }.build()
    }

    /** When the app came to the front, or null while it is not there. */
    private var here: Long? = null

    /**
     * Tells Android what would float, should the app be left now. Not while it moves its windows, because somebody
     * leaves or has just come back: it may lose track of them then. What it was told before still holds.
     */
    private fun describe() {
        root.removeCallbacks(tells)
        val since = here ?: return
        val now = SystemClock.uptimeMillis()
        if (floats) stopped = null else if (stopped == null) stopped = now
        // A video is often paused in the very moment in which somebody leaves.
        val quiet = maxOf(since + SOON, (stopped ?: 0) + AT_ONCE)
        if (quiet > now) root.postDelayed(tells, quiet - now) else tells.run()
    }

    /** Since when there is nothing to float. */
    private var stopped: Long? = null
    private val tells = Runnable {
        if (Build.VERSION.SDK_INT < 31 || layer.width == 0 || layer.floats || here == null) return@Runnable
        // Some makers leave it out of their phones, and say so only now.
        runCatching { setPictureInPictureParams(window()) }
    }

    private fun float(): Boolean = floats && runCatching { enterPictureInPictureMode(window()) }.getOrDefault(false)

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT < 31) float()
    }

    /** SwayDown has closed the floating window itself. That says nothing about what the person wants. */
    private var closed = false

    /** A still picture is nothing to float, unless it only waits for a call to end. */
    private val still get() = !pages.sound.moving && !pages.sound.interrupted
    private val close = Runnable {
        // Somebody may be back already.
        if (!layer.told || !still) return@Runnable
        (application as SwayDown).diary.note("A paused video does not float")
        closed = true
        moveTaskToBack(false)
    }

    override fun onPictureInPictureModeChanged(now: Boolean, changed: Configuration) {
        super.onPictureInPictureModeChanged(now, changed)
        if (here != null) here = SystemClock.uptimeMillis()
        if (now) closed = false
        root.removeCallbacks(close)
        // Android hears a moment too late of a video that was paused just before the app was left.
        if (now && still) root.postDelayed(close, SOON)
        (application as SwayDown).diary.note(if (now) "The video floats above other apps" else "The video no longer floats")
        below.isInvisible = now
        saved.buttons(!now && pages.shown == Shown.LARGE)
        if ((application as SwayDown).downloads.open) sheet.isInvisible = now
        if (now) above.takeFocus()
        layer.bar.isInvisible = now || pages.shown != Shown.SMALL
        if (!now) above.makeSure()
        // Somebody closed the window instead of coming back.
        if (!now && lifecycle.currentState == Lifecycle.State.CREATED && !closed) pages.sound.order("pause")
        layer.floated(now)
        ViewCompat.requestApplyInsets(root)
    }

    /** For `adb shell dumpsys activity`, when something is not where it should be. */
    override fun dump(before: String, to: FileDescriptor?, writer: PrintWriter, words: Array<out String>?) {
        super.dump(before, to, writer, words)
        writer.println("${before}SwayDown: video ${pages.shown}, fills ${pages.stage.fullScreen}, window fills $fullScreen, at ${pages.stage.place}, window for downloads ${if ((application as SwayDown).downloads.open) "open" else "closed"}, ${layer.told()}")
        writer.println("${before}SwayDown plays: ${pages.saved.told()}")
    }

    /** The small player stands on YouTube's bar at the bottom, or on the phone's own when YouTube shows none. */
    private fun stand() {
        // A Short reaches down to the edge, with its title and buttons there. It gets a smaller page instead.
        val short = isShort(pages.browse.address)
        val taken = if (short && pages.shown == Shown.SMALL) layer.bar.size.toInt() else 0
        below.updatePadding(edges.left, edges.top, edges.right, edges.bottom + taken)
        below.darkAbove = short
        below.darkBelow = short
        bars()
        layer.floor = floor + pages.browse.bar * resources.displayMetrics.density
        layer.place()
        describe()
    }

    /** A page's video wants the whole display, or no longer. */
    private fun fill(yes: Boolean, page: Stage) {
        if (fullScreen == yes) return
        fullScreen = yes
        val edges = WindowCompat.getInsetsController(window, root)
        if (yes) {
            edges.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            edges.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            edges.show(WindowInsetsCompat.Type.systemBars())
        }
        follow(turning.full(yes, page.wide, layer.upright))
        layer.filled(yes)
        ViewCompat.requestApplyInsets(root)
    }

    private fun bars() {
        val light = (application as SwayDown).look.light
        val short = below.darkAbove
        // Above a large video, around a Short and around the window for downloads it is dark in any case.
        val window = (application as SwayDown).downloads.open
        val now = (light && !layer.covers && !short && !window) to (light && (!short || pages.shown == Shown.LARGE) && !window)
        if (now == signs) return
        signs = now
        drawBehindBars(darkClock = now.first, darkButtons = now.second)
    }

    /** Light or dark, as the phone is and YouTube with it. */
    private fun look() {
        bars()
        window.decorView.setBackgroundColor((application as SwayDown).look.page)
        below.look()
        above.look()
        saved.look()
        layer.bar.look()
        sheet.look()
    }
    private val looks: () -> Unit = ::look

    companion object {
        const val DOWNLOADS = "io.github.gmwester.swaydown.DOWNLOADS"

        /** Long enough for Android to have moved its windows, and for somebody who comes back at once. In milliseconds. */
        private const val SOON = 700L
        private const val AT_ONCE = 300L
    }
}
