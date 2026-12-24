# SwayDown for Android, second stage: downloads and offline videos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The same download window as on the computer, one `.mkv` per video into one folder, whole playlists at once, going on with the phone locked, and the saved videos play in the app without internet.

**Architecture:** The desktop's downloads (queue, downloader, media tool, updates) move into a package of their own that asks a small `Host` for files, programs and web answers. On the computer the host is Node, on the phone it is Kotlin, reached over the line SwayDown's extension already has. The package runs in the extension's background page, and the download window is the desktop's panel as a page of the extension in a sheet above YouTube. Saved videos play in Android's own player inside `WatchLayer`.

**Tech Stack:** as before, plus Python 3.14 for Android, QuickJS-ng, the desktop's own small ffmpeg, and Media3's ExoPlayer.

**Spec:** `docs/superpowers/specs/2026-12-23-swaydown-android-design.md` ("Downloads", "Without internet"), and `2026-12-22-swaydown-design.md` for the window itself.

## Global Constraints

- A download uses the person's account only when they pressed a button that says so, for that one download.
- Finished files go to `Movies/SwayDown`, or to one folder the person picks, an SD card included. Playlists get a folder of their own. Everything else stays in the app's own folder.
- Downloads go on with the phone locked, with a notification that shows how far they are. Android allows six hours a day in the background; what is left goes on when SwayDown is opened again.
- The rules about the account are the same as on the computer. Same words, same explanations for problems.
- YouTube's robot check is never got around. The pace of the queue stays: 40 videos an hour at full speed, then 15 seconds between them.
- The desktop app keeps every behaviour it has. Its tests are the proof.
- Android 8 to 17, `targetSdk` 36, `arm64-v8a` and `x86_64`. Programs are aligned for memory pages of 16 KB, which phones since Android 15 may have.
- Everything SwayDown adds can be switched off.

## Found on 2026-12-24

- **Python.** `com.chaquo.python:target:3.14.8-0` on Maven Central is Python for Android as such: `libpython3.14.so`, its own OpenSSL and SQLite (both with names that do not clash), 60 parts written in C, for `arm64-v8a` (8 MB packed) and `x86_64`; the rest of it is 2.6 MB. It needs a tiny program that calls `Py_BytesMain`, built with Android's NDK, because Android runs programs only from the folder of the app's libraries.
- **The downloader.** The file `yt-dlp` of a release (3 MB) runs on any Python and brings the solver for YouTube's riddles along. It takes QuickJS as its JavaScript engine and asks for version 0.12 or newer.
- **QuickJS-ng 0.12.1**, built with Zig as one file without anything else, has 1.1 MB for each processor. With YouTube's player of today it solves both kinds of riddles correctly in 8 seconds on the build machine. The downloader keeps the prepared player, so this happens once per version of the player.
- **Certificates.** Android's are not in a form Python finds. `certifi` (0.3 MB) goes along, as in the desktop's downloader.
- **ffmpeg** from `tools/media/build.sh linux-arm64` and `linux-x64` needs nothing from the system and runs on Android as it is, once it is aligned for 16 KB.

## Review Focus

1. Android ends the app in the middle of a download: afterwards it says so and goes on where it was, and no half file is left in the person's folder. (Task 3)
2. The folder the person picked is gone, full, or on a card that was taken out: the download says which, and nothing is lost. (Task 3)
3. A video that only the account may see: refused with the button for the account, and with it saved; no other download gets the sign-in. (Task 5)
4. Two languages with subtitles and a tall video play offline as they do on the computer. (Task 6)
5. Six hours are over in the middle of a playlist: it stops cleanly and goes on when the app is opened. (Task 4)

## Files

| File | Responsibility |
|---|---|
| `packages/downloads/src/{queue,downloader,media-tool,downloader-updates,service}.ts` | What the desktop has in `src/main/downloads`, without Node |
| `packages/downloads/src/host.ts` | What they need from whoever runs them |
| `apps/desktop/src/main/downloads/node-host.ts` | The same from Node |
| `apps/android/extension/downloads.ts` | Runs the package beside the pages |
| `apps/android/extension/host.ts`, `.../Host.kt` | The same from Kotlin, over the line |
| `.../Tools.kt` | Starts and stops the programs |
| `.../Shelf.kt` | The person's folder: `Movies/SwayDown` or a picked one |
| `.../DownloadService.kt` | The notification, and staying awake |
| `apps/android/extension/window.html` | The panel in a sheet (`Sheet.kt`) |
| `.../SavedPlayer.kt` | Plays a saved video in `WatchLayer` |
| `tools/android/{python,javascript}.sh`, `apps/android/app/src/main/cpp/python.c` | Puts the programs together |

## The host

```ts
export interface Host {
  /** Paths are the host's own words; these put them together and take them apart. */
  join(...parts: string[]): string;
  dirname(path: string): string;
  files: {
    read(path: string): Promise<string | null>;
    write(path: string, content: string | Uint8Array, secret?: boolean): Promise<void>;
    names(folder: string): Promise<string[]>;
    size(path: string): Promise<number | null>;
    makeFolder(path: string): Promise<void>;
    remove(path: string): Promise<void>;
    move(from: string, to: string): Promise<void>;
    /** Bytes left where a path is. */
    free(path: string): Promise<number>;
    sha256(path: string): Promise<string>;
  };
  /** The person's folder. A name is free when neither the video nor its beginning is there. */
  shelf: {
    reserve(folder: string, name: string): Promise<{ file: string; unfinished: string }>;
    finish(unfinished: string, file: string): Promise<void>;
    exists(file: string): Promise<boolean>;
  };
  run(program: 'downloader' | 'media', args: string[], options: { cwd?: string; onLine?(line: string): void; signal?: AbortSignal }): Promise<Finished>;
  fetch(url: string, to?: string, signal?: AbortSignal): Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
  cookies(): Promise<Cookie[]>;
}
```

---

### Task 1: The programs run on the phone

**Files:** `tools/android/{python,javascript}.sh`, `python.c`, `build.gradle.kts`, `Tools.kt`, `.github/workflows/android.yml`; tests `tests/android/tools.test.ts`

**Interfaces:** Produces `class Tools(app) { fun start(program: String, args: List<String>, folder: File?, onLine: (String) -> Unit, onEnd: (code: Int?, errors: String) -> Unit): Running }`, `interface Running { fun stop() }` (SIGINT, and after two seconds SIGKILL)

- [ ] **Step 1: Failing test** on Android 8, 14, 16 and 17: `yt-dlp --version` prints the version that came with the app; it finds QuickJS (`JS runtimes: quickjs-ng-0.12.1` in its verbose words) and `ffmpeg`; `ffmpeg` puts the test's picture and sound into one `.mkv`; stopped in the middle, no program is left; a secure address of the stand-in internet answers
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** Python's libraries and the programs as `lib*.so`, the rest of Python and the downloader unpacked into the app's folder once per version. **Step 4:** run (PASS). **Step 5:** commit

### Task 2: The downloads become a package

**Files:** `packages/downloads/**`, `node-host.ts`, `service.ts` of the desktop; tests `tests/unit/{queue,...}.test.ts` with a host in memory

- [ ] **Step 1:** Unit tests against a host in memory: the ones the queue has, plus: ended in the middle, the list says `interrupted` and nothing is left on the shelf. **Step 2:** run (FAIL)
- [ ] **Step 3:** Move the files, replace every use of Node by the host. **Step 4:** `npm run check`, `npm run test:app`, `npm run test:integration` (PASS, no test changed in what it expects). **Step 5:** commit

### Task 3: Saving a video on the phone

**Files:** `Host.kt`, `Shelf.kt`, `extension/{host,downloads}.ts`; tests `tests/android/downloads.test.ts` with the integration tests' `video-server.ts`

- [ ] **Step 1: Failing tests:** a video with two languages and subtitles lands in `Movies/SwayDown` as one `.mkv` with all of it, and the phone's gallery knows it; into a picked folder; a taken name gets a number; the app ended in the middle; a full disk; the picked folder gone
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** From Android 10 through `MediaStore` without asking for a permission, before that with the permission to write. A picked folder through its document tree, kept for good. The `.mkv` is written in the app's own folder and then moved. **Step 4:** run (PASS). **Step 5:** commit

### Task 4: Going on when nobody looks

**Files:** `DownloadService.kt`, `AndroidManifest.xml`; tests `tests/android/downloads.test.ts`

- [ ] **Step 1: Failing tests:** the phone locked in deep sleep, a playlist of five goes on to the end; the notification shows title, progress and a button that stops; without the permission for notifications it works all the same; at the end of Android's six hours (`onTimeout`) it stops cleanly and goes on when the app is opened
- [ ] **Step 2:** run (FAIL). **Step 3: Implement** as a foreground service of the kind `dataSync`. **Step 4:** run (PASS). **Step 5:** commit

### Task 5: The download window

**Files:** `Sheet.kt`, `extension/window.*`, the desktop's `ui` with a narrow layout, `packages/page/src/isolated/{watch-button,own-button,thumbnail-button}.ts`; tests `tests/android/window.test.ts`

**Interfaces:** Consumes `window.sway` (`do`, `state`, `onState`, `onOrder`) as the desktop's preload has it

- [ ] **Step 1: Failing tests:** the Download button under a video opens the window with qualities, languages and subtitles; so do YouTube's own button, a long press on a thumbnail and a link shared to SwayDown; the choice is saved and remembered; a playlist with everything ticked; a private video asks for the account with a button that says so, and only that download gets it; Back closes the window; the video plays on behind it
- [ ] **Step 2:** run (FAIL). **Step 3: Implement.** The panel as it is, in one column, as a sheet that swipes down. **Step 4:** run (PASS), photos in light and dark. **Step 5:** commit

### Task 6: Watching what was saved

**Files:** `SavedPlayer.kt`, `Library` in the panel, `Pages.kt`, `WatchLayer.kt`; tests `tests/android/library.test.ts`

- [ ] **Step 1: Failing tests:** without internet the saved videos are there instead of the message, with pictures; one plays large, small, floating, in full screen and with the phone locked, with the same movements; another language and subtitles can be chosen; it goes on where it was; a file somebody deleted is marked; back on the internet YouTube is one tap away
- [ ] **Step 2:** run (FAIL). **Step 3: Implement** with ExoPlayer, which reads Matroska with H.264, VP9, AV1, Opus, AAC and SRT. **Step 4:** run (PASS). **Step 5:** commit

### Task 7: Look at it, and hand it over

- [ ] **Step 1:** The real downloader against the real YouTube on GitHub's phone, once, as an ordinary visitor. If YouTube asks for a proof, that is the result
- [ ] **Step 2:** The whole change read once as somebody who did not write it, against the spec
- [ ] **Step 3:** README, CLAUDE.md, NOTICE (Python, QuickJS-ng, certifi, ExoPlayer); `versionCode` 3; all tests on Android 8, 14, 16, 17 and on the desktop; give the person the file
