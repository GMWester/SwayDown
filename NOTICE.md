# What SwayDown is made of

SwayDown is free software under the GNU General Public License, version 3 or later (`LICENSE`). It
has nothing to do with YouTube or Google, and neither has approved it.

It brings these along, each under its own licence:

| Part | What it does | Licence | Where from |
|---|---|---|---|
| Electron, with Chromium and Node.js | Shows YouTube and SwayDown's own window | MIT; Chromium's many parts are listed in `LICENSES.chromium.html` | https://www.electronjs.org |
| yt-dlp | Finds and fetches what is downloaded | Unlicense; its parts are listed in `downloader/LICENSE.yt-dlp-parts.txt` | https://github.com/yt-dlp/yt-dlp |
| FFmpeg 8.0.1 | Puts picture, sounds and subtitles into one `.mkv` | LGPL 2.1 or later, in `media/LICENSE.ffmpeg.txt` | https://ffmpeg.org |
| uBlock Origin's filter lists and the code its rules call | Blocks ads, trackers and annoyances | GPL 3 | https://github.com/uBlockOrigin/uAssets, https://github.com/gorhill/uBlock |
| EasyList and EasyPrivacy | Block ads and trackers | GPL 3 or CC BY-SA 3.0 | https://easylist.to |
| Peter Lowe's list | Blocks ad and tracking servers | See its page | https://pgl.yoyo.org/adservers/ |

The Android app brings these along instead:

| Part | What it does | Licence | Where from |
|---|---|---|---|
| GeckoView, Firefox's engine for apps | Shows YouTube | MPL 2.0; Firefox lists its many parts under `about:license` | https://github.com/mozilla-firefox/firefox |
| uBlock Origin 1.78.0, unchanged, with its filter lists | Blocks ads, trackers and annoyances | GPL 3, in `assets/extensions/ublock/LICENSE.txt` | https://github.com/gorhill/uBlock |
| yt-dlp, with its solver | Finds and fetches what is downloaded | Unlicense | https://github.com/yt-dlp/yt-dlp |
| Python 3.14, with OpenSSL | Runs yt-dlp | PSF 2; OpenSSL Apache 2.0 | https://www.python.org, built for Android by https://github.com/chaquo/chaquopy |
| QuickJS-ng 0.12.1 | The JavaScript engine yt-dlp asks for | MIT | https://github.com/quickjs-ng/quickjs |
| FFmpeg 8.0.1 | Puts picture, sounds and subtitles into one `.mkv` | LGPL 2.1 or later | https://ffmpeg.org |
| certifi's list | Which certificates yt-dlp trusts | MPL 2.0 | https://github.com/certifi/python-certifi |
| AndroidX and Media3, with ExoPlayer | Plays what was saved, controls on the lock screen, and parts of the window | Apache 2.0 | https://developer.android.com/jetpack/androidx |
| Kotlin's standard library | | Apache 2.0 | https://kotlinlang.org |

The licences of the libraries and the typeface packed into SwayDown itself, such as Ghostery's
filter engine (MPL 2.0), Preact (MIT) and Bricolage Grotesque (OFL 1.1), are in `licenses.txt`.

FFmpeg is unchanged. `tools/media/build.sh` in SwayDown's source fetches exactly the source it is
built from, checks it, and shows how it is built; put your own build in its place in the `media`
folder if you like. In the Android app it is `libffmpeg.so`, put there by `tools/android/programs.mjs`. The Linux build contains the musl C library (MIT), the Windows build the
MinGW-w64 runtime (public domain and permissive licences).

The lists and yt-dlp keep themselves up to date from the addresses above.
