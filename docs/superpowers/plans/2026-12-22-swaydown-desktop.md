# SwayDown Desktop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A desktop YouTube app for Windows, macOS and Linux with built-in blocking, account-free `.mkv` downloads, background play and clean share links.

**Architecture:** One Electron window holds three layers: SwayDown's bar (the window's own page), YouTube's real site in a view below it, and a see-through panel view on the right. Pure logic lives in `packages/core`, scripts that run inside YouTube's page in `packages/page`; both are reused by the phone apps later. Downloads run yt-dlp for the streams and a small purpose-built ffmpeg to write the `.mkv`.

**Tech Stack:** TypeScript, Electron 45.8.2, esbuild, Preact (bar and panel), @ghostery/adblocker 2.20.3, yauzl, node:test, playwright-core (drives the app in tests), electron-builder 26.18.0, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-22-swaydown-design.md`

## Global Constraints

- Targets, by these names everywhere: `win-x64 win-arm64 mac-x64 mac-arm64 linux-x64 linux-arm64`. No 32-bit.
- App name `SwayDown`, app id `io.github.gmwester.swaydown`. Never named or drawn to look like an official YouTube app.
- SwayDown code runs only on `youtube.com` and its subdomains, never on `accounts.youtube.com` or any Google page.
- Downloads never use the account unless that job was started with `useAccount: true` from an explicit click.
- A finished download is one `.mkv`, including audio-only ones.
- Shared links are exactly `https://www.youtube.com/watch?v=ID` or `https://www.youtube.com/playlist?list=ID`; a start time stays only if it was there.
- Every page showing web content uses `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`.
- Everything SwayDown adds has an off switch in Settings.
- Everything the app saves goes under the one folder chosen by `chooseDataFolder`; nothing else may call `app.getPath` for a place to write, except for the default Downloads folder of installed versions.
- Words on screen: plain, sentence case, no tool names (yt-dlp, ffmpeg) outside the About section.
- Licence GPL-3.0-or-later. No analytics. No model names in the repo beyond the commit attribution lines.
- Tests import `.ts` files directly (Node 22.18+ strips types), so no enums, namespaces or parameter properties.

## Findings this plan relies on (checked 2026-12-22)

- A preload that asks for its scripts with `ipcRenderer.sendSync` and runs them with `webFrame.executeJavaScript` runs before the page's first inline script, despite YouTube's script policy. The blocking library's own Electron hookup is asynchronous and loses that race, so it is not used.
- The engine parses all default lists in about 0.8 s, restores a saved copy in about 10 ms, and has code for all 36 of uBlock's YouTube fixes.
- uBlock turns general hiding rules off for YouTube (`@@||www.youtube.com^$generichide`), so only rules that name the site matter.
- `session.webRequest` still fires for hosts replaced with `protocol.handle`, so tests can use stand-in pages.
- HTML full screen makes the window full screen by itself; the YouTube view must then be resized by hand.
- yt-dlp accepts Electron as its Node (`ELECTRON_RUN_AS_NODE=1`, `--js-runtimes node:<app executable>`). It treats any stderr output from it as failure.
- ffmpeg with only the needed parts builds in about 30 s and is 1.8 MB.
- Moving `userData`, `sessionData`, `crashDumps`, `temp` and the logs folder before the app is ready keeps every file in one place. The sign-in cookies in it are readable without a system key.
- The Windows installer's update step deletes the whole install folder unless `customRemoveFiles` is defined.
- YouTube's robot check may appear on build machines. Nothing may depend on live YouTube except a smoke test that tolerates the check.

## Review Focus

1. A video without the usual choices (one combined format, no captions, live, upcoming, copy-protected): the panel offers what exists or says why not, and never shows an empty or broken form. (Task 6)
2. Titles with emoji, slashes, quotes, `CON`, trailing dots or 300 characters, and two videos with the same title: a valid, distinct file is saved. (Task 6)
3. Quitting, losing the network or cancelling in the middle: no process is left running, partial files are cleaned up or resumed, and retry works. (Task 7)
4. A filter list or downloader update that arrives as a login page, truncated or corrupt: the previous good copy stays in use. (Tasks 4 and 7)
5. YouTube changes its layout so the button has nowhere to go: the bar, thumbnails and right-click still start a download, and nothing errors. (Task 9)

## File map

```
package.json, tsconfig.json, build.mjs      one package; esbuild builds everything into dist/
packages/core/src/                          pure logic, no Node or DOM
  youtube-url.ts  clean-links.ts  settings.ts
  video-options.ts  choices.ts  progress.ts  mkv.ts  problems.ts  file-names.ts  cookies.ts  rules.ts  themes.ts
packages/page/src/                          run inside YouTube's page
  main-world/clean-share.ts  main-world/keep-playing.ts
  isolated/watch-button.ts  isolated/thumbnail-button.ts  isolated/picker.ts  isolated/theme.ts  isolated/colors.ts
apps/desktop/src/main/
  index.ts            starts everything
  data-folder.ts      the one place everything is saved
  identity.ts         how the app names itself to sites
  navigation.ts       what stays in the window
  youtube-session.ts  permissions, headers, sign-in fallback
  main-window.ts      window, layers, full screen, saved position
  settings-store.ts   settings on disk
  ipc.ts              typed channels with sender checks
  blocking/lists.ts  blocking/blocker.ts
  downloads/processes.ts  downloads/downloader.ts  downloads/downloader-updates.ts
  downloads/media-tool.ts  downloads/queue.ts  downloads/media-files.ts
  background.ts  menus.ts
apps/desktop/src/preload/youtube.ts  preload/ui.ts
apps/desktop/src/ui/                        bar and panel (Preact)
apps/desktop/assets/                        icon and tray images
apps/desktop/installer.nsh                  keeps data through Windows updates
tools/media/build.sh  tools/fetch-downloader.mjs  tools/fetch-lists.mjs  tools/make-icons.mjs  tools/make-portable.mjs
tests/unit  tests/integration  tests/app  tests/fixtures
.github/workflows/build.yml  electron-builder.yml
```

---

### Task 1: Plain links, and the project they live in

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `packages/core/src/youtube-url.ts`, `packages/core/src/clean-links.ts`
- Test: `tests/unit/youtube-url.test.ts`, `tests/unit/clean-links.test.ts`

**Interfaces — Produces:**
```ts
type YouTubeTarget =
  | { kind: 'video'; videoId: string; playlistId?: string }
  | { kind: 'playlist'; playlistId: string }
  | { kind: 'other' };
parseYouTubeUrl(input: string): YouTubeTarget | null   // null: not a YouTube address
watchUrl(videoId: string): string
playlistUrl(playlistId: string): string
cleanLink(url: string): string      // YouTube addresses become plain; others get only their nested YouTube links cleaned
cleanText(text: string): string     // every YouTube address inside a text
```
npm scripts: `test` (`node --test "tests/unit/**/*.test.ts"`), `typecheck`, `check` (both).

- [ ] **Step 1: Write failing tests.** Assertions, input to output:

```
https://youtu.be/aqz-KE-bpKQ?si=AbC123                              -> https://www.youtube.com/watch?v=aqz-KE-bpKQ
https://youtu.be/aqz-KE-bpKQ?si=x&t=42                              -> https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=42
https://youtu.be/aqz-KE-bpKQ?list=PL123&si=x                        -> https://www.youtube.com/watch?v=aqz-KE-bpKQ&list=PL123
https://m.youtube.com/watch?v=ID&pp=x&feature=share&utm_source=y    -> https://www.youtube.com/watch?v=ID
https://www.youtube.com/watch?v=ID&lc=Ugx1&si=x                     -> keeps lc (a link to one comment)
https://youtube.com/playlist?list=PL123&si=x                        -> https://www.youtube.com/playlist?list=PL123
https://youtube.com/playlist?list=PL123&jct=tok&si=x                -> keeps jct (a collaborator invitation)
https://youtube.com/shorts/ID?si=x&feature=share                    -> https://www.youtube.com/shorts/ID
https://youtube.com/@name?si=x                                      -> https://www.youtube.com/@name
https://music.youtube.com/watch?v=ID&si=x                           -> https://music.youtube.com/watch?v=ID
https://www.facebook.com/share?u=https%3A%2F%2Fyoutu.be%2FID%3Fsi%3Dx -> u becomes the plain watch address, encoded
https://example.com/?si=keep                                        -> unchanged
```
`cleanText('see https://youtu.be/ID?si=x, ok')` keeps the comma and the words. An embed snippet with `&amp;si=x` comes back valid. `cleanLink('not a link')` returns it unchanged.
`parseYouTubeUrl` covers watch, youtu.be, shorts, live, embed, playlist, `/@name` (`other`), `https://example.com` (`null`), and rejects an ID with characters outside `[A-Za-z0-9_-]`.

- [ ] **Step 2: Run** `npm test`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** Watch and playlist pages keep an allow-list (`v list index t start end lc` and `list jct`); other YouTube pages drop a block-list (`si feature pp ab_channel kw app is source_ve_path embeds_referring_euri embeds_referring_origin fbclid gclid` and `utm_*`), because unknown pages may need parameters we do not know.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** `Add plain link logic and project setup`.

### Task 2: A window that opens YouTube and lets you sign in

**Files:**
- Create: `build.mjs`, `packages/core/src/settings.ts`, `apps/desktop/src/main/{index,data-folder,identity,navigation,youtube-session,main-window,settings-store,ipc}.ts`, `apps/desktop/src/preload/{youtube,ui}.ts`, `apps/desktop/src/ui/bar.*`, `tests/app/harness.ts`
- Test: `tests/unit/{data-folder,identity,navigation,settings}.test.ts`, `tests/app/window.test.ts`

**Interfaces — Produces:**
```ts
chooseDataFolder(where: { platform; executable: string; appImage?: string; packaged: boolean; override?: string;
  userFolder: string; hasMarker(folder: string): boolean; canWrite(folder: string): boolean }):
  { folder: string; downloads: string|null; kind: 'portable'|'beside-app'|'user-folder' } | { problem: 'portable-not-writable'; folder: string }
useDataFolder(folder: string): void                   // points every engine path into it, before the app is ready
engineUserAgent(electronDefault: string): string      // drops the SwayDown and Electron parts
fallbackUserAgent(platform: NodeJS.Platform): string  // a current Firefox string, sign-in only
decideNavigation(current: string, target: string): 'stay' | 'browser' | 'refuse'
externalTarget(url: string): string                   // unwraps youtube.com/redirect?q=, cleans links
isSwayPage(url: string): boolean                      // may our scripts run here?
interface Settings { version: 1; window; page: { downloadButtons; thumbnailButtons; cleanLinks; keepPlaying };
  background: { keepPlayingWhenClosed }; downloads: { folder: string|null; prefer: 'smallest'|'compatible'; atOnce: 1|2|3|4; last: Preferences };
  blocking: { enabled; lists: Record<string, boolean>; ownRules: string } }   // Preferences: Task 6
repairSettings(raw: unknown): Settings                // fills gaps, replaces wrong types, never throws
class SettingsStore { get(): Settings; update(patch): Settings; onChange(cb) }
launchApp(options?): Promise<{ app, bar, youtube, panel, close }>   // tests/app/harness.ts, serves tests/fixtures/youtube
```

- [ ] **Step 1: Failing unit tests.** `chooseDataFolder`: a `portable.txt` beside the app gives `<app>/data` and `<app>/downloads` on every system (on macOS, beside `SwayDown.app`, not inside it); the same but unwritable gives the problem, never another folder; installed Windows gives `<install>/data`, or the user folder if unwritable; an AppImage gives `SwayDown-data` beside the file; macOS and Linux packages give the user folder; `override` (from `SWAYDOWN_DATA`) wins; unpackaged runs use `.swaydown-dev` in the repo. `engineUserAgent` turns `... SwayDown/0.1.0 Chrome/156.0.8078.159 Electron/45.8.2 Safari/537.36` into `... Chrome/156.0.0.0 Safari/537.36`. `decideNavigation`: YouTube to any `*.youtube.com` stays; to `accounts.google.com`, `accounts.google.co.uk`, `consent.youtube.com` and `www.google.com/sorry/` stays; to `example.com` goes to the browser; from `accounts.google.com` to a company sign-in page on another https host stays; `javascript:` and `file:` are refused. `isSwayPage` is true for `www.` and `m.youtube.com`, false for `accounts.youtube.com`, `accounts.google.com`, and `youtube.com.evil.test`. `repairSettings` accepts `null`, `{}`, a wrong-typed field and unknown extra keys.
- [ ] **Step 2: Run, see them fail. Step 3: Implement. Step 4: Run, see them pass.**
- [ ] **Step 5: Failing app tests** using stand-in pages: the YouTube view loads `https://www.youtube.com/`; its `navigator.userAgent` has no `Electron` or `SwayDown`; a link to `example.com` calls the browser opener and leaves the view where it was; page full screen makes the view fill the window and leaving restores it; an unreachable site shows "You're offline" with a working Try again; microphone permission is asked for, location is refused; a second launch focuses the first window; after a run with a fresh home folder, nothing was written there or in the system's temp folder except the shared certificate list on Linux.
- [ ] **Step 6: Sign-in fallback test.** With a stand-in `accounts.google.com` that redirects the first attempt to `/v3/signin/rejected`, the app retries once with `fallbackUserAgent` and without `sec-ch-ua*` headers, for Google's sign-in host only. A second refusal shows "Google refused the sign-in" in the bar and does not loop. The stand-in page sees no SwayDown globals.
- [ ] **Step 7: Implement until they pass** (`npm run test:app`, under `xvfb-run` on Linux).
- [ ] **Step 8: Open real YouTube** with `npm start` under xvfb, screenshot it, look at it.
- [ ] **Step 9: Commit** `Open YouTube in the SwayDown window with real sign-in`.

### Task 3: Installers for all six targets, and the first build to try

**Files:**
- Create: `tools/media/build.sh`, `tools/fetch-downloader.mjs`, `tools/make-icons.mjs`, `tools/make-portable.mjs`, `apps/desktop/installer.nsh`, `electron-builder.yml`, `.github/workflows/build.yml`, `apps/desktop/assets/*`, `tests/app/packaged.test.ts`

**Interfaces — Produces:** `resources/media/ffmpeg[.exe]`, `resources/downloader/<yt-dlp folder>` inside the packaged app; `toolPaths(): { media: string; downloader: string; engine: string }` in `downloads/processes.ts`; `SWAYDOWN_SELF_TEST=1` makes the app start, check itself, print one JSON line `{ window, media, downloader, engineAsNode }` and quit.

- [ ] **Step 1:** `tools/media/build.sh <target>` builds ffmpeg 8.0.1 with the configuration proven in the spike; checks the source's SHA-256; Windows targets use llvm-mingw, macOS uses clang with `-arch`. Verify here: `linux-x64` runs `-version`; `win-x64` cross-builds.
- [ ] **Step 2:** `tools/fetch-downloader.mjs <target>` downloads the matching ready-to-run folder of yt-dlp 2026.12.12, checks it against the release's checksum file, unpacks it keeping permissions.
- [ ] **Step 3:** Icon: SwayDown's own mark, drawn as SVG, rendered to PNG by `make-icons.mjs`.
- [ ] **Step 4: Failing self-test**, then implement it, then package `linux-x64` here and run the packaged app's self-test. Expected: all four `true`.
- [ ] **Step 5:** `make-portable.mjs <target>` turns the unpacked app into `SwayDown-<version>-<target>-portable.zip` (`.tar.gz` on Linux) holding the app, `portable.txt` and an empty `data` folder. On Linux the archive's `SwayDown` is a small launcher that points the graphics driver's cache into `data` before starting the app, because the engine's helper processes start before app code runs. Test: unpack it, run the self-test, and everything written is inside that folder except Linux's shared certificate list.
- [ ] **Step 6:** `installer.nsh`: updating removes everything except `data`; a real uninstall asks whether to delete `data`, and keeps it when run silently. Installed per person, no administrator needed. Test in the workflow on Windows: install silently, write a file in `data`, install again, the file is still there.
- [ ] **Step 7:** Workflow: `check` (types, unit, app tests), `media` (six targets, cached), `package` (Windows, macOS and Linux runners), `self-test` (runs the packaged app on a native machine for each target). Installers are kept as workflow artifacts.
- [ ] **Step 8: Push and read the results.** Fix until every target passes its self-test.
- [ ] **Step 9: Commit, and give the person the sign-in test build.**

### Task 4: Blocking

**Files:**
- Create: `tools/fetch-lists.mjs`, `apps/desktop/src/main/blocking/{lists,blocker}.ts`, `packages/core/src/rules.ts`
- Modify: `preload/youtube.ts`, `youtube-session.ts`, `main/index.ts`
- Test: `tests/unit/{lists,blocker,rules}.test.ts`, `tests/app/blocking.test.ts`

**Interfaces — Produces:**
```ts
FILTER_LISTS: { id; title; about; urls: string[]; onByDefault: boolean; refreshHours: number }[]
class ListStore { load(id): Promise<string>; refresh(ids, force?): Promise<{ updated: string[]; failed: string[] }>; updatedAt(): number|null }
looksLikeFilterList(text: string): boolean
class Blocker { start(); decide(request): { action: 'allow'|'block'|'redirect'; url?: string };
  forPage(url): { scripts: string[]; css: string }; apply(options: Settings['blocking']): Promise<void>; blockedCount(): number; onCount(cb) }
hideRule(host: string, selector: string): string      // 'www.youtube.com##selector'
```

- [ ] **Step 1: Failing unit tests.** `looksLikeFilterList` accepts real uBlock and EasyList openings; rejects HTML, JSON, empty and 20-character texts. A refresh that returns HTML, a 500, or less than half the previous size keeps the previous list and reports it as failed. The second address is tried when the first fails. `quick-fixes` refreshes every 6 hours, the others daily.
- [ ] **Step 2: Blocker tests** on the bundled lists: blocks `googleads.g.doubleclick.net/pagead/id`, `www.youtube.com/pagead/interaction/`, `www.youtube.com/api/stats/ads`; allows `/youtubei/v1/player`, `*.googlevideo.com/videoplayback`, `i.ytimg.com`, `/api/stats/playback` and `/api/stats/watchtime` (watch history). `forPage` returns scripts for `www.youtube.com` and nothing for `accounts.google.com`. Switched off, it allows everything and returns no scripts. An own rule works at once; a broken own rule is ignored without disabling the rest.
- [ ] **Step 3: App tests** on a stand-in watch page whose first inline script records what it sees: `adPlacements` is gone before that script reads it; an ad request never reaches the server; the bar's count rises; off plus reload brings the ads back; Google's stand-in page gets no scripts.
- [ ] **Step 4: Implement.** Build the engine once, save it serialized, rebuild only when lists or rules change. Bundled copies come from `tools/fetch-lists.mjs`.
- [ ] **Step 5: Run everything, commit** `Block ads and trackers with uBlock's lists`.

### Task 5: Clean sharing and uninterrupted play

**Files:**
- Create: `packages/page/src/main-world/{clean-share,keep-playing}.ts`
- Test: `tests/app/{share,keep-playing}.test.ts`

**Interfaces — Consumes:** `cleanLink`, `cleanText`. **Produces:** script bundles `clean-share.js`, `keep-playing.js`, injected by the preload when `settings.page.cleanLinks` / `keepPlaying` are on.

- [ ] **Step 1: Failing app tests** on a stand-in Share dialog: `navigator.clipboard.writeText('https://youtu.be/ID?si=x')` puts the plain address on the clipboard; so do `clipboard.write`, `execCommand('copy')` from the dialog's field, and a normal Ctrl+C of selected text holding such a link; the field itself shows the plain address, also after its start-time box is ticked; `navigator.share({ url })` receives the plain one; text without YouTube links is copied byte for byte; with the setting off nothing changes.
- [ ] **Step 2: Keep-playing tests:** `document.hidden` is false and `visibilityState` is `visible` while the window is minimized; `visibilitychange` does not reach the page; a "Continue watching?" dialog is answered and the video resumes; a pause made by the person stays paused.
- [ ] **Step 3: Implement, run, commit** `Share plain links and keep videos playing`.

### Task 6: What a video offers, and what will be saved

**Files:**
- Create: `packages/core/src/{video-options,choices,progress,mkv,problems,file-names,cookies}.ts`
- Test: one file each in `tests/unit/`, with `tests/fixtures/info/*.json`

**Interfaces — Produces:**
```ts
readOptions(info: RawInfo, prefer: 'smallest'|'compatible'): VideoOptions
interface VideoOptions { id; title; channel; seconds; thumbnail; url; qualities: VideoQuality[]; audio: AudioTrack[]; subtitles: SubtitleTrack[]; chapters }
interface VideoQuality { formatId; label; height; fps; hdr; codec: 'AV1'|'VP9'|'H.264'|'Other'; bytes: number|null; hasAudio: boolean }
interface AudioTrack { language: string|null; label; original: boolean; qualities: { formatId; label; kbps; codec; channels; bytes }[] }
interface SubtitleTrack { key; language; label; automatic: boolean; translated: boolean }
interface Preferences { maxHeight: number|'audio'; audioLanguages: string[]; audioQuality: 'best'|'surround'|'small'; subtitleLanguages: string[]; automaticSubtitles: boolean }
interface Choice { video: string|null; audio: string[]; subtitles: string[] }
defaultChoice(options, prefs): Choice;  rememberChoice(options, choice, prefs): Preferences;  estimateBytes(options, choice): number|null
selectedInfo(info: RawInfo, choice): RawInfo          // the same video, holding only the chosen subtitles
parseProgress(line: string): { formatId; done; total: number|null; speed: number|null; eta: number|null } | null
mkvArguments(inputs: MkvInput[], about, chaptersFile: string|null, output: string): string[];  chaptersText(chapters): string
explainProblem(stderr: string): { kind: ProblemKind; message: string; detail: string }
safeFileName(title: string, id: string): string;  distinctPath(folder, name, exists: (p) => boolean): string
netscapeCookies(cookies: Electron-like[]): string
```

- [ ] **Step 1: Failing tests, options.** From a 4K60 fixture: qualities run `2160p60 1440p60 1080p60 720p60 720p 480p 360p 240p 144p`, one row each; `smallest` picks AV1, `compatible` picks H.264 and falls back to VP9 above 1080p. Formats with `has_drm` or without an address are left out. Dubbed audio gives one track per language with the original first, labelled "English (original)"; 5.1 appears as "Surround", choosing AAC or Opus before Dolby formats because the built-in player cannot decode those. A manual and an automatic English caption are two tracks, the second labelled "English (automatic)"; translated ones are flagged.
- [ ] **Step 2: Failing tests, odd videos** (Review Focus 1): only format `18` gives one quality with `hasAudio` and no audio list; no captions gives an empty list; no formats at all gives empty lists without throwing; `defaultChoice` is always valid for each.
- [ ] **Step 3: Failing tests, choices.** Max 1080 picks 1080p60; if the best is 720p it picks that; a wanted language that is missing falls back to the original. `rememberChoice` then `defaultChoice` on the same video gives the same choice.
- [ ] **Step 4: Failing tests, file names** (Review Focus 2): `AC/DC: "Live"?` , `CON`, `...`, an emoji title, 300 characters (at most 200 bytes before `.mkv`), an empty title (uses the ID); a taken name becomes `Title (2).mkv`.
- [ ] **Step 5: Failing tests, the rest.** `mkvArguments` maps each input, copies streams, names tracks, sets three-letter languages, marks only the first audio as default and no subtitle as default. `explainProblem` on real messages gives `needs-account` (private, members-only, age), `robot-check`, `live`, `upcoming`, `unavailable`, `copy-protected`, `offline`, `disk-full`, `outdated`, else `unknown`.
- [ ] **Step 6: Implement, run, commit** `Work out what a video offers and what to save`.

### Task 7: Downloading for real

**Files:**
- Modify: `apps/desktop/src/main/downloads/processes.ts`
- Create: `apps/desktop/src/main/downloads/{downloader,downloader-updates,media-tool,queue}.ts`
- Test: `tests/integration/download.test.ts`, `tests/unit/{queue,downloader-updates}.test.ts`, small media in `tests/fixtures/media/`

**Interfaces — Produces:**
```ts
class Downloader { describe(url, o: { cookies?: string }): Promise<RawInfo>; describePlaylist(url): Promise<{ title; entries: { id; title; seconds }[] }>;
  fetch(job: { info; choice; folder }, onProgress, signal): Promise<MkvInput[]> }
class DownloadQueue { add(request: DownloadRequest): string; cancel(id); retry(id); remove(id); list(): DownloadItem[]; onChange(cb); stopAll(): Promise<void> }
interface DownloadRequest { url: string; choice: Choice | Preferences; useAccount: boolean; folderName?: string; number?: number }
interface DownloadItem { id; videoId; title; channel; seconds; position; picture: string|null; subtitles: { label; language; file }[]; savedAt; state: 'waiting'|'preparing'|'downloading'|'saving'|'done'|'failed'|'cancelled'; done; total; speed; file; problem }
class DownloaderUpdates { current(): { path; version }; check(): Promise<'updated'|'current'|'failed'> }
```

- [ ] **Step 1: Failing integration test.** A local server offers a small video, two audio languages and two subtitles through a fixture info file; the real downloader and media tool produce one `.mkv`. `ffprobe` finds one video, two audio tracks (`eng`, `spa`, titled), two subtitle tracks, chapters and the title. Working files are gone. The video's picture and its subtitles as WebVTT are saved with the app's data for Task 10.
- [ ] **Step 2: Failing tests, interruptions** (Review Focus 3): cancelling ends the process tree within 2 s and removes partial files; a server that drops the connection halfway is resumed; a server that stays down ends as `failed` with `offline`, and `retry` succeeds once it is back; `stopAll` leaves no child process; a missing folder is recreated, an unwritable one gives `folder`.
- [ ] **Step 3: Failing tests, queue:** at most `atOnce` run; order is kept; the list survives a restart, with interrupted items marked `cancelled` and retryable; `useAccount: false` never asks for cookies; the cookie file is private to the user and deleted afterwards.
- [ ] **Step 4: Failing tests, updates** (Review Focus 4): a newer release is unpacked beside the old one, checked with `--version`, then used; a wrong checksum, a truncated file, or one that will not start leaves the old one in use; a failed update never delays a download.
- [ ] **Step 5: Implement, run, commit** `Download videos into one mkv`.

### Task 8: The bar and the panel

**Files:**
- Create: `apps/desktop/src/ui/{bar,panel}.{html,tsx}`, `ui/sections/{download,downloads,blocking,settings}.tsx`, `ui/theme.css`
- Modify: `preload/ui.ts`, `ipc.ts`, `main-window.ts`
- Test: `tests/app/panel.test.ts`

**Interfaces — Consumes:** Tasks 4, 6, 7. **Produces:** `openPanel(section: 'download'|'downloads'|'blocking'|'settings', target?: YouTubeTarget)`; `window.sway` with one method per action; messages accepted only from SwayDown's own pages.

- [ ] **Step 1:** Settle the look with the frontend-design skill; follow YouTube's light or dark theme.
- [ ] **Step 2: Failing app tests:** opening Download on a stand-in video lists its qualities, audio and subtitles with the remembered choice selected; the button shows the size; starting shows progress in Downloads and a ring in the bar; finished items open and reveal; a private video explains itself and offers "Use my account for this download", which alone sends `useAccount: true`; Blocking toggles, lists and own rules take effect; the panel shows the save folder and a Change button, and after changing it every later download, playlists included, goes there; Settings shows and opens the data folder and says it holds the sign-in; Escape closes the panel; everything is reachable by keyboard; a message from a YouTube page to a UI channel is refused.
- [ ] **Step 3: Implement, run, screenshot both themes and all four sections, look at them.**
- [ ] **Step 4: Commit** `Add the bar and panel`.

### Task 9: Download from anywhere in YouTube

**Files:**
- Create: `packages/page/src/isolated/{watch-button,thumbnail-button,theme}.ts`, `apps/desktop/src/main/menus.ts` (right-click)
- Modify: `ui/sections/download.tsx` (playlists)
- Test: `tests/app/buttons.test.ts`

- [ ] **Step 1: Failing app tests:** the watch page gets one Download button beside Share, still exactly one after moving to another video without a reload; YouTube's own Download button opens SwayDown's panel; hovering a thumbnail shows a button for that video; right-clicking a video link offers Download and Copy link (plain); a playlist page offers the whole playlist with one set of choices and adds one item per video, numbered, in a folder with the playlist's name inside the chosen folder, or directly in the chosen folder with that switched off; videos in the playlist that are private or removed are listed as skipped and do not stop the rest; a 500-video playlist does not freeze the panel; each setting removes its buttons.
- [ ] **Step 2: Layout-change test** (Review Focus 5): on a page without any known button row nothing throws, and the bar, thumbnails and right-click still work.
- [ ] **Step 3: Implement, run, check against the real site as far as it loads here, commit** `Start downloads from anywhere in YouTube`.

### Task 10: Themes

**Files:**
- Create: `packages/core/src/themes.ts`, `packages/page/src/isolated/colors.ts`
- Modify: `packages/core/src/settings.ts`, `page-scripts.ts`, `preload/youtube.ts`, `main-window.ts`, `ui/{theme,bar,panel}.css`, `ui/sections/settings.tsx`
- Test: `tests/unit/themes.test.ts`, `tests/app/themes.test.ts`

**Interfaces — Consumes:** Task 8's bar and panel. **Produces:** `Settings.look: { theme: 'youtube'|'gray'|'black'|'custom'; colors: { background; boxes; text; accent } }`; `paletteFor(look): Palette | null` (null: YouTube's own); `youtubeCss(palette): string`; `contrast(a, b): number`.

- [ ] **Step 1: Failing unit tests:** gray is neutral (red, green and blue equal in every surface); black has `#000000` as its background; custom colours lead to surfaces between background and text, and count as dark or light by their background; text stays readable (contrast at least 4.5) in both built-in themes, quieter text too; wrong colours in the settings file fall back; the page rules cover each of YouTube's current names for backgrounds, text, lines, menus and frosted glass.
- [ ] **Step 2: Failing app tests** on a page that paints itself the way YouTube does: each theme changes the page, the bar, the panel and the window's own background; it is there before the first script runs; a change shows without a reload and going back leaves nothing behind; YouTube switching itself to light does not undo a dark theme; choosing a colour saves it; unreadable choices are pointed out; nothing happens on Google's sign-in pages.
- [ ] **Step 3: Implement, run, screenshot real YouTube and the panel in every theme, look at them, commit** `Add dark gray, black and custom themes`.

### Task 11: Watch downloads in the app, also offline

**Files:**
- Create: `apps/desktop/src/main/downloads/media-files.ts`, `apps/desktop/src/ui/{library,player}.tsx`
- Modify: `main-window.ts`, `ui/bar.tsx`, `ui/sections/downloads.tsx`, `downloads/queue.ts`
- Test: `tests/unit/media-files.test.ts`, `tests/app/library.test.ts`

**Interfaces — Consumes:** `DownloadItem` (`file`, `picture`, `subtitles`, `seconds`, `position`). **Produces:** addresses `sway-media://item/<id>/video|picture|subtitle/<n>`, answered only to SwayDown's own pages and only for items in the list; `byteRange(header: string|null, size: number): { start; end } | 'all' | 'invalid'`.

- [ ] **Step 1: Failing unit tests:** `byteRange` for `bytes=0-`, `bytes=100-199`, `bytes=-500`, past the end, malformed, and none; a path is stored relative to the portable folder when it is inside it and found again after that folder moves.
- [ ] **Step 2: Failing app tests** with a real small `.mkv` (two audio tracks, two subtitles): it plays and seeks; the second audio track can be chosen; subtitles show; the position is remembered after closing; with every request failing, the window shows the downloads with their pictures and one can be played; when the connection is back "Go to YouTube" works; starting a download's playback pauses YouTube; a deleted file says so and offers to remove it; surround sound the engine cannot decode offers the person's own player; a YouTube page cannot read `sway-media:` addresses.
- [ ] **Step 3: Implement, run, screenshot, look, commit** `Watch downloads in the app, also offline`.

### Task 12: Click to hide

**Files:** Create `packages/page/src/isolated/picker.ts`; modify `ui/sections/blocking.tsx`. Test: `tests/app/picker.test.ts`, `tests/unit/selector.test.ts`.

**Interfaces — Produces:** `selectorFor(element: Element): string`, stable across reloads: prefers YouTube's own element names and fixed ids, never generated ones.

- [ ] **Step 1: Failing tests:** picking outlines the element under the pointer; clicking shows a preview with Hide, Wider, Narrower and Cancel; Hide adds `www.youtube.com##...` to own rules and it stays hidden after a reload; Escape cancels and leaves no trace; the page's own click does not fire.
- [ ] **Step 2: Implement, run, commit** `Add click to hide`.

### Task 13: Background play

**Files:** Create `apps/desktop/src/main/background.ts`; modify `menus.ts`. Test: `tests/unit/background.test.ts`, `tests/app/background.test.ts`.

**Interfaces — Produces:** `onCloseAction(state: { playing; downloading; keepPlayingWhenClosed; platform }): 'hide'|'quit'|'ask'`.

- [ ] **Step 1: Failing tests:** closing while playing hides the window and playback goes on; closing while idle quits (macOS: hides); closing with a download running asks; the tray offers Show, Play or Pause, Next and Quit; launching again brings the window back; with the setting off closing quits.
- [ ] **Step 2:** Keyboard shortcuts and menus: back, forward, reload, zoom, download this video (`Ctrl/Cmd+D`), pop-out player, copy and paste. Media keys work through the engine.
- [ ] **Step 3: Implement, run, commit** `Keep playing in the background`.

### Task 14: Finish and hand over

**Files:** `README.md`, `NOTICE.md`, `CLAUDE.md`; workflow fixes.

- [ ] **Step 1:** README: what it is, how to install on each system including the warnings unsigned apps cause, what it cannot do, how to build. NOTICE: every bundled part with its licence and source.
- [ ] **Step 2:** Full run: `npm run check`, `npm run test:app`, `npm run test:integration`, all six self-tests green in the workflow.
- [ ] **Step 3:** Go through the spec's "What was asked for" list item by item (all thirteen) with evidence, and list what only a home connection can confirm.
- [ ] **Step 4:** Review the whole branch, fix what it finds, push, hand over the installers.
