package io.github.gmwester.swaydown

import org.mozilla.geckoview.ContentBlocking
import org.mozilla.geckoview.ExperimentalGeckoViewApi
import org.mozilla.geckoview.GeckoPreferenceController
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import kotlin.system.exitProcess

/** Firefox's engine, set up for one site. */
@OptIn(ExperimentalGeckoViewApi::class)
class Engine(app: SwayDown) {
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
            .preferredColorScheme(GeckoRuntimeSettings.COLOR_SCHEME_SYSTEM)
            .build(),
    )

    init {
        // It only ends when it is told to or broken beyond repair, and cannot be started twice.
        runtime.delegate = GeckoRuntime.Delegate { exitProcess(0) }
        // Android gives passkeys only to browsers it knows. Without them Google offers its other
        // ways to sign in, instead of one that cannot work here.
        GeckoPreferenceController.setGeckoPref("security.webauth.webauthn", false, GeckoPreferenceController.PREF_BRANCH_USER)
    }
}
