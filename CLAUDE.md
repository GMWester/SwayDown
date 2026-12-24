# SwayDown

A YouTube app for Windows, macOS and Linux (Electron), and one for Android in the making (Kotlin with
Firefox's engine), with iOS to follow. It shows YouTube's own site and adds blocking, downloads without
an account, background play, plain share links and themes. What it has to do, and why, is in
`docs/superpowers/specs/`; the plans are in `docs/superpowers/plans/`.

## Rules that hold everywhere

- SwayDown's code runs only on youtube.com and its subdomains, never on `accounts.youtube.com`,
  `consent.youtube.com` or any Google page (`isSwayPage` in `apps/desktop/src/main/navigation.ts`).
- A download uses the person's account only when they pressed a button that says so, for that one
  download.
- Everything saved goes under the one data folder (`data-folder.ts`). Nothing is written elsewhere.
- Every addition can be switched off.
- Words in the app are plain and in sentence case. No tool names outside About.
- It never poses as an official YouTube app: own name, own icon.
- No analytics.

## Where things are

- `packages/core/src`: logic without Node or a page, to be shared with the phone apps.
- `packages/downloads/src`: the queue, the downloader and its updates, without Node. What they need from
  whoever runs them is `Host` (`host.ts`); on a computer that is `apps/desktop/src/main/downloads/node-host.ts`.
- `packages/page/src/main-world`: runs inside YouTube's page. `isolated`: runs beside it, out of its
  reach. Also meant for the phone apps, so nothing from Electron in here.
- `apps/desktop/src/main`: the app itself. `preload`: the two openings between pages and the app.
  `ui`: the bar with the player and library (`bar.tsx`) and the panel (`panel.tsx`), in Preact.
- `apps/desktop/src/shared/contract.ts`: all the pages are told and may ask for.
- `packages/window/src`: the window for downloads, in Preact, for the desktop's panel and for the phone.
- `apps/android`: the Android app. `extension` is SwayDown's own part beside the page and uses the
  scripts in `packages/page`. Its background runs `packages/downloads`; what those need, `Host.kt` does. `Addresses.kt` has the rules of the desktop's `navigation.ts`, and
  `tests/fixtures/addresses.json` holds both to them.
- `tests/stand-in/internet.ts`: answers in place of the internet, for the desktop and the phone tests.
- `apps/android/extension/appearance.ts`, `styles.ts`, `hidden.ts`, `daily.ts`: the theme on YouTube's pages,
  what somebody has hidden there, and the daily look at YouTube's page for computers. `Look.kt` has the colours
  of everything that is not a page.
- `tools/android/make-key.html` and `sign.sh`: the real app's key, which only its owner has. GitHub builds the
  real app (`-Preal`) once the secret `SWAYDOWN_KEY` is there.
- `tools/android/programs.mjs`: Python with yt-dlp, QuickJS and ffmpeg for the Android app (`Tools.kt`).
- `tools`: fetch or build what is bundled. `build/` holds the results and is not in git.

## Commands

```
npm run check               types and unit tests, a few seconds
npm run test:app            the real app against a stand-in internet, about 40 s
npm run test:integration    the real downloader and media tool against a local server
npm start                   the app, with its data in .swaydown-dev/
npm run build:android       uBlock Origin, the programs and SwayDown's extension into the Android app
                            (needs Android's NDK, in ANDROID_NDK_HOME or ANDROID_HOME/ndk), then
                            cd apps/android && ./gradlew testDebugUnitTest assembleRelease
npm run test:phone          the finished Android app on the phone or virtual phone that is connected
```

`node tests/app/run.mjs panel themes` runs single files after `npm run build`. The app tests need
`build/media/<target>` (`tools/media/build.sh`, with `ZIG` set) for making videos to play. Integration
tests also need `node tools/fetch-downloader.mjs <target>`; the app needs `node tools/fetch-lists.mjs`.

`PHONE_REAL_APP=release/SwayDown-x86_64.apk npm run test:phone start` tries the real app. A commit with "Try the real app"
or "Try half an hour" in its message has GitHub do that, or leave a phone alone for half an hour. A release needs both.

`npm run test:phone real-player` moves YouTube's own page and player in the app with fingers, with a video
of ours in it. `npm run test:phone background` runs single files. A virtual phone without KVM is about fifteen times
slower: `PHONE_PATIENCE=12`. `tools/android/start-phone.sh` starts one where there is KVM.

`node apps/android/build.mjs && node tools/look/phone-player.mjs` (with `CHROMIUM` set if Chrome is not
installed) says whether YouTube's own phone page still does what SwayDown relies on, with a video of ours.

`adb shell dumpsys activity io.github.gmwester.swaydown.test/io.github.gmwester.swaydown.MainActivity`
says where the app thinks everything is, how it took the last touch, and what its own player does.

`node apps/android/build.mjs && node tools/look/phone-window.mjs <folder>` takes pictures of the phone's
window for downloads with made-up news.

GitHub builds all six desktop versions and tries each on a real machine of its kind. It tries the
Android app on virtual phones with Android 8, 14, 16 and 17, and half an hour in deep sleep. Changing
the last line of `look.yml` lets it look at the real YouTube in the app, with photos in the log.

A tag like `v1.0.0` publishes the Windows app and the Android app (`release.yml`, `tools/release.sh`): the very files
that the runs for that commit have built and tried, both of which must be green. The words are in `docs/releases/`.
Tags and releases only when the owner asks for them.

## Things that are not obvious

- TypeScript is only stripped, not compiled: no enums, no parameter properties, imports end in `.ts`.
- The YouTube view, the panel and the bar are three pages on top of each other. The bar's page also
  holds the player and the offline library, and shows when the YouTube view is hidden.
- YouTube reads its ads in its first inline script. What has to come before that is handed over by
  the synchronous `youtube:start` message. If its answer is never set, the page hangs.
- YouTube's colour names are coded and change with its releases. Themes go by the value a name has in
  YouTube's dark theme (`themes.ts`), read from its style sheet at run time.
- The filter engine misreads some uBlock rules in a way that would block all video.
  `build-engine.ts` leaves those out, and `dropHarmfulRules` catches what slips through. Keep both.
- `page-fixes.json` is uBlock's scriptlet code. The lists update by themselves; this does not.
- The engine lets no request end up at a `data:` address, though that is how the lists give the stand-ins
  for ad scripts. They are served from `sway-stand-in://` (`attach.ts`). Without them YouTube's player
  reports an ad blocker.
- The fixes have to share `scriptletGlobals` (`together` in `blocker.ts`). On their own, each wraps the
  wrapper of the one before and calls it twice, which made YouTube's player 256 times slower.
- The engine plays `.mkv` with H.264, VP9 or AV1 and Opus or AAC, but no Dolby.
- Stop the downloader with SIGINT, not SIGTERM, or it loses what it has not written yet.
- After the window is closed news still arrives. Asking a destroyed window anything throws.
- YouTube asks machines in data centres to prove they are no robots. Real playback, ads and sign-in can
  only be tried at home. Do not try to get around it.
- Android: there are two pages (`Pages.kt`): YouTube, and above it one that only ever shows a video.
  `layers.ts` runs in both, tells them apart by `/watch` in the address they were loaded with, and hands
  over what belongs to the other one. `WatchLayer` draws the upper one large, small, floating and in
  between; the page itself never changes its size for that.
- Android: YouTube's own page knows double taps, holding, and swiping up and down for full screen. Those
  stay its own. `Fingers.kt` reads only the rest.
- Android: engine 162 may take a video for something nobody can control, for good, when a page starts it
  before its length is known. So the engine's own `MediaSession` is not used: `media.ts` and the
  extension's `page.ts` tell what plays, and carry out what is pressed on the lock screen.
- Android: the pages belong to the app (`SwayDown.kt`), not to its window. While something plays, the
  engine takes its page for visible even when the app is not (`stayAwake`). Without a display it makes
  no calls for new frames, so `off-screen.ts` makes them.
- Android: the engine puts a page to sleep and wakes it by the place it draws on. The upper page's stays when
  the window goes, so `tell` in `PageFrame.kt` says it by hand. After floating, a page that nothing moves on is
  black until it is asked for a new picture (`makeSure`).
- Android: `isInPictureInPictureMode` is not to be trusted. Since Android 11 it says yes as soon as somebody leaves,
  and for good when they are back before the window has become small. Before that it says yes for a moment after the
  end. `floats` in `WatchLayer.kt` knows. Nor is the shape of the window: news of the small one may come when it is
  gone (`isSmall`).
- Android 14 and 16 themselves lose their hold of an app that comes back while its window is on the way to being small,
  about a third of a second: it stays squeezed into that place, or black, until it is left once more. Their own notes say
  so ("No transition roots", `wm shell protolog enable-text WM_SHELL_TRANSITIONS`). Tests must not come back just then.
- Android: the engine starts extensions that Android has ended only when somebody looks at the app. While
  downloads are on their way, `Host.bringBack` does it.
- Android: the app keeps the theme and its colours (`Settings.look`, `Settings.colors`), because it needs them
  before the extension runs. The extension works them out and tells it.
- YouTube's phone page gets one style sheet, light or dark, by a cookie. Its colour names are the desktop
  page's, whose sheet has both themes, so new names are learnt from there (`daily.ts`).
- Custom feeds are only on YouTube's page for computers. Whoever has them gets a chip there with
  `ATTRIBUTE_FILTER_TYPE_CUSTOM_FEED` in its name. That page's home fits a phone by itself.
- Android has no picker for colours. `<input type="color">` does nothing there, so the window has sliders.
- Android: programs only run from the folder with the app's libraries, and Android puts there only what is
  called `lib….so`. Python finds its parts under their own names through links (`Tools.prepare`).
- Android: programs are built with Android's own NDK. Those built with others use system calls for which
  Android ends an app's programs on Intel processors.
- Android: a program hears that it is to stop when its input is closed (`python.c`), which also happens when
  the app is gone. It then ends everything it has started.
- Android: YouTube's page above and a saved video share the upper layer. Whichever is on is `Pages.stage`.
- Android: nothing unfinished ever lies among the person's videos. A video is written in the app's own folder
  and then copied (`Shelf.kt`), so it needs room twice for a moment.
- Android: anything the engine does for a visible page, it then does in the background too. That is why
  its way of keeping the display on is switched off.
- Android: uBlock Origin prepares its fixes for a site when it meets it for the first time after it started
  or renewed its lists, which is too late for that very page. So it meets YouTube on `robots.txt` before
  YouTube opens (`meet` in `Engine.kt`), and the page for computers once there are custom feeds. Should it be late all
  the same, `extension/page.ts` notices, and the page is loaded again.
- Android: short of memory, the engine lets go of scripts for pages that were not used for five seconds, and reads them
  again when a page is asked for. An answer within two or three thousandths of a second is quicker than that, so
  the stand-in internet takes 80 (`noting` in `harness.ts`).
- Android: `tabs.removeCSS` does not take off what `contentScripts.register` has put on. So a script brings the styles
  (`styles.ts`).
- Android: between two videos the page may have no player at all. An app that goes quiet then loses its
  place in the foreground and gets it back only on the display, so `PagePlayer` waits a minute.
- Android: `targetSdk` stays at 36 until sound in the background is proven with 37, which is stricter.
- Android: the engine keeps two lists of its extensions. Ended between saving the one and the other,
  during the very first start, it knows them ever after but never starts them. `put` in `Engine.kt` sees
  that by the missing `baseUrl` and puts them in their place again.
- Android: AndroidX's `enableEdgeToEdge` goes back to the colours it was given first whenever the phone
  is turned. `drawBehindBars` does it instead.
- Android: `DetailsActivity` has a task of its own. In the app's, it would open inside the floating window.
- YouTube's ways into its own app are told by `nativeAppDeeplinkEndpoint` in its data, in any language.
- Android: the engine takes a new version of a built-in extension only when its version number differs.
  `apps/android/build.mjs` makes the number from the content.
- Android: the packaging tool drops folders whose name begins with `_` unless told not to.
- On phones YouTube's page builds its bar at the bottom from data it asks for (`/youtubei/v1/guide`).
  `subscriptions-in-bar.ts` adds to that data and leaves the rest to the page. Before the data has come,
  the bar has entries of its own with other class names.
- YouTube asks "still watching?" differently on phones: a clock that only keys and touches stop.
- The repository names its commits with SHA-256, which older tools and GitHub actions do not know.
