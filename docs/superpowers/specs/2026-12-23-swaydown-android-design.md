# SwayDown for Android: design

Status: approved 2026-12-23. Builds on `2026-12-22-swaydown-design.md`, which says
what SwayDown is and lists the sixteen things that were asked for. This document
covers what is different on a phone.

## Intent

The official YouTube app's comfort without what it charges for or withholds. It is
YouTube itself, with the person's own account, and it feels like an app: a video
shrinks and keeps playing while you look for the next one, swipes do what they do in
the official app, and the sound goes on when the phone is locked.

## Goals

- Signing in, watching, blocking and background play work on a real phone before
  anything else is built. These four cannot be tested from the build machine.
- The gestures of the official app: swipe up on the video for full screen, down to leave
  it or to shrink the video, down on the description for upright full screen, sideways to seek, double-tap to jump 10 seconds, double-tap with
  two fingers for the next or previous chapter, hold for double speed, pinch to fill
  the screen.
- Full screen covers the whole display, the area around the camera included.
- The same download window as on the computer: quality, languages, subtitles, one
  `.mkv` each, into one folder the person picks, whole playlists at once.
- Saved videos play without internet, with the same gestures.
- Plain share links, the four themes, custom feeds.
- Everything SwayDown adds can be switched off.

## Non-goals

- The Play Store. Its rules exclude this app.
- Notifications about new videos, casting to a TV, filming Shorts or going live. They
  depend on Google's own services.
- Phones with a 32-bit processor. The downloader's language is about to drop them.
- Features nobody asked for, such as skipping sponsor segments.

## What would make this a failure even if it works

- Google refuses the sign-in, or any SwayDown code runs on Google's pages.
- The video stops when the phone is locked.
- It feels like a browser: address bar, tabs, pages that reload when you come back.
- A download uses the account without somebody having said so for that download.
- An update cannot be installed over the old version, and sign-in and downloads are
  lost.

## Found while researching (2026-12-23)

- **Background play.** Since January 2026 YouTube's mobile site stops videos in the
  background for people without Premium. The switch for it is set on the page, and the
  page goes by whether it is visible and, as its scripts show, by whether its window has
  the focus. Firefox has an answer of its own since version 156, still switched off: it
  tells the page that it is visible. In an app this works without telling the page
  anything, because the app decides whether the engine takes the page for visible. Tried
  on a virtual phone: after the home button and with the phone locked, the video and the
  page's clocks go on and the page notices nothing. Only one thing stops, the call the
  engine makes for each new frame, which YouTube uses for part of its work, so SwayDown
  has to make that call itself. The desktop site's player has no block at all and is the
  way out if the mobile one tightens.
- **Custom feeds** are rolling out in the US and in English only. The code for them
  is in the desktop site's scripts; the mobile site's have none.
- **Installing.** Since 30 September 2026 phones in Brazil, Indonesia, Singapore and
  Thailand refuse apps whose maker is not registered with Google; the rest of the
  world follows in 2027. A person can allow such apps once in the phone's settings.
  That takes a restart and a wait of one day.
- **The engine** is current (version 162 of 18 December 2026), needs Android 8, and
  exists for 64-bit ARM and x86. uBlock Origin has a popup of its own for it.
- **The existing downloader library for Android** has not been updated since November
  2025. Its parts can be had from sources that are kept up to date.
- **The mobile site** looks nearly like the official app since that was redesigned in
  October: search on top, large pictures, and Home, Shorts and You at the bottom.
- **Finger movements.** The mobile site's player knows some of the official app's itself:
  double tap, holding, and swiping up and down for full screen. Those stay with it, so that
  they look and feel as YouTube makes them. The app's layer takes only the others.

## Approaches considered

### Engine

| Approach | Trade-off |
|---|---|
| **Firefox's engine for apps, with uBlock Origin itself inside (picked)** | The real uBlock Origin with its own settings and updates. Google lets people sign in as in Firefox. Adds about 100 MB. |
| Android's built-in web view | Small, but Google refuses sign-in there, and it runs no extensions. |
| A native app on YouTube's private interface | Smooth, but every feature has to be rebuilt, and sign-in, history and custom feeds are fragile or missing. |

### Which of YouTube's pages plays the video

| Approach | Trade-off |
|---|---|
| **The mobile site for browsing and watching (picked)** | Made for this screen, with comments and suggestions in place. SwayDown has to keep it from noticing the background. |
| The desktop page, fitted to the phone | No background block at all, but its layout has to be bent into shape and breaks more often. Kept as the way out, and used for custom feeds. |

### Where gestures are recognised

| Approach | Trade-off |
|---|---|
| **In the app, on a layer above the video (picked)** | The video follows the finger without delay, and saved videos get the same gestures. The app has to know where on the page the video is. |
| In YouTube's page | Knows the video, but the page cannot shrink itself into a corner of the app. |

### Downloader

| Approach | Trade-off |
|---|---|
| **yt-dlp as on the desktop, run by a Python and a small JavaScript engine that come with the app (picked)** | Same behaviour, same repairs by itself, same explanations. The parts have to be put together. |
| The ready-made library `youtubedl-android` | Less work, but no release for over a year. |
| NewPipe's extractor | Made for Android, but different results, and a second thing to keep working. |

## Design

### Two layers

```
 Browsing                  Watching
+----------------------+  +----------------------+
| Search               |  |                      |
| Feeds  Music  Live   |  |  video: swipe, tap,  |
| +------------------+ |  |  hold, pinch         |
| |    thumbnail     | |  |                      |
| +------------------+ |  +----------------------+
| Title, channel       |  | Title                |
|                      |  | Like  Share  Download|
| [video]  Title     x |  | Comments             |
| Home Shorts Subs You |  | More videos          |
+----------------------+  +----------------------+
   ^ mini player, after swiping the video down
```

- The lower layer is YouTube's mobile site for everything but watching: home, search,
  Shorts, channels, the person's own page.
- Tapping a video opens the upper layer, which slides up over it. It holds the same
  video's page: the video on top, title, buttons, comments and suggestions below.
- Swiping the video down shrinks it to a small player above YouTube's bottom bar, with
  title, pause and close. The lower layer is usable at once. Swiping it up or tapping
  it brings the video back; swiping it away sideways ends it.
- A link in the upper layer that leads to another video stays there. Any other link
  opens in the lower layer and shrinks the video.
- Back leaves full screen, then closes SwayDown's window, then shrinks the video, then
  goes back in the lower layer, then leaves the app.
- Links to other sites open in the person's browser, except the steps of signing in.

### The bar at the bottom

YouTube's bar has Home, Shorts and You. SwayDown puts the subscriptions between Shorts and
You, where the official app has them, unless YouTube does so itself. The entry goes into the
data the page builds the bar from, so YouTube's own code draws it, marks it and opens it, and
the word is YouTube's in the person's language. Without an account it leads to signing in,
because YouTube shows an empty page there. Shorts and the subscriptions each have a switch.
Switched off, Shorts is gone from the bar only, not from the rest of YouTube.

### Full screen

Turning the phone sideways, swiping up or YouTube's button fill the whole display. Pulling
down on what is below the video, when there is nothing left to scroll back, fills it upright:
the video follows the finger to the middle of the display, and the phone need not be turned. The
system's bars hide, the area around the camera is used, and nothing of SwayDown's
shows. Black strips remain only where a video has another shape than the screen;
pinching fills them.

### Leaving the app

- Going to the home screen lets the video float in a small window. Locking the phone,
  or a setting, leaves only the sound. Each can be switched off.
- Lock screen, notification, headphones and car show title and picture and can pause,
  seek, and go to the next or previous video.
- Pulling out the headphones pauses. A phone call pauses, and the video goes on after.

### Downloads

- The Download button under a video, beside a Short and on a playlist's page, a long press on
  a thumbnail, and sharing a link to SwayDown open the download window. An arrow beside
  YouTube's search leads to everything that was downloaded. (YouTube's phone site has no
  Download of its own that could lead there, as its scripts show.)
- Finished files go to `Movies/SwayDown`, or to one folder the person picks, an SD card
  included. Playlists get a folder of their own.
- Downloads go on with the phone locked, with a notification that shows how far they
  are. Android allows six hours a day in the background; what is left goes on when
  SwayDown is opened again.
- The rules about the account are the same as on the computer.

### Without internet

SwayDown shows the saved videos in the lower layer's place. They play in the app's own
player, with every language and subtitle, the same gestures, and background play.

### Blocking

uBlock Origin comes with SwayDown and updates its lists by itself. Settings has a switch
for it and opens its own settings page. "Hide this" works as on the computer.

### Custom feeds

A button among the chips on YouTube's home page opens the desktop page's home with its
custom feeds, one column wide, without the desktop page's own bars. People who do not
have custom feeds yet do not see the button once SwayDown knows that.

### Share, links and themes

Sharing hands the plain link to Android's share window. The site's "Open App" buttons are gone.

YouTube links from other apps can open in SwayDown: web addresses of YouTube and youtu.be, and
the addresses only YouTube's app has (`vnd.youtube:`). Android lets the person decide that, and
gives YouTube's own app the first say while it is there. SwayDown leads to both settings: its
own, and the one that stops YouTube's app from taking the links. A link that names YouTube's app
as the only one to open it is out of anybody's reach as long as that app is on the phone. Themes cover both layers, the small player, SwayDown's window and
Android's own bars.

### What stays the same underneath

Link cleaning, download choices and the explanations of problems are the same code as on
the desktop, and so are the scripts beside YouTube's page and the download window. What
only Android has, such as gestures, notifications and folders, is written for it.

### Where things are kept

Everything is in the app's own storage, which other apps cannot read, and it is left out
of Google's backup because it holds the sign-in. Finished videos are the exception: they
belong to the person and stay when SwayDown is removed.

### Signatures

Android installs an update only if it is signed with the same key as the version before.
The test app is an app of its own, "SwayDown test", signed with a key anybody can see in
the repository. The real app's key is kept out of the repository; the person keeps it as
a secret on GitHub, set up before its first version.

## The test app comes first

One page, no layers and no gestures yet: YouTube's mobile site with uBlock Origin, plain
links, sign-in, full screen, background play with controls on the lock screen, the bar at the
bottom with subscriptions, and a page with what helps to find a problem, to copy and send.

It has done its job when, on the person's phone:

1. they are signed in, and still are after closing and opening the app;
2. videos play in good quality, and a day of normal watching shows no ads;
3. a video keeps playing for half an hour with the phone locked, and goes on to the next;
4. pause and play work from the lock screen.

If the first fails, sign-in gets solved before anything else. If the third fails, the
upper layer uses the desktop page's player.

## Left to the builder

- How the small player moves and how far a swipe has to go, within "like the official
  app".
- Look of the download window on a phone, starting from the desktop's.
- Which libraries to use beyond those named here.
- How a test stands in for YouTube, provided the whole app runs on an emulator against it.
