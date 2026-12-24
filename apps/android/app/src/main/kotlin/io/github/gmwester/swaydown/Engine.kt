package io.github.gmwester.swaydown

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.geckoview.BuildConfig as EngineBuild
import org.mozilla.geckoview.ContentBlocking
import org.mozilla.geckoview.ExperimentalGeckoViewApi
import org.mozilla.geckoview.GeckoPreferenceController
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoWebExecutor
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebExtensionController
import org.mozilla.geckoview.WebExtensionController.EnableSource
import org.mozilla.geckoview.WebRequest
import kotlin.concurrent.thread
import kotlin.system.exitProcess

/** Firefox's engine, set up for one site, with uBlock Origin and SwayDown's own part inside. */
@OptIn(ExperimentalGeckoViewApi::class)
class Engine(private val app: SwayDown) {
    val runtime: GeckoRuntime = GeckoRuntime.create(
        app,
        GeckoRuntimeSettings.Builder()
            .contentBlocking(
                ContentBlocking.Settings.Builder()
                    // This asks Google about addresses. Here they are all Google's own.
                    .safeBrowsing(ContentBlocking.SafeBrowsing.NONE)
                    // As in Firefox. Signing in to YouTube through Google works with it.
                    .cookieBehavior(ContentBlocking.CookieBehavior.ACCEPT_FIRST_PARTY_AND_ISOLATE_OTHERS)
                    .build(),
            )
            .extensionsProcessEnabled(true)
            .preferredColorScheme(scheme())
            .build(),
    )

    private val main = Handler(Looper.getMainLooper())
    private val extensions = runtime.webExtensionController
    private val waiting = mutableListOf<() -> Unit>()

    /** What has to be in its place before YouTube opens. */
    private val missing = mutableSetOf(BESIDE, BLOCKER)
    private var ready = false
    private var meets = false
    private var meetsFeeds = false

    /** A switch was turned, and the page does not show it yet. */
    private var turned = false

    /** SwayDown's part in the background, which puts its scripts beside the pages. */
    private var beside: WebExtension.Port? = null

    /** Whether that part is running right now. */
    val hasExtension get() = beside != null

    private var blocker: WebExtension? = null
    val blockerVersion get() = blocker?.metaData?.version

    init {
        // It only ends when it is told to or broken beyond repair, and cannot be started twice.
        runtime.delegate = GeckoRuntime.Delegate { exitProcess(0) }
        // Android gives passkeys only to browsers it knows. Without them Google offers its other
        // ways to sign in, instead of one that cannot work here.
        switchOff("security.webauth.webauthn")
        // The engine would keep the display on for a video that nobody sees. The window does it instead.
        switchOff("media.video-wakelock")
        // Full screen can also be asked for with a movement that never reaches the page.
        switchOff("full-screen-api.allow-trusted-requests-only")
        // Both extensions come with the app. Mozilla does not need to hear of them every day.
        switchOff("extensions.update.enabled")
        switchOff("extensions.getAddons.cache.enabled")

        extensions.setAddonManagerDelegate(object : WebExtensionController.AddonManagerDelegate {
            override fun onReady(extension: WebExtension) {
                if (extension.id == BLOCKER) placed(BLOCKER)
            }
        })
        extensions.setExtensionProcessDelegate(object : WebExtensionController.ExtensionProcessDelegate {
            // The engine gives up on extensions after a few crashes. Without them there are ads.
            override fun onDisabledProcessSpawning() {
                app.diary.note("The extensions crashed several times and are started again")
                extensions.enableExtensionProcessSpawning()
            }
        })
        put("swaydown", BESIDE).accept(
            { extension ->
                if (extension != null) {
                    extension.setMessageDelegate(Beside(), "swaydown")
                    extension.setMessageDelegate(app.host, "downloads")
                    app.downloads.home = extension.metaData.baseUrl
                    for (page in app.pages.all) page.session.webExtensionController.setMessageDelegate(extension, page, "page")
                }
            },
            { problem ->
                app.diary.note("SwayDown's part beside the page is missing: $problem")
                placed(BESIDE)
            },
        )
        put("ublock", BLOCKER).accept(
            { extension ->
                blocker = extension
                val on = app.settings[Switch.BLOCKING]
                when {
                    // The switch can be turned while the engine is not running.
                    extension != null && extension.metaData.enabled != on -> apply(Switch.BLOCKING)
                    // It has this address once it runs. Until then onReady is still to come.
                    !on || extension?.metaData?.optionsPageUrl != null -> placed(BLOCKER)
                }
            },
            { problem ->
                app.diary.note("uBlock Origin is missing: $problem")
                placed(BLOCKER)
            },
        )
        main.postDelayed({ if (!ready) app.diary.note("Still waiting for $missing") }, LONG)
        // YouTube without the additions is better than no YouTube.
        main.postDelayed({
            if (!ready) {
                app.diary.note("Opened YouTube without waiting for $missing")
                begin()
            }
        }, PATIENCE)
    }

    /**
     * Puts one of the parts in its place. The engine has two lists of them. If the app was ended between
     * saving the one and the other, during its very first start, the engine knows the part ever after but
     * never starts it. Then it is put in its place once more.
     */
    private fun put(folder: String, part: String): GeckoResult<WebExtension> {
        val place = "resource://android/assets/extensions/$folder/"
        return extensions.ensureBuiltIn(place, part).then { extension ->
            // What runs has an address of its own.
            if (extension == null || !extension.metaData.enabled || extension.metaData.baseUrl.isNotEmpty()) return@then GeckoResult.fromValue(extension)
            app.diary.note("$part was there but did not run, and is put in its place again")
            putAgain(place)
        }
    }

    /**
     * The engine hears such a request for the first time then, and while it gets ready for more of them it hears
     * none for an instant. The one for the other part may come just then.
     */
    private fun putAgain(place: String, tries: Int = 5): GeckoResult<WebExtension> = extensions.installBuiltIn(place).then(
        { GeckoResult.fromValue(it) },
        { problem ->
            if (tries == 0) return@then GeckoResult.fromException(problem)
            GeckoResult<WebExtension>().also { later -> main.postDelayed({ later.completeFrom(putAgain(place, tries - 1)) }, A_MOMENT) }
        },
    )

    /** A picture from YouTube, by the engine's own ways, so that it goes where YouTube's pictures go. */
    fun picture(address: String, then: (Bitmap) -> Unit) = GeckoWebExecutor(runtime).fetch(WebRequest(address)).accept({ answer ->
        val body = answer?.body ?: return@accept
        thread {
            val picture = runCatching { body.use(BitmapFactory::decodeStream) }.getOrNull()
            if (picture != null) main.post { then(picture) }
        }
    }, {})

    private fun switchOff(setting: String) =
        GeckoPreferenceController.setGeckoPref(setting, false, GeckoPreferenceController.PREF_BRANCH_USER)

    /**
     * One of the parts is in its place, or will never be. That can happen again at any time: Android
     * may end the extensions to save memory, and the engine starts them again. No reason to disturb
     * the page then.
     */
    private fun placed(part: String) {
        missing -= part
        if (!ready) {
            if (missing.isEmpty()) begin()
        } else if (turned) {
            turned = false
            app.pages.reload()
        }
    }

    /** Does something once every addition is in its place. A page that opens before that would miss them. */
    fun whenReady(then: () -> Unit) {
        if (ready) then() else waiting += then
    }

    /** Takes over a switch that was turned. */
    fun apply(switch: Switch) {
        // The window shows them as well. These two are not the page scripts' business.
        if (switch == Switch.FLOATING || switch == Switch.BLOCKING) beside?.postMessage(JSONObject().put("kind", "switched").put("all", all()))
        if (switch == Switch.FLOATING) return
        turned = ready
        when (switch) {
            Switch.BLOCKING -> blocker?.let { extension ->
                if (app.settings[switch]) {
                    extensions.enable(extension, EnableSource.APP).accept { blocker = it }
                } else {
                    extensions.disable(extension, EnableSource.APP).accept {
                        blocker = it
                        // What it had put beside the pages takes a moment to go.
                        main.postDelayed({ placed(BLOCKER) }, 500)
                    }
                }
            }
            else -> beside?.postMessage(switches())
        }
    }

    private fun begin() {
        if (meets) return
        meets = true
        meet(PHONE) {
            ready = true
            waiting.forEach { it() }
            waiting.clear()
        }
    }

    /**
     * uBlock Origin prepares its fixes for a site when it meets it for the first time, which is too late for
     * that very page. So it meets YouTube on a tiny file that nobody sees. Without internet, or should this
     * take long, YouTube opens all the same.
     */
    private fun meet(file: String, then: () -> Unit) {
        if (!app.settings[Switch.BLOCKING]) return then()
        val session = GeckoSession()
        var over = false
        val go = Runnable {
            if (over) return@Runnable
            over = true
            session.close()
            then()
        }
        session.progressDelegate = object : GeckoSession.ProgressDelegate {
            private var there = false
            override fun onPageStart(session: GeckoSession, url: String) {
                there = url == file
            }
            override fun onPageStop(session: GeckoSession, success: Boolean) {
                if (there) main.postDelayed(go, A_MOMENT)
            }
        }
        session.open(runtime)
        session.loadUri(file)
        main.postDelayed(go, LONG)
    }

    /** Opens the window for downloads with a video or a playlist. */
    fun look(address: String) = whenReady {
        beside?.postMessage(JSONObject().put("kind", "look").put("address", address))
    }

    /** How far somebody has watched a saved video, in seconds. */
    fun watched(id: String, seconds: Double) {
        beside?.postMessage(JSONObject().put("kind", "watched").put("id", id).put("seconds", seconds))
    }

    /** Something the part in the background should know or do. */
    fun tell(kind: String) = whenReady { beside?.postMessage(JSONObject().put("kind", kind)) }

    /** Which of its two themes YouTube is to show below SwayDown's. */
    private fun scheme() = when (app.look.dark) {
        null -> GeckoRuntimeSettings.COLOR_SCHEME_SYSTEM
        true -> GeckoRuntimeSettings.COLOR_SCHEME_DARK
        false -> GeckoRuntimeSettings.COLOR_SCHEME_LIGHT
    }

    private fun switches() = JSONObject()
        .put("kind", "switches")
        .put("plainLinks", app.settings[Switch.PLAIN_LINKS])
        .put("background", app.settings[Switch.BACKGROUND])
        .put("layer", app.settings[Switch.LAYER])
        .put("noOpenApp", app.settings[Switch.NO_OPEN_APP])
        .put("downloads", app.settings[Switch.DOWNLOADS])
        .put("feeds", app.settings[Switch.FEEDS])
        .put("shorts", app.settings[Switch.SHORTS])
        .put("subscriptions", app.settings[Switch.SUBSCRIPTIONS])
        .put("look", app.settings.look?.let(::JSONObject) ?: JSONObject.NULL)
        .put("all", all())
        .put("versions", JSONObject().put("app", app.packageManager.getPackageInfo(app.packageName, 0).versionName).put("engine", EngineBuild.MOZILLA_VERSION).put("blocker", blockerVersion ?: JSONObject.NULL))

    /** All switches with their words, for SwayDown's window. */
    private fun all() = JSONArray(
        Switch.here(app).map {
            JSONObject().put("key", it.key).put("title", app.getString(it.title)).put("why", it.why?.let(app::getString) ?: JSONObject.NULL).put("inBar", it.inBar).put("on", app.settings[it])
        },
    )

    private inner class Beside : WebExtension.MessageDelegate, WebExtension.PortDelegate {
        override fun onConnect(port: WebExtension.Port) {
            beside = port
            port.setDelegate(this)
            port.postMessage(switches())
            // Android had ended it, perhaps in the middle of a download.
            if (ready) port.postMessage(JSONObject().put("kind", "goOnDownloading"))
        }

        override fun onPortMessage(message: Any, port: WebExtension.Port) {
            message as? JSONObject ?: return
            when (message.optString("kind")) {
                "ready" -> placed(BESIDE)
                "window" -> app.downloads.show(message.optBoolean("open"))
                "switch" -> Switch.entries.find { it.key == message.optString("key") }?.let { app.settings[it] = message.optBoolean("on") }
                "pick" -> {
                    app.downloads.show(false)
                    app.pages.pick()
                }
                "blocker" -> blocker?.metaData?.optionsPageUrl?.let(app.downloads::visit)
                // Custom feeds are on another site of YouTube's.
                "feeds" -> if (!meetsFeeds) {
                    meetsFeeds = true
                    meet(DESKTOP) {}
                }
                "details" -> app.downloads.window?.activity?.let { it.startActivity(Intent(it, DetailsActivity::class.java)) }
                "look" -> {
                    app.settings.look = message.optJSONObject("look")?.toString()
                    app.look.use(message.optJSONObject("own"))
                    runtime.settings.preferredColorScheme = scheme()
                }
            }
        }

        override fun onDisconnect(port: WebExtension.Port) {
            if (beside == port) beside = null
        }
    }

    private companion object {
        const val BESIDE = "page@swaydown"
        const val BLOCKER = "uBlock0@raymondhill.net"
        const val PHONE = "https://m.youtube.com/robots.txt"
        const val DESKTOP = "https://www.youtube.com/robots.txt"

        /** What is prepared for a site is there a moment after its first page. */
        const val A_MOMENT = 100L
        const val LONG = 6_000L
        const val PATIENCE = 30_000L
    }
}
