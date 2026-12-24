# SwayDown

YouTube as an app of its own, for Windows, Android, macOS and Linux. It is YouTube itself, with your own
account and YouTube's own features, custom feeds included. SwayDown adds what is usually missing:

- **No ads, no trackers.** It uses the same lists as uBlock Origin and keeps them up to date. Write
  your own rules, or point at anything on the page to hide it for good.
- **Downloads without an account.** Pick the picture quality, the languages and the subtitles, and get
  them all in one `.mkv`. Whole playlists work too, numbered and in a folder of their own.
- **Watch what you saved in the app**, also without internet, with every language and subtitle you
  saved. It remembers where you were.
- **It keeps playing** when you close the window. An icon by the clock pauses, skips or brings it
  back. Or pop the video out, so it floats on top of everything.
- **Full screen is full.** Only the video, up to the last pixel. No bar, no scroll bar, and none of the
  suggestions YouTube lets stick out at the bottom.
- **Plain links.** Share and Copy give the address of the video or playlist, without YouTube's trackers.
- **Your colours.** Dark gray, black for OLED screens, or four colours you pick yourself.

Everything can be switched off in Settings.

## Get it

**Windows and Android:** from the [releases page](https://github.com/GMWester/SwayDown/releases/latest).

| You have | Take the file that ends in |
|---|---|
| A Windows PC | `win-x64-installer.exe` |
| A Windows PC with a Snapdragon processor | `win-arm64-installer.exe` |
| Windows, but you don't want to install anything | `portable.zip` |
| An Android phone or tablet | `android.apk`, and see [below](#on-an-android-phone) |
| Android on an Intel or AMD processor, as in some Chromebooks | `android-x86_64.apk` |

**Mac and Linux:** the newest version is on the [Build page](https://github.com/GMWester/SwayDown/actions/workflows/build.yml).
Open the topmost run with a green tick, scroll down to Artifacts, and pick yours. GitHub asks you to
sign in for that.

| Your computer | Artifact | Inside |
|---|---|---|
| Mac with an M chip | `SwayDown-mac-arm64` | a `.dmg`, and a portable version |
| Mac with an Intel chip | `SwayDown-mac-x64` | the same |
| Linux | `SwayDown-linux-x64` | `.deb`, `.AppImage`, and a portable version |
| Linux on ARM | `SwayDown-linux-arm64` | the same |

The **portable** version keeps everything in its own folder: your sign-in, your settings and your
downloads. Take it along on a USB stick. Treat that folder like a key, because it holds your sign-in.

### The first start

SwayDown is not signed with a paid certificate, so each system warns you once.

- **Windows** says it protected your PC. Click *More info*, then *Run anyway*.
- **macOS** says it could not check SwayDown for malware. Click *Done*, open *System Settings*, then
  *Privacy & Security*, scroll down, and click *Open Anyway*. For the portable version, open Terminal
  instead, type `xattr -cr` and a space, drag the SwayDown folder into the window, and press Return.
- **Ubuntu 24.04 and newer** only lets installed programs protect themselves fully. The `.deb` does that
  by itself. In the portable folder, run `sudo ./allow-protection.sh` once. SwayDown tells you if this
  protection is missing.

## On an Android phone

It does what it does on a computer, and the sound goes on when the phone is locked. Your subscriptions are
in the bar at the bottom, and YouTube's "Open App" buttons are gone.

| On the video | What happens |
|---|---|
| Swipe down | It becomes a small player, and you can look for the next one. A tap or a swipe up brings it back, a swipe to the side ends it |
| Swipe up, or turn the phone | Full screen |
| Swipe down on the description | Upright full screen |
| Swipe sideways | To another time |
| Double tap left or right | Ten seconds back or on |
| Hold | Double speed |
| Two fingers, double tap | The next chapter, on the left side the one before |
| Two fingers apart, in full screen | The video fills the display to every edge |

Leave SwayDown while a video plays, and it goes on in a small window above other apps. You can switch
that off, and then only the sound goes on.

**To save a video**, press the arrow under it, beside a Short, or on a playlist's page. Or hold your finger
on a thumbnail, or share a link from another app to SwayDown. The finished `.mkv` lies in `Movies/SwayDown`,
or in the folder you picked, and it stays when you remove SwayDown. Downloads go on while the phone is
locked. Android allows that for six hours a day; what is left goes on when you open SwayDown again.

**To watch what you saved**, press the arrow beside YouTube's search. Without internet your videos are there
in YouTube's place. They know the same movements, and remember where you were.

You need Android 8 or newer and a 64-bit processor, which nearly every phone has.

1. On the phone, open the [releases page](https://github.com/GMWester/SwayDown/releases/latest) and download
   the file that ends in `android.apk`.
2. Open it. Android asks once whether the app you opened it with may install others.
3. Android warns that it does not know who made this. Choose *Install anyway*, which may be behind
   *More details*.

If you had "SwayDown test", this is the real one. Sign in once more, and remove the test app when you like.
The videos you saved stay in your phone's folder.

In Brazil, Indonesia, Singapore and Thailand, Android refuses apps whose maker is not registered with
Google. The rest of the world follows in 2027. You can
[allow them once](https://android-developers.googleblog.com/2026/03/android-developer-verification.html):
switch on the developer options in the phone's settings, allow apps from unverified developers there,
restart, and confirm it a day later.

**Themes and switches** are behind the same arrow, under *Settings*. Every addition can be switched off
there, and so can Shorts in the bar at the bottom. *Hide something on the page* lets you point at anything on
YouTube that you never want to see again.

**Custom feeds** exist only on YouTube's page for computers. Once your account has them, a button beside
*All* on the home page leads there, and videos still open in SwayDown's own player.

**If something does not work**, hold your finger on SwayDown's icon, choose *Details and switches*, and
then *Copy details*. They say what the app did and when, and nothing about what you watched. There you also
find the way to let SwayDown open YouTube links from other apps.

## Good to know

- **Where your things are.** Settings shows the folder. On Windows it is inside the folder you
  installed SwayDown in, and updates leave it alone.
- **Updates.** The block lists and the downloader keep themselves up to date. SwayDown itself does not:
  now and then, install the newest version over the old one, and your data stays. For a portable version,
  move your `data` and `downloads` folders into the new one.
- **Signing in** happens on Google's own page. SwayDown runs none of its code there. Google sometimes
  refuses to sign people in inside apps; waiting a while often helps, and everything else works without.
- **Your account and downloads.** SwayDown never uses your account for a download unless you say so for
  that one, as a private video needs.
- **"YouTube wants to be sure you are not a robot"** can come up after many downloads. Wait a while.
  SwayDown slows down by itself with large playlists.
- **Not possible in SwayDown:** films you bought or rented and other copy-protected videos, neither to
  watch nor to save. Casting to a TV. YouTube's pop-up notifications on your desktop. The bell on the
  page works.
- **Black strips in full screen** remain where a video has another shape than your screen. On Macs with a
  notch, macOS keeps the strip beside the camera black.
- **Dolby sound** can be saved but not played by SwayDown's own player. It offers yours instead.

### Keys

| | |
|---|---|
| `Ctrl` `D` | Download this video |
| `Ctrl` `J` | Show downloads |
| `Ctrl` `Shift` `P` | Pop the video out |
| `F11` | Full screen. Touch the top edge with the mouse to get the bar back |
| `Alt` `←` and `Alt` `→` | Back and forward |
| `Ctrl` `+`, `Ctrl` `-`, `Ctrl` `0` | Bigger, smaller, normal size |

On a Mac it is `Cmd` instead of `Ctrl`, `Cmd` `[` and `Cmd` `]` for back and forward, and `Ctrl` `Cmd` `F`
for full screen. YouTube's own keys work as always, and in SwayDown's player too.

## Build it yourself

You need [Node.js](https://nodejs.org) 22.18 or newer, and Python for the media tool's compiler.

```
npm ci
pip install ziglang==0.17.1
ZIG=$(python3 -c "import ziglang, os; print(os.path.dirname(ziglang.__file__))") tools/media/build.sh linux-x64
node tools/fetch-downloader.mjs linux-x64
node tools/fetch-lists.mjs
npm start
```

Use the name of your own system: `win`, `mac` or `linux`, with `x64` or `arm64`. `npm run check` and
`npm run test:app` run the tests, and `npx electron-builder` makes the installers.

The Android app is built on Linux, with Java 21, Google's Android SDK and its NDK:

```
npm ci
npm run build:android
cd apps/android && ./gradlew assembleRelease
```

That makes the test app. With `-Preal` it is the real one, which `tools/android/sign.sh` signs with your own
key. `tools/android/make-key.html` makes one, in your browser.

## Licence

GNU General Public License, version 3 or later. What SwayDown is made of is listed in
[NOTICE.md](NOTICE.md). It has nothing to do with YouTube or Google, and neither has approved it.
YouTube's terms do not allow downloading or blocking ads, so using SwayDown is your own decision.
Only download what you are allowed to.
