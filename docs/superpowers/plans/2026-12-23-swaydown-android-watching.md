# SwayDown for Android, first stage: watching

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A video lies on a layer of its own above YouTube, shrinks to a small player with a swipe, follows the phone's turns, and floats when the app is left.

**Architecture:** Two pages of the engine instead of one, both owned by the app: one to browse, one that only ever shows a video. The window draws the page with the video itself, so it can shrink and cut it without the page noticing. YouTube's own page keeps the finger movements it already has; SwayDown takes over only those it lacks.

**Tech Stack:** as in the test app: Kotlin, GeckoView 162, media3-session, TypeScript in the page. Nothing new.

**Spec:** `docs/superpowers/specs/2026-12-23-swaydown-android-design.md` ("Two layers", "The bar at the bottom", "Full screen", "Leaving the app", "Share, links and themes"). Downloads, offline videos, themes and custom feeds are the second and third stage, with plans of their own.

## Global Constraints

- SwayDown's code runs only on youtube.com and its subdomains, never on `accounts.youtube.com`, `consent.youtube.com` or any Google page.
- Everything SwayDown adds can be switched off. With the layer switched off the app is the test app again: one page.
- Installed over the test app, nobody has to sign in again: same `applicationId`, same key, higher `versionCode`.
- Words in the app are plain and in sentence case.
- Android 8 to 17, `targetSdk` 36, `arm64-v8a` and `x86_64`.
- Back "leaves full screen, then closes SwayDown's window, then shrinks the video, then goes back in the lower layer, then leaves the app."
- The video never stops, stutters or loads again because it changes its size.

## Found on 2026-12-23 in YouTube's own page

Its published phone page, run with data and a video of ours, showed:

- A double tap jumps 10 seconds, holding plays at double speed, a swipe up fills the screen and a swipe down leaves it. All of that is YouTube's own and works by touch. **Left to the page.**
- Missing: swiping down outside full screen, pulling down on the description, sideways to seek, pinching, two fingers for chapters. **These are SwayDown's.**
- In upright full screen the page shows controls made for it, but leaves the picture at the top. The picture has to be given the whole height.
- A page that is opened as a whole only puts its video ready and waits for a tap on its big button. Its player says "cued" (state 5) then, and starts with `playVideo()`.
- Every move inside the page is announced as the event `navigate` on `window`, with `detail.href`. Whoever listens first can stop it. The same event with only an `href` opens a video in place.
- The bar above the video is `ytm-mobile-topbar-renderer`; the video is `#player-container-id`, fixed at 48 px, and stays in place when the page scrolls. With the bar hidden both can start at 0.

## Review Focus

1. Two videos tapped quickly after one another: the last one plays, once. (Task 1)
2. A tall video: it keeps its shape as a small player and in the floating window. (Tasks 2 and 5)
3. The window changes while the small player is out, by turning the phone or splitting the screen: the small player stays above YouTube's bar. (Task 3)
4. No internet when a video is opened: the message covers the video's layer only, and Back gives YouTube back. (Task 1)
5. A Short with sound while a video plays small: one of them is quiet. (Task 2)

## Files

| File | Responsibility |
|---|---|
| `apps/android/.../Page.kt` (was `YouTubePage.kt`) | One page of the engine: loading, going back, errors, crashes, being kept awake |
| `apps/android/.../Pages.kt` | Both pages, which one an address belongs to, and what Back means |
| `apps/android/.../WatchLayer.kt` | Draws the page with the video large, small, floating and in between; takes the movements on the video |
| `apps/android/.../SmallPlayer.kt` | The bar of the small player: title, pause, close, and the movements on it |
| `apps/android/.../Shrink.kt` | Where things are during a movement and where they come to rest. Pure |
| `apps/android/.../Fingers.kt` | What a movement on the video means. Pure |
| `apps/android/.../Turning.kt` | When turning the phone fills the screen, and when it leaves it. Pure |
| `packages/page/src/main-world/layers.ts` | Inside the page: hands videos and other pages to the right layer, full screen, fill, chapters |
| `apps/android/extension/page.ts` | Beside the page: tells the app where the video is, passes orders on |
| `apps/android/.../PageFrame.kt` | Shows one page, its cover until it is drawn, and the message without internet |
| `packages/page/src/across.ts` | Text between the two worlds |
| `tools/look/phone-player.mjs` | YouTube's published phone page with a video of ours, for looking |

## Messages

Each page talks to the app directly: `browser.runtime.connectNative('page')`, answered per session. The background script keeps only the registering of scripts.

```ts
type FromPage =
  | { kind: 'fixes'; there: boolean }
  | { kind: 'video'; playing: boolean; width: number; height: number; drawn: number; dropped: number }
  | { kind: 'trouble'; what: 'waiting' | 'error'; seconds?: number; code?: number }
  | { kind: 'open'; address: string; picture?: string }          // belongs to the other layer
  | { kind: 'place'; x: number; y: number; width: number; height: number } // the video, in shares of the page's width and height
  | { kind: 'bar'; height: number };                             // YouTube's bar at the bottom, in the same shares, 0 without one
type ToPage =
  | { kind: 'go'; address: string }        // another video, without loading the page anew
  | { kind: 'full'; on: boolean }
  | { kind: 'fill'; on: boolean }
  | { kind: 'room'; height: number }       // for the small player below the last entry
  | { kind: 'chapter'; next: boolean };
```

---

### Task 1: The video gets a page of its own

**Files:** `Page.kt`, `Pages.kt`, `PagePlayer.kt`, `Engine.kt`, `SwayDown.kt`, `MainActivity.kt`, `Addresses.kt`, `Settings.kt`; `PageFrame.kt`; `layers.ts`, `across.ts`, `youtube-url.ts`, the extension's `page.ts` and `background.ts`, `build.mjs`; tests: `tests/android/{harness,steering,player}.ts`, `tests/android/layers.test.ts`, `AddressesTest.kt`, `tests/fixtures/addresses.json`

**Interfaces:**
- Produces: `class Page(app: SwayDown, role: Role)`, `enum class Role { BROWSE, WATCH }`; `class Pages { val browse: Page; val watch: Page; var shown: Shown; fun open(address: String, picture: String? = null); fun close(); fun back(): Boolean }`, `enum class Shown { NONE, SMALL, LARGE }`; `fun videoIn(address: String): String?` (the path of the video's page, `/watch?v=…` with everything after it); `Switch.LAYER("layer")`
- Tests: `phone.page` is the browsing page, `phone.video` the one with the video; `watch(phone, address)` opens a video as a tap does

- [ ] **Step 1: Failing tests.** Unit: `videoIn` for `/watch?v=a&list=b&t=9`, `youtu.be/a?t=9`, `/live/a`, `/embed/a`, and null for `/shorts/a`, `/@name`, `/watch` without `v`, other sites; the same list for `parseYouTubeUrl`. Phone, in `layers.test.ts`:

| Test | Asserts |
|---|---|
| a video opens above YouTube and leaves the page below as it was | `phone.video` plays the tapped one; the page below keeps its mark, scroll position and address |
| a second video takes the place of the first without loading a page | mark in `phone.video` kept, address changed; two taps within 100 ms end with the second, asked for once |
| what is no video opens below | a channel link under the video changes `phone.page`, and the video goes on |
| Back puts the video away and then goes back below | order of states |
| without internet the message covers the video only | message shown, Back, page below usable; with internet again a new video plays |
| switched off, everything happens in one page | `phone.video` does not exist, the video plays in `phone.page` |

- [ ] **Step 2:** run on Android 14 (FAIL: no second page)
- [ ] **Step 3: Implement.** `layers.ts` decides by `location.pathname === '/watch'` at load whether it is in the page with the video. It listens for `navigate` before YouTube does and stops moves that belong to the other layer, except those that only change what follows `#`. A picture for the first moment comes from the tapped entry, else `https://i.ytimg.com/vi/<id>/mqdefault.jpg`. The page below is told it is not visible while the video covers it. `PagePlayer` follows the page that made the last sound and pauses the other
- [ ] **Step 4:** all phone tests, adapted to two pages, on Android 8, 14, 16, 17 (PASS). **Step 5:** commit

### Task 2: Shrinking

**Files:** `WatchLayer.kt`, `SmallPlayer.kt`, `Shrink.kt`, `MainActivity.kt`, `Pages.kt`, `layers.ts`; tests `ShrinkTest.kt`, `tests/android/small-player.test.ts`

**Interfaces:**
- Produces: `data class Box(left, top, right, bottom: Float)`; `fun smallBox(window: Box, bar: Float, height: Float, shape: Float): Box`; `fun between(large: Box, small: Box, progress: Float): Box`; `enum class Rest { LARGE, SMALL, GONE }`; `fun restAfter(progress: Float, speed: Float): Rest` (speed in small-player distances per second, down positive); `class WatchLayer { var progress: Float; var place: Box; fun settle(rest: Rest) }`

- [ ] **Step 1: Failing tests.** Unit: the small box of a wide video is 16:9 and of a tall one narrower, both the same height and above the bar; `between` at 0, 0.5 and 1; `restAfter(0.2, 0) = LARGE`, `(0.6, 0) = SMALL`, `(0.1, 3) = SMALL`, `(0.9, -3) = LARGE`. Phone, with real fingers (`input swipe`):

| Test | Asserts |
|---|---|
| swiped down, the video is small above YouTube's bar and plays on | photo: the video's colour in the small box and nowhere else; no gap in `played`; a button of the page below works |
| a tap or a swipe up brings it back | photo: large again; same page, same video |
| swiped away sideways it ends | `phone.video` has nothing that plays, the controls leave the lock screen |
| a short swipe does nothing | large, playing |
| pause and close in the small player | paused; gone |
| a tall video keeps its shape | photo: the box is narrower |
| a Short with sound quietens the video | one of the two paused |
| scrolling under the video and taps on it still reach YouTube | page scrolled, the page's own tap handler ran |

- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** The page with the video uses the engine's `BACKEND_TEXTURE_VIEW`. `WatchLayer.dispatchDraw` draws it cut to the video at `between(place, small, progress)`, and the rest of the page fading out in the first half of the movement. The page itself is never laid out anew. The strip above the video is black, so the clock is light. Only a movement that begins on the video and goes down more than sideways is taken from the page
- [ ] **Step 4:** run (PASS). **Step 5:** commit

### Task 3: Turning and filling

**Files:** `Turning.kt`, `MainActivity.kt`, `WatchLayer.kt`, `layers.ts`; tests `TurningTest.kt`, `tests/android/full-screen.test.ts`

**Interfaces:**
- Produces: `class Turning { fun window(sideways: Boolean): Wish; fun phone(sideways: Boolean): Wish; fun full(on: Boolean, upright: Boolean): Wish }`, `data class Wish(val full: Boolean?, val orientation: Int?)`; `WatchLayer.pulled: Float` (0 as it is, 1 in the middle of the display)

- [ ] **Step 1: Failing tests.** Unit, for `Turning`: sideways with a wide video large → fill; upright again → leave; filled by the button while upright → turn the window and wait for the phone; left by the button while sideways → stay upright until the phone is; nothing for a tall video, a small player or no video. Pulled down on the description → full, the window stays as it is held. Phone: pulling down on the description, when it is scrolled to its top, takes the video to the middle of the display with everything else gone, and it plays on; scrolled further down the same movement only scrolls; a short pull does nothing; a swipe down on the video leaves it again; turning fills the display to every edge and turning back leaves it, the video plays on; a swipe up does it without turning; a pinch outwards leaves no bars, inwards brings them back, and the next video remembers it; the small player keeps its place when the phone is turned
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** Full screen is asked for on `#player-container-id`, as YouTube's button does, with the engine's `full-screen-api.allow-trusted-requests-only` off. In full screen the picture gets the whole display with `object-fit: contain`, and `cover` when it is to fill it. Whether something below the finger can still scroll back is asked of the engine with `onTouchEventForDetailResult`
- [ ] **Step 4:** run (PASS). **Step 5:** commit

### Task 4: Seeking and chapters

**Files:** `Fingers.kt`, `WatchLayer.kt`, `layers.ts`; tests `FingersTest.kt`, `tests/unit/chapters.test.ts`, `tests/android/seeking.test.ts`

**Interfaces:**
- Produces: `class Fingers(slop: Float, box: Box, strip: Float) { fun on(touch: Touch): Meaning? }`, `sealed interface Meaning { Shrink(dy), Seek(dx), Pinch(scale), Chapter(next) }`; `fun seekTarget(at: Double, length: Double, share: Float): Double` (the whole width is 90 seconds, or the whole video if it is shorter); `chaptersIn(answer: unknown): number[] | undefined` in `packages/core/src/chapters.ts`

- [ ] **Step 1: Failing tests.** Unit: sideways more than down is seeking, down more than sideways is shrinking, up is nobody's; the lowest strip of the video belongs to YouTube's own time line; `seekTarget` stays between 0 and the end; chapters from YouTube's data in seconds, none without markers. Phone: swiping sideways shows the time and jumps on letting go, there and back; in full screen too; YouTube's time line still works; a double tap with two fingers goes to the next chapter, on the left to the one before; a live broadcast does not seek
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** **Step 4:** run (PASS). **Step 5:** commit

### Task 5: The floating window

**Files:** `MainActivity.kt`, `WatchLayer.kt`, `AndroidManifest.xml`, `Settings.kt`; test `tests/android/floating.test.ts`

**Interfaces:** Produces: `Switch.FLOATING("floating")`

- [ ] **Step 1: Failing tests.** Going home while a video plays: Android's floating window shows only the video in its shape, the video plays on without a gap; back in the app it is where it was; with the phone locked there is only sound; closing the floating window stops the video; paused, or switched off, nothing floats; a tall video floats tall; from the small player too
- [ ] **Step 2:** run (FAIL). **Step 3: Implement** with `setAutoEnterEnabled` from Android 12 and `onUserLeaveHint` before. The engine's page keeps the size it had; `WatchLayer` draws the video over the whole floating window
- [ ] **Step 4:** run (PASS). **Step 5:** commit

### Task 6: Links, no "Open App", coming back, switches

**Files:** `AndroidManifest.xml`, `MainActivity.kt`, `Pages.kt`, `Addresses.kt`, `DetailsActivity.kt`, `strings.xml`, `packages/page/src/no-open-app.css`; tests `tests/android/{links,start,details}.test.ts`

**Interfaces:** Produces: `fun webAddress(link: String): String?` (`vnd.youtube:ID`, `vnd.youtube://ID?t=9`, `vnd.youtube:///watch?v=ID`, `youtube://…` as an address of `m.youtube.com`); `Switch.APP_BUTTONS("appButtons")`

- [ ] **Step 1: Failing tests.** A video's link from another app opens large, also when SwayDown was not running; one that is meant for YouTube's app (`vnd.youtube:`) does, too; another YouTube link opens below; the "Open App" buttons are not to be seen, and with the switch off they are; two rows lead to Android's settings for opening links, SwayDown's and, where it is installed, those of YouTube's app; after Android ended the app while a video was open, both are there again, the video where it was; the switches for the small player and the floating window work
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** **Step 4:** run (PASS). **Step 5:** commit

### Task 7: Look at it, and hand it over

- [ ] **Step 1:** `tools/look/phone-player.mjs` shows YouTube's published page with a video of ours: the bar above the video gone, full screen, filling, handing over. The look at the real YouTube on GitHub's phone, with photos of large, small and floating
- [ ] **Step 2:** Half an hour locked, in deep sleep, with the layer
- [ ] **Step 3:** Read the whole change once as somebody who did not write it, against the spec's "What would make this a failure"
- [ ] **Step 4:** README, CLAUDE.md, NOTICE; `versionCode` 2; all tests on Android 8, 14, 16 and 17 and on the desktop; give the person the file
