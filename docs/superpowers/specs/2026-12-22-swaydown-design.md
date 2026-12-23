# SwayDown: design

Status: approved 2026-12-22 (desktop first, licence moves to GPL 3).

## Intent

One free app that makes YouTube feel like Premium on every device its owner
uses. It is YouTube itself, with the person's real account, plus the things the
official app withholds or charges for.

What was asked for:

1. Runs on Windows, macOS, Linux, Android and iOS, on their current processors.
2. Has every YouTube feature, including the new custom feeds.
3. Signs in to the person's real YouTube account.
4. Blocks what uBlock Origin blocks, with the same kinds of controls. It does
   not have to be uBlock Origin itself.
5. A Download button that needs no account, with a choice of video quality,
   audio tracks and subtitles, saved as one `.mkv`.
6. Background play.
7. On phones, the official app's gestures on a playing video. Among them:
   swiping up on the video for full screen, and pulling down on the description
   for upright full screen. (The examples added 2026-12-23.)
8. Share gives the plain video or playlist link, without trackers.
9. The app's data stays in the app's own folder: all of it for a portable
   version, and as much as the system allows for an installed one. (Added
   2026-12-22, after approval.)
10. A whole playlist can be downloaded at once, and one chosen folder is used for
    every download. (Added 2026-12-22, after approval.)
11. Without an internet connection, downloaded videos can be watched inside the
    app. (Added 2026-12-22, after approval.)
12. Themes: a dark mode in neutral gray, a black one for OLED screens, and one
    where people choose the colours themselves. (Added 2026-12-22, after
    approval.)
13. Full screen is really full, with nothing around the edges. (Added
    2026-12-23, after approval.)
14. On phones, the bar at the bottom has the subscriptions, and Shorts can be
    taken out of it. (Added 2026-12-23, after approval.)
15. None of the site's "Open App" buttons. (Added 2026-12-23, after approval.)
16. On phones, links that would open YouTube's app can open SwayDown instead.
    (Added 2026-12-23, after approval.)

## Goals

- YouTube's own site does the YouTube part, so new features (custom feeds are
  the example) appear without an app update.
- Downloads never touch the person's account unless a video needs it *and* they
  say yes for that video.
- When YouTube changes something, the parts that break most often (ad filters
  and the downloader) repair themselves by updating on their own.
- Everything SwayDown adds can be turned off.

## Non-goals

- App Store or Google Play distribution. Both stores' rules exclude this app.
- Filming Shorts, going live from a phone camera, casting to a TV. These depend
  on Google's own apps.
- Playing copy-protected films on desktop, or downloading them anywhere.
  SwayDown does not touch copy protection.
- 32-bit computers. The desktop engine is no longer published for them.
- Features nobody asked for, such as skipping sponsor segments.

## What would make this a failure even if it works

- Signing in is refused, or puts the person's password anywhere but Google's
  own page. SwayDown must not run any of its own code on Google's sign-in pages.
- Downloads quietly use the account.
- It looks or behaves like a browser with extensions rather than an app.
- It passes itself off as an official YouTube app. It has its own name and icon.

## Constraints found while researching

- Custom feeds are currently US-only, English-only, and need sign-in plus watch
  and search history. The code for them is in YouTube's desktop site; none was
  found in the mobile site.
- Google sometimes refuses sign-in inside apps built on an embedded browser.
  This is the riskiest assumption, so the first build exists to test it.
- YouTube asks the build machine to prove it is not a robot before it opens a
  video. Playback, ad blocking and sign-in need testing on a home connection.
  Listing a video's formats does work from the build machine.
- YouTube downloads now need a JavaScript runtime next to the downloader. The
  desktop engine already contains one.
- Full uBlock Origin cannot be relied on in Chromium any more, and cannot run
  on iOS at all.

## Approaches considered

### How to get "all of YouTube"

| Approach | Trade-off |
|---|---|
| **YouTube's real site inside SwayDown's own window (picked)** | Every feature and the real account come for free. SwayDown's additions depend on the page's structure and need upkeep. |
| Rebuild YouTube's screens on its private interface | Fully native feel, but each feature must be rebuilt, sign-in is fragile, and new features such as custom feeds arrive late or never. |
| Modify Google's official app | Closest to the official app on Android only. Not legal to redistribute, and nothing for desktop or iOS. |

### Desktop engine

| Approach | Trade-off |
|---|---|
| **Electron (picked)** | One codebase for all three systems, mature installers, full control of the window. Sign-in needs care. |
| Firefox's engine with its interface replaced | Runs full uBlock Origin and signs in like Firefox. Replacing its interface is unsupported by Mozilla and breaks between versions. |
| Each system's built-in web view | Smallest download, but three different engines, and weak video support on Linux. |

### Blocking on desktop

| Approach | Trade-off |
|---|---|
| **An engine that reads uBlock Origin's own lists (picked)** | Same filters and page fixes, no dependence on a format Chromium is removing. SwayDown provides the controls. |
| uBlock Origin loaded as an extension | The original controls, but it relies on support Chromium is removing. |
| uBlock Origin Lite | Officially supported format, fewer options, and the desktop engine does not document support for the interface it needs. |

## Desktop design

### The window

A slim SwayDown bar on top, YouTube below it, and a panel that slides over the
right side when needed.

```
+--------------------------------------------------------------------+
| <  >  reload            SwayDown             [down] [shield 42] [=] |
+--------------------------------------------+-----------------------+
|                                            | Download              |
|                                            | Video title           |
|              YouTube                       | Video     1080p60   v |
|                                            | Audio     [x] English |
|                                            | Subtitles [x] English |
|                                            | [ Download  130 MB ]  |
+--------------------------------------------+-----------------------+
```

The panel holds four things: this video's download choices, the list of
downloads, blocking, and settings.

In full screen there is nothing but the video, up to the last pixel on every
side, also at 125 or 150 % scaling. The same goes for F11: no bar and no scroll
bar. The bar comes when the mouse touches the top edge, with a button to leave.
Black strips remain only where a video has another shape than the screen.
YouTube shows some people a row of suggestions at the bottom edge in full
screen. SwayDown leaves it out until somebody scrolls down to it, and a switch
brings it back.

Links that leave YouTube open in the person's normal browser.

### Themes

Settings, under Look, offers four:

| Theme | What it does |
|---|---|
| Same as YouTube | YouTube's own light or dark, as set on YouTube. The start setting. |
| Dark gray | Neutral grays without any tint. |
| Black | Pure black behind everything, for OLED screens. Boxes and menus are only just lighter. |
| Your own colours | Pick the background, the boxes, the text and the accent. |

A theme covers YouTube's pages, the bar, the panel, the player for downloads
and the window's own buttons. It never touches Google's sign-in pages. It is in
place before a page first shows, and a change shows at once, without a reload.

With your own colours, everything else (menus, lines, hover, quieter text) is
mixed from the four, so a page never ends up half recoloured. SwayDown says so
when the text would be hard to read on the chosen background, and one button
goes back to the colours it started with.

YouTube paints its pages from named colour values, most of them with coded
names (`--tffc2fd3a644f6275`) that can change with any release. What a name
stands for shows in its dark value, though: `#0f0f0f` is always the page,
`#212121` a box, `#f1f1f1` the text. So SwayDown reads YouTube's own style
sheet once per release, keeps the names it finds in the data folder, and
replaces them by what they stand for. Sites of YouTube's whose colours it cannot
read keep their own.

SwayDown's bar and panel shift a colour until it can be read, so somebody who
picks black on black can still find the way back.

### Sign-in

Google's sign-in page opens inside the main window and works as it does in a
browser. SwayDown identifies itself as the browser engine it is. If Google
refuses, SwayDown retries once with a different browser identity and says so
plainly if that fails too. No SwayDown code runs on Google's pages.

### Blocking

- Lists: uBlock's own filters, quick fixes, privacy, badware and unbreak lists,
  EasyList, EasyPrivacy and Peter Lowe's list. Optional ones can be switched on.
- The app ships with a copy so the first launch is protected, then refreshes
  in the background. uBlock's quick fixes refresh most often.
- Controls: on/off, choice of lists, own rules, click-to-hide, count of blocked
  requests, update now.
- Fixes must run before YouTube's own code on each page. Running late would let
  the first ad through.

### Downloads

- Reached from a button under the video, the button that appears over any
  thumbnail, the right-click menu, and the bar's Download button. YouTube's own
  Download button opens SwayDown's panel instead.
- The panel lists what the video really has: qualities with sizes, audio tracks
  by language, and subtitles by language, with automatic ones marked. Several
  audio tracks and subtitles can go in one file. "Audio only" is a choice.
- The result is one `.mkv` with named tracks, chapters and title.
- The last choices become the next defaults.
- A whole playlist can be downloaded at once, with one set of choices for all its
  videos. They are numbered in order and go into a folder with the playlist's
  name inside the chosen folder; that inner folder can be turned off.
- The panel shows the folder downloads go to, with a button to change it. The
  choice applies to every download from then on.
- Downloads run signed out. If a video needs an account, the panel explains why
  and offers to use it for that download only.
- The list shows progress, and offers cancel, retry, watch and show in folder.

### Watching downloads

- Finished videos play inside SwayDown, online or not, with the audio track and
  subtitles that were saved, speed, full screen, and background play. SwayDown
  remembers where each video was left.
- When YouTube cannot be reached, the window shows the downloaded videos instead
  of an error, and goes back to YouTube when the connection returns and the
  person wants to.
- Pictures, titles and subtitles are kept with the app's data, so the list looks
  the same offline.
- A file that was moved or deleted is marked, not hidden. A portable version
  still finds its videos when the drive gets a different letter or name.
- A sound format the built-in player cannot play is offered to the person's own
  player instead of playing silently.

### Background play

Closing the window while something plays keeps it playing, with a tray icon to
control it or quit. Media keys and the system's media controls work. YouTube's
"Continue watching?" prompt is answered automatically. All of this can be
turned off.

### Share

Anything copied or shared from YouTube's Share dialog becomes the plain address:
`https://www.youtube.com/watch?v=...` or `.../playlist?list=...`. A start time
stays only if the person ticked it.

### Where things are kept

One folder holds everything SwayDown saves: sign-in, cache, settings, filter
lists, downloader updates, the download list, logs, and unfinished downloads.

| Version | The folder |
|---|---|
| Portable, every system | `data`, next to the app. Finished videos default to `downloads` beside it. |
| Installed on Windows | `data`, inside the folder SwayDown is installed in. Updates keep it. Uninstalling asks. |
| Linux AppImage | `SwayDown-data`, next to the AppImage file. |
| Installed on macOS, or from a Linux package | One `SwayDown` folder in the place the system gives each person for app data. These systems do not let an app write to its own install folder. |

- A portable version that cannot write to its folder says so and stops. It never
  quietly saves somewhere else.
- An installed version whose folder is not writable uses the system's place.
- Finished videos from an installed version default to the person's Downloads
  folder, because uninstalling must never delete someone's videos.
- Settings shows where the folder is and opens it.
- The folder contains the person's YouTube sign-in, so anyone who has a copy of
  it can use their account. The app and the README say this.
- Outside SwayDown's control: entries the installer needs for uninstalling,
  and small files the system makes for every app (window preferences on macOS; on
  Linux a certificate list, the font cache and, for installed versions, the
  graphics driver's cache). On Linux other programs have usually made these
  already.

## Phones (after desktop)

Android has a design of its own since 2026-12-23: `2026-12-23-swaydown-android-design.md`.

- Android: Firefox's engine for apps, with uBlock Origin itself built in.
- iOS 18.4 or later: Apple's web view with uBlock Origin Lite.
- Two layers: one for browsing, one for the playing video, so the video can
  shrink to a mini player while browsing continues.
- Gestures: swipe up for full screen, down to leave it or shrink to the mini
  player, sideways to seek, double-tap to jump 10 seconds, two-finger double-tap
  for chapters, hold for 2x, pinch to fill.
- Custom feeds come from YouTube's desktop page, fitted to the phone.
- Lock-screen controls and background audio.
- The download window, link cleaning and page changes are shared with desktop.

## Shared pieces

Three parts are written once and used everywhere: link cleaning and download
choices (plain logic), the scripts that run in YouTube's page, and the download
window.

## Licence

The repository moves from GPL 2 to GPL 3. The Android downloader library is
GPL 3, and so are uBlock Origin and its lists.

## Left to the builder

- Look of the bar and panel, within "feels like one app with YouTube".
- File naming, how many downloads run at once, how often lists refresh.
- Which libraries to use beyond those named here.
- How the media tool that writes `.mkv` files is built and shipped, provided it
  works offline and is included for every processor.
- Downloader updates: automatic, checked before use, and never blocking the app.
