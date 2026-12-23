# SwayDown test app for Android: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** Built on 2026-12-23. What it was made for, trying it on the person's own phone, is still to come.

**Goal:** An app the person can put on their phone that shows whether sign-in, watching, blocking and background play work there.

**Architecture:** A Kotlin app holds one page in Firefox's engine for apps. Two extensions come inside it: uBlock Origin as its makers publish it, and SwayDown's own, which puts the page scripts shared with the desktop beside YouTube. The page belongs to the app and not to its window, so it goes on when the window is gone.

**Tech Stack:** Kotlin 2.5.0, Android Gradle plugin 9.5.3, Gradle 9.9.4, GeckoView 162.0.20261218144139, media3-session 1.11.1, uBlock Origin 1.78.0; TypeScript and esbuild for the page scripts; `node:test` steering the app over WebDriver BiDi and `adb`.

**Spec:** `docs/superpowers/specs/2026-12-23-swaydown-android-design.md`, section "The test app comes first".

## Global Constraints

- Android 8 (API 26) and newer, `arm64-v8a` and `x86_64` only. Compiled against Android 37.2.
- SwayDown's scripts run only on youtube.com and its subdomains, never on `accounts.youtube.com`, `consent.youtube.com` or a Google page.
- Every addition can be switched off: blocking, plain links, background play.
- Everything stays in the app's own storage and out of Google's backup.
- The app is "SwayDown test", `io.github.gmwester.swaydown.test`, signed with a key in the repository.
- Words in the app are plain and in sentence case. No analytics. Nothing in the details names a video, a channel or an account.
- uBlock Origin is used unmodified, checked against SHA-256 `47351e2b1a14e7843153a2b8a7dc16d58b9152348abbf81562b631c818d06c2d`.
- What the phone tests run is the file the person gets. Nothing is built differently for a test.

## Review Focus

1. No internet when the app starts: it says so and loads by itself once there is a connection (Task 1).
2. Android ends the page's process to save memory: the same video's page comes back, not a white one (Task 1).
3. The phone is turned, or its dark mode switches on in the evening: the page does not reload and the video goes on (Task 1).
4. A phone call comes in: the video pauses and goes on afterwards (Task 5).
5. The app is swiped away while it plays: sound and controls end with it (Task 5).

---

### Task 1: The app opens YouTube and keeps the page

**Files:**
- Create: `apps/android/{settings,build}.gradle.kts`, `gradle.properties`, Gradle wrapper, `test.keystore`, `app/build.gradle.kts`, `app/src/main/AndroidManifest.xml`, resources
- Create: `apps/android/app/src/main/kotlin/io/github/gmwester/swaydown/{SwayDown,YouTubePage,MainActivity}.kt`
- Create: `tests/stand-in/internet.ts` (moved out of `tests/app/harness.ts`, which uses it from there), `tests/android/{harness,bidi}.ts`, `tests/android/run.mjs`
- Create: `.github/workflows/android.yml`; modify `build.yml` so that changes to the Android app alone do not start it
- Test: `tests/android/start.test.ts`

**Interfaces:**
- Produces, Kotlin: `class SwayDown : Application { val page: YouTubePage }`; `class YouTubePage(app: SwayDown) { val session: GeckoSession; fun load(address: String); fun back(): Boolean }`
- Produces, tests: `startInternet(site, requests, port?)`; `phoneTest(name, run: (phone: Phone) => Promise<void>, { site })`; `Phone { page: { evaluate<T>(code: string): Promise<T>; tap(selector): Promise<void>; open(address): Promise<void> }; requests: Request[]; internet: { stop(): void; start(): Promise<void> }; key(name: string): Promise<void>; shell(command: string): Promise<string>; tapText(text: string): Promise<void>; screen(): Promise<string>; restart(): Promise<void> }`, where `screen()` gives the words on the display

- [ ] **Step 1: Write the harness and the failing tests**

The app reads `/data/local/tmp/<package>-geckoview-config.yaml` once `am set-debug-app` names it. That file sets `network.dns.forceResolve: 127.0.0.1`, `network.socket.forcePort: "443=8443"` and `--remote-debugging-port 9222`. `adb reverse` and `adb forward` do the rest. Each test starts from `pm clear`.

| Test | Asserts |
|---|---|
| opens YouTube's mobile site as Firefox does | address `https://m.youtube.com/`; user agent `/^Mozilla\/5\.0 \(Android \d+; Mobile; rv:\d+\.0\) Gecko\/\d+\.0 Firefox\/\d+\.0$/` |
| without internet it says so, and loads by itself later | `screen()` has "YouTube can't be reached"; after `internet.start()` the page is there without a tap |
| the page stays as it is when the phone turns, turns dark, or the window is closed | a value set in the page survives rotation, `cmd uimode night yes`, and leaving with `always_finish_activities` on |
| the same page comes back after Android ended its process | on `/watch?v=abc`, after killing the page's process, the address is the same and the page answers |
| Back goes back, and from the first page leaves the app without ending it | address after one Back; then the home screen is in front and the page's value is still there |

- [ ] **Step 2: Run them.** `node tests/android/run.mjs start`; expected: FAIL, the package is not there
- [ ] **Step 3: Build the app.** The session lives in `SwayDown`, a new window only shows it. `onLoadError` shows a native message and tries again when `ConnectivityManager` reports a connection. `onSessionStateChange` is kept in memory and in a file; after `onKill` or `onCrash` the session is opened again from it. Back with nothing to go back to calls `moveTaskToBack(true)`. Native libraries are stored compressed (`useLegacyPackaging`). `allowBackup` is off. Safe Browsing is off: every address is YouTube's or Google's own, and it would report to Google.
- [ ] **Step 4: Run them again.** Expected: 5 pass, here and on GitHub with Android 8 and Android 17
- [ ] **Step 5: Commit**

### Task 2: Links, and signing in

**Files:**
- Create: `Addresses.kt`, `Prompts.kt`; `tests/fixtures/addresses.json`
- Test: `apps/android/app/src/test/kotlin/…/AddressesTest.kt`, `tests/unit/navigation.test.ts` (reads the same cases), `tests/android/links.test.ts`

**Interfaces:**
- Produces: `enum class Decision { STAY, BROWSER, REFUSE }`, `fun decideNavigation(current: String, target: String): Decision`, `fun externalTarget(link: String): String`, the same as in `apps/desktop/src/main/navigation.ts`

- [ ] **Step 1: Move the desktop's cases to `addresses.json`** as `{ navigation: [{ current, target, decision }], external: [{ link, target }] }` and let both unit tests run through it. Add an address with `|` and one with an address inside its query, which Java's own parser refuses or misreads.
- [ ] **Step 2: Write the failing phone tests**

| Test | Asserts |
|---|---|
| other sites open in the person's browser | Android was asked to view `example.com`, taken out of YouTube's `/redirect?q=`; the page stayed |
| signing in stays in the app, also in a new window | the stand-in `accounts.google.com` page is shown |
| signed in stays signed in | the cookie it sets comes with the first request after `restart()` |
| choosing from a list works | a `<select>`, which the mobile player uses for quality, shows its entries and takes the choice |

- [ ] **Step 3: Implement.** `onLoadRequest` and `onNewSession` go by `decideNavigation`. `Prompts` answers alert, confirm, text, choice and share with Android's own dialogs. Playing with sound, protected video and storage are allowed on pages that stay in the app; place, notifications, camera and microphone are refused. Passkeys are switched off (`security.webauth.webauthn`), because Android serves them only to browsers it knows, and Google then offers the other ways by itself.
- [ ] **Step 4: Run** `npm test`, `./gradlew test`, `node tests/android/run.mjs links`. Expected: all pass
- [ ] **Step 5: Commit**

### Task 3: SwayDown beside the page: plain links and "still watching"

**Files:**
- Create: `apps/android/extension/{manifest.json,background.ts}`, `apps/android/build.mjs` (bundles it and the page scripts into `app/src/main/assets/extensions/swaydown/`), `Engine.kt`, `Settings.kt`
- Modify: `packages/page/src/main-world/clean-share.ts` (`navigator.share`)
- Test: `tests/unit/extension.test.ts`, `tests/android/share.test.ts`

**Interfaces:**
- Produces: `enum class Switch(val key: String) { BLOCKING("blocking"), PLAIN_LINKS("plainLinks"), BACKGROUND("background") }`; `class Settings { operator fun get(switch: Switch): Boolean; operator fun set(switch: Switch, on: Boolean); var changed: (Switch) -> Unit }`, all on at first
- Produces: `class Engine { val runtime: GeckoRuntime; fun whenReady(then: () -> Unit) }`. The page loads for the first time when both extensions are ready, or after 10 seconds without them, with a note in the diary
- Messages: app to extension `{ kind: 'switches', plainLinks, background }`; extension to app `{ kind: 'ready' }` once its page scripts are registered for the next page

- [ ] **Step 1: Write the failing tests.** Unit: the extension's address patterns agree with `isSwayPage` for every address in `addresses.json`. Phone: "Share hands over the plain link" (`screen()` shows `https://youtu.be/abc` without `si=`), "Copy link copies the plain link" (pasted into a field), "on Google's and YouTube's sign-in pages nothing is changed" (there the pasted link keeps `si=`), "while a video plays YouTube thinks somebody is there" (`_lact` younger than 2 s)
- [ ] **Step 2: Run them.** Expected: FAIL
- [ ] **Step 3: Implement.** Manifest version 2 with a background page that stays, `browser.scripting.registerContentScripts` with `world: 'MAIN'`, `runAt: 'document_start'`, and `excludeMatches` for the two sign-in hosts
- [ ] **Step 4: Run them again.** Expected: all pass, and `npm run test:app share keep-playing` still does
- [ ] **Step 5: Commit**

### Task 4: The video goes on when the app is not on screen

**Files:**
- Create: `packages/page/src/main-world/off-screen.ts`
- Modify: `YouTubePage.kt`, `MainActivity.kt`
- Test: `tests/android/background.test.ts`

**Interfaces:**
- Produces: `YouTubePage.stayAwake: Boolean`. On from the first time something plays, off when the controls of Task 5 end

- [ ] **Step 1: Write the failing tests** with a stand-in player that pauses when the page is hidden or its window loses the focus, and that starts the next video from inside `requestAnimationFrame`

| Test | Asserts |
|---|---|
| a video goes on after the home button and with the phone locked | in each state `currentTime` grows by at least 3 s in 5 s; `document.hidden` is false; the page saw no `visibilitychange` and no `blur` |
| the next video starts with the phone locked | the second video's address was asked for and it plays |
| coming back shows the page moving again | two photos of the display a second apart differ |
| with background play off, the video stops when the app is left | paused after the home button |

- [ ] **Step 2: Run them.** Expected: FAIL
- [ ] **Step 3: Implement.** `sessionPictureInPicture.setKeepActive(true)` before the window loses its surface, `setFocused(true)` after it was taken. `off-screen.ts` keeps window `blur` from the page and stands in for `requestAnimationFrame`: callbacks wait in one list that runs with the next real frame, or after 250 ms without one, in order, each with the same time, an error in one not stopping the rest, and cancelled ones left out even if cancelled during the run
- [ ] **Step 4: Run them again.** Expected: all pass
- [ ] **Step 5: Commit**

### Task 5: Controls on the lock screen

**Files:**
- Create: `PagePlayer.kt`, `PlaybackService.kt`, `SoundFocus.kt`
- Test: `tests/android/controls.test.ts`

**Interfaces:**
- Consumes: the engine's `MediaSession.Delegate` of the page's session
- Produces: `class PagePlayer : SimpleBasePlayer`, the page's video as media3 sees it; `class PlaybackService : MediaSessionService`

- [ ] **Step 1: Write the failing tests**, reading `dumpsys media_session`, `dumpsys power`, `dumpsys activity services`

| Test | Asserts |
|---|---|
| the lock screen shows what plays | title, channel, length, state playing |
| pause and play work with the phone locked | `cmd media_session dispatch pause`, then `play`; the page follows both times |
| next is offered only when YouTube has a next video | the action is there with a `nexttrack` handler and gone without |
| the phone stays awake for the sound, and no longer | the lock `SwayDown:playing` is held while playing and gone 60 s after a pause |
| pulling out the headphones pauses | paused after `AUDIO_BECOMING_NOISY` |
| a phone call pauses, and the video goes on after | `adb emu gsm call`, then `cancel` |
| swiping the app away ends it | no service, no media session, no sound |

- [ ] **Step 2: Run them.** Expected: FAIL
- [ ] **Step 3: Implement.** The service starts with the first sound, while the app is on screen, because Android does not allow that later. It stays through the gap between two videos and for ten minutes after a pause. Focus lost for a moment goes to the engine as `notifySystemAudioFocusChange`, focus lost for good pauses
- [ ] **Step 4: Run them again.** Expected: all pass
- [ ] **Step 5: Commit**

### Task 6: uBlock Origin inside

**Files:**
- Create: `tools/fetch-ublock.mjs` (downloads, checks, unpacks into `app/src/main/assets/extensions/ublock/`)
- Modify: `Engine.kt`
- Test: `tests/android/blocking.test.ts`

- [ ] **Step 1: Write the failing tests**

| Test | Asserts |
|---|---|
| the very first page is already without ads | on a new install, `googleads.g.doubleclick.net` and `www.youtube.com/pagead/adview` were never asked for, a picture from `i.ytimg.com` was |
| YouTube's own ad data is gone before its scripts read it | `ytInitialPlayerResponse.adPlacements` is `undefined`, the rest of it is there |
| switched off, everything is loaded as it is | both addresses were asked for, also after `restart()` |

- [ ] **Step 2: Run them.** Expected: FAIL
- [ ] **Step 3: Implement** with `ensureBuiltIn(…, "uBlock0@raymondhill.net")` and `enable`/`disable`
- [ ] **Step 4: Run them again.** Expected: all pass
- [ ] **Step 5: Commit**

### Task 7: Full screen, and the edges otherwise

**Files:**
- Modify: `MainActivity.kt`, theme
- Test: `tests/android/full-screen.test.ts`, with the picture checks of `tests/packaging`

- [ ] **Step 1: Write the failing tests** with Android's own simulated camera cutout switched on

| Test | Asserts |
|---|---|
| a video in full screen covers the whole display | every edge of the display's photo has the video's colour, the camera area included |
| a wide video turns the phone, a tall one does not | the display's rotation |
| Back leaves full screen first | still the same page, system bars back |
| otherwise nothing of the page is under the system's bars or the keyboard | the page's height and the bars add up to the display's; a focused field stays above the keyboard |

- [ ] **Step 2 to 5:** run (FAIL), implement with `onFullScreen`, `WindowInsetsController`, `LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS` (`SHORT_EDGES` before Android 11) and the engine's `OrientationController`, run (all pass), commit

### Task 8: The details page

**Files:**
- Create: `Diary.kt`, `DetailsActivity.kt`, `res/xml/shortcuts.xml`, `apps/android/extension/page.ts`
- Test: `DiaryTest.kt`, `tests/android/details.test.ts`

**Interfaces:**
- Produces: `class Diary(file: File, now: () -> ZonedDateTime) { fun note(what: String); fun text(): String }`, the newest 1000 lines, kept across restarts
- Messages: extension to app `{ kind: 'video', width, height, drawn, dropped }` when a video starts, changes its quality or stops, and `{ kind: 'trouble', what: 'waiting' | 'error', code?, seconds? }`

- [ ] **Step 1: Write the failing tests.** Unit: the 1001st line pushes out the first; an unreadable file starts a new diary; a line break in a note does not make two. Phone: "the details say what happened and not what was watched" (after playing, home, lock, pause: lines for each with its cause, the picture's size, versions of SwayDown, engine, uBlock and Android, the phone's model, whether Android limits the app in the background; neither the stand-in's title nor its address); "Copy copies it"; "the three switches work"
- [ ] **Step 2 to 5:** run (FAIL), implement, run (all pass), commit. The page opens from a long press on the app's icon, "Details and switches", so that it works when YouTube does not

### Task 9: Try it for half an hour, and hand it over

**Files:**
- Create: `tests/android/long.test.ts` (only when asked for by name), icon resources
- Modify: `README.md`, `CLAUDE.md`, `NOTICE.md`, `tools/make-icons.cjs`

- [ ] **Step 1:** 30 minutes locked on GitHub's virtual phone, with the battery unplugged and Android's deep sleep forced, five videos after one another. Expected: at no time longer than 5 s without progress
- [ ] **Step 2:** Read the whole change once as somebody who did not write it, against the spec's "What would make this a failure"
- [ ] **Step 3:** README, "On your phone": getting the file, allowing the installation, what to try, and how to send the details
- [ ] **Step 4:** All tests on Android 8, 14 and 17, then give the person the file for their phone with the four questions from the spec

---

### Task 10: Subscriptions in the bar at the bottom, Shorts optional there

Asked for on 2026-12-23, while the test app was being finished.

**Files:**
- Create: `packages/core/src/bottom-bar.ts`, `packages/core/src/subscriptions-words.json`,
  `packages/page/src/main-world/{page-data,subscriptions-in-bar,no-subscriptions-in-bar}.ts`,
  `packages/page/src/no-shorts-in-bar.css`
- Modify: `apps/android/build.mjs`, `apps/android/extension/{background,messages}.ts`, `Settings.kt`,
  `Engine.kt`, `DetailsActivity.kt`, `strings.xml`
- Test: `tests/unit/bottom-bar.test.ts`, `tests/android/bar.test.ts`

**Interfaces:**
- Produces: `addSubscriptions(answer: unknown, language: string): void` and
  `removeSubscriptions(answer: unknown): void`, which change YouTube's data in place;
  `changeData(change: (answer: unknown) => void): void` for scripts inside the page;
  `Switch.SHORTS` and `Switch.SUBSCRIPTIONS`.

- [x] The entry stands before the last one, is made like its neighbours, and has YouTube's own word
- [x] It is there once when YouTube has it itself, and not in YouTube Music's bar
- [x] Without an account it leads to signing in
- [x] Both switches work, on Android 8, 14, 16 and 17
