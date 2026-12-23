# SwayDown

A YouTube app for Windows, macOS and Linux (Electron), with Android and iOS to follow. It shows
YouTube's own site and adds blocking, downloads without an account, background play, plain share
links and themes. What it has to do, and why, is in `docs/superpowers/specs/`; the desktop plan is in
`docs/superpowers/plans/`.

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
- `packages/page/src/main-world`: runs inside YouTube's page. `isolated`: runs beside it, out of its
  reach. Also meant for the phone apps, so nothing from Electron in here.
- `apps/desktop/src/main`: the app itself. `preload`: the two openings between pages and the app.
  `ui`: the bar with the player and library (`bar.tsx`) and the panel (`panel.tsx`), in Preact.
- `apps/desktop/src/shared/contract.ts`: all the pages are told and may ask for.
- `tools`: fetch or build what is bundled. `build/` holds the results and is not in git.

## Commands

```
npm run check               types and unit tests, a few seconds
npm run test:app            the real app against a stand-in internet, about 40 s
npm run test:integration    the real downloader and media tool against a local server
npm start                   the app, with its data in .swaydown-dev/
```

`node tests/app/run.mjs panel themes` runs single files after `npm run build`. The app tests need
`build/media/<target>` (`tools/media/build.sh`, with `ZIG` set) for making videos to play. Integration
tests also need `node tools/fetch-downloader.mjs <target>`; the app needs `node tools/fetch-lists.mjs`.

GitHub builds all six versions on every push and tries each on a real machine of its kind.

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
- The repository names its commits with SHA-256, which older tools and GitHub actions do not know.
