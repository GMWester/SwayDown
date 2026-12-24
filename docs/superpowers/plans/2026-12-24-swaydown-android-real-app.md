# SwayDown for Android, third stage: themes, custom feeds, the real app

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The four themes on everything one sees, "Hide this", custom feeds from YouTube's desktop page, all settings in SwayDown's window, and the app under its own name with its own secret key.

**Architecture:** The choices live in the extension's `settings.json`, in the same `Settings` the desktop has. The extension turns a theme into style rules for YouTube's pages with the desktop's `themes.ts`, and sends the app the colours for what is not a page. Custom feeds are YouTube's desktop home page in the lower layer, one column wide. The real app is the test app with another id, name, icon and key.

**Tech Stack:** as before.

**Spec:** `docs/superpowers/specs/2026-12-23-swaydown-android-design.md` ("Blocking", "Custom feeds", "Share, links and themes", "Signatures"), and `2026-12-22-swaydown-design.md` for the themes themselves.

## Global Constraints

- Themes cover both layers, the small player, SwayDown's window, the saved videos and Android's own bars. "Same as YouTube" changes nothing at all.
- Everything SwayDown adds can be switched off.
- SwayDown's code runs only on youtube.com and its subdomains, never on `accounts.youtube.com`, `consent.youtube.com` or any Google page.
- People who do not have custom feeds do not see the button once SwayDown knows that.
- The real app's key is never in the repository, in a log or in an artifact.
- Android 8 to 17, `targetSdk` 36, `arm64-v8a` and `x86_64`.
- The desktop app keeps every behaviour it has. Its tests are the proof.

## Found on 2026-12-24

- **Colours.** YouTube's phone page names its colours with the same coded names as the desktop page. All 56 that change between light and dark there are in `youtube-colors.json` already, with the same dark values, and `youtubeCss` makes the real phone pages gray, black or anything else as they are. It does not have both themes in one style sheet: the server sends the light or the dark one, by a cookie that the page sets after its first visit. So new names are learnt from the desktop page's sheet, which has both (`https://www.youtube.com/?app=desktop`, without cookies).
- Left over in the pictures: the page "You" without an account has a gray gradient behind it that stays gray in "Black".
- **Custom feeds** are only in the desktop page's scripts. Whoever has them gets a chip on the desktop's home page whose `uniqueId` is `ATTRIBUTE_FILTER_TYPE_CUSTOM_FEED_CREATE_FEED`; the feeds themselves come as `feedCustomizationFormViewModel` and `customFeedCreatorViewModel`. The phone page's scripts have none of them.
- **The desktop page on a phone** comes with `https://www.youtube.com/?app=desktop`, which without `persist_app` is not remembered.

## Review Focus

1. A theme is picked while YouTube is light: the very first page after that is dark already, without a flash of white. (Task 2)
2. YouTube renames its colours: the next start shows YouTube's own look at worst, never unreadable text. (Task 2)
3. Own colours with light text on a light ground: SwayDown's own parts stay readable. (Task 3)
4. Somebody hides a thing that holds the whole page: the rule can still be taken back. (Task 4)
5. No key on GitHub: everything else is built as before, and the run says what is missing. (Task 6)

## Files

| File | Responsibility |
|---|---|
| `packages/window/src/sections/{look,own-rules,switches,about}.tsx` | Settings that both apps have. `look.tsx` comes from the desktop |
| `apps/android/extension/{appearance,hidden}.ts` | Style rules for YouTube's pages: the theme, and what was hidden |
| `apps/android/extension/colors.ts`, `packages/core/src/youtube-colors.json` | What YouTube's colours are called, and learning new names |
| `.../Look.kt` | The colours of everything that is not a page |
| `packages/page/src/isolated/phone-feeds.ts`, `feeds.css` | The desktop page fitted to the phone, and the button among the chips |
| `apps/android/app/build.gradle.kts`, `.github/workflows/android.yml` | The real app beside the test app |

---

### Task 1: All settings in SwayDown's window

**Interfaces:** Produces for the window: `PhoneState.switches: Record<SwitchName, boolean>`, `PhoneActions.setSwitch(name: SwitchName, on: boolean): void`, `PhoneActions.copyDetails(): Promise<void>`; for the app: `Settings.set(switch, on)` tells the extension and the window

- [ ] **Step 1: Failing tests** (`tests/android/settings.test.ts`): the section Settings shows every switch of `Switch` with its state; turned there, it is turned in the details page as well, and the page is loaded anew; the version of the app, the engine, uBlock Origin and the downloader stand under About; the details can be copied from there
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** `look.tsx` moves to `packages/window` and takes `sway` from there. **Step 4:** run, with `npm run test:app` for the desktop (PASS). **Step 5:** commit

### Task 2: YouTube's pages in the theme

**Interfaces:** Consumes `paletteFor`, `youtubeCss`, `readColorNames` of `themes.ts`. Produces `class Appearance { static open(host: AppHost): Promise<Appearance>; use(look: Look): Promise<void>; learn(sheet: string): Promise<void> }`

- [ ] **Step 1: Failing unit tests** (`tests/unit/themes.test.ts`): `readColorNames` of a dark and a light sheet of the phone page finds the page (`#0f0f0f`), a box and the text, and leaves out what is the same in both; a sheet without them changes nothing
- [ ] **Step 2: Failing tests on phones** (`tests/android/themes.test.ts`): each theme gives a stand-in page with YouTube's names the right ground, boxes, text and links, on both layers, from its first picture on; "Same as YouTube" leaves it alone; the pages change at once when a theme is picked
- [ ] **Step 3:** run (FAIL). **Step 4: Implement.** The rules go in with `contentScripts.register({ css: [{ code }], runAt: 'document_start' })`, and into open pages with `tabs.insertCSS` and `removeCSS`. The engine's `preferredColorScheme` follows the theme. **Step 5:** run, and look at YouTube's real pages in all four (`tools/look/phone-themes.mjs`) (PASS). **Step 6:** commit

### Task 3: Everything else in the theme

**Interfaces:** Consumes `ownColors(palette)`. Produces `class Look(app) { val ground: Int; val page: Int; val text: Int; val quiet: Int; val raised: Int; val accent: Int; val dark: Boolean; fun use(colors: JSONObject?); fun listen(listener: () -> Unit) }`, kept for the next start

- [ ] **Step 1: Failing test:** with "Black" the ground of the small player, the list of saved videos, the message without internet, the sheet and Android's bars is `#000000` or its box `#121212` (photos), also right after a start without internet; with own light colours the phone's clock is dark
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** Every `getColor(R.color.…)` goes through `Look`. **Step 4:** run (PASS). **Step 5:** commit

### Task 4: Hide this

**Interfaces:** Consumes `pickToHide(hooks, at)` of `picker.ts`. Rules are kept as on the desktop, `m.youtube.com##selector`, in `settings.blocking.ownRules`

- [ ] **Step 1: Failing tests:** "Hide something on the page" in the settings closes the window and lets a finger point; what was hidden is gone on the next visit, too; "Undo" and the list in the settings bring it back; a long press on a picture or a link offers "Hide this"; uBlock Origin's own settings open from there
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** **Step 4:** run (PASS). **Step 5:** commit

### Task 5: Custom feeds

**Interfaces:** Produces `Pages.feeds(open: Boolean)`; the extension tells `{ kind: 'feeds', there: boolean }` once a day

- [ ] **Step 1: Failing tests** with a stand-in that has a desktop home page with `ATTRIBUTE_FILTER_TYPE_CUSTOM_FEED_CREATE_FEED` in its data: the button is among the chips; without it in the data there is no button; pressed, the desktop's home is there, one column wide, without YouTube's bars, with a way back; a video opens above it on the phone's page, anything else on YouTube's phone page
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** Whether there are custom feeds shows in the data of `https://www.youtube.com/?app=desktop`, asked for with the person's cookies. **Step 4:** run, and look at YouTube's real desktop home page this way (PASS). **Step 5:** commit

### Task 6: The real app

- [ ] **Step 1:** `./gradlew assembleRelease -Preal` gives `io.github.gmwester.swaydown`, "SwayDown", the icon without the word test, version 1.0.0, signed with `SWAYDOWN_KEY` (the keystore in Base64) and `SWAYDOWN_KEY_PASSWORD`; without them it stops and says so. A unit test of the workflow: no secret is ever printed
- [ ] **Step 2:** GitHub builds it beside the test app when both secrets are there. Installed beside the test app, both work, and links from other apps can go to either
- [ ] **Step 3:** Ask the person to set the two secrets, with a step by step guide in plain words. Nobody else can do it
- [ ] **Step 4:** README, CLAUDE.md, NOTICE; all tests on Android 8, 14, 16, 17 and on the desktop; half an hour in deep sleep; the whole change read once against the spec; give the person the file
