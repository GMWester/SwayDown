// Shows the phone's window for downloads in a browser, with made-up news, to look at it.
//
//   node apps/android/build.mjs && node tools/look/phone-window.mjs <folder for the pictures>

import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
import { defaultChoice } from '../../packages/core/src/choices.ts';
import { defaultSettings } from '../../packages/core/src/settings.ts';
import { ownColors, paletteFor } from '../../packages/core/src/themes.ts';
import { readOptions } from '../../packages/core/src/video-options.ts';
import { dubbed } from '../../tests/fixtures/info.ts';

const { chromium, devices } = createRequire(import.meta.url)(existsSync('node_modules/playwright') ? 'playwright' : 'playwright-core');
const out = process.argv[2] ?? 'build/phone-window';
mkdirSync(out, { recursive: true });
const folder = 'apps/android/app/src/main/assets/extensions/swaydown';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const server = createServer((request, response) => {
  const file = join(folder, new URL(request.url, 'http://x').pathname);
  if (!existsSync(file)) return void response.writeHead(404).end();
  response.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/plain' }).end(readFileSync(file));
}).listen(0);

const settings = defaultSettings();
const options = readOptions(dubbed(), 'smallest');
const video = { state: 'video', options, choice: defaultChoice(options, { ...settings.downloads.last, audioLanguages: ['original', 'en'], subtitleLanguages: ['en'] }), usesAccount: false, playlistId: 'PLx' };
const item = (id, title, more) => ({
  id, url: `https://www.youtube.com/watch?v=${id}`, title, channel: 'A channel', seconds: 635, label: '1080p60, Spanish and English, 2 subtitles', state: 'done', done: 0, total: null, speed: null,
  problem: null, note: null, interrupted: false, file: 'content://x', bytes: 146_000_000, savedAt: 1, picture: null, subtitles: [], sounds: [], position: 0, playlist: null, place: null, missing: false, ...more,
});
const base = { platform: 'android', dark: true, colors: null, onScreen: null, subject: { state: 'none' }, downloads: [], paused: null, heldUp: 0, settings, places: { downloads: 'Movies/SwayDown' }, versions: { app: '1.0.0', engine: '162.0.2', blocker: '1.78.0', downloader: '2026.12.12' },
  hidden: ['m.youtube.com##ytm-rich-section-renderer', 'm.youtube.com##.pivot-shorts'],
  switches: [
    ['Block ads and trackers', 'With uBlock Origin'], ['Keep playing', 'When you leave SwayDown or lock the phone, and without YouTube asking whether you are still there'], ['Plain links', 'What you share or copy carries no tracker'],
    ['Small player', 'Swipe a video down to keep it while you look for the next one'], ['Floating window', 'When you leave SwayDown, the video goes on in a small window above other apps. Without it, only the sound does'], ['Shorts', null, true], ['Subscriptions', null, true],
  ].map(([title, why, inBar = false]) => ({ key: title, title, why, inBar, on: true })),
};
/** The same in a theme. */
const wearing = (state, look) => {
  const palette = paletteFor(look);
  return { ...state, dark: palette.dark, colors: ownColors(palette), settings: { ...settings, look } };
};
const states = {
  video: { ...base, section: 'download', subject: video },
  looking: { ...base, section: 'download', subject: { state: 'looking', at: 'video' } },
  problem: { ...base, section: 'download', subject: { state: 'problem', at: 'video', problem: { kind: 'needs-account', message: 'This video is private. Only people it was shared with can download it.', detail: '' } } },
  playlist: {
    ...base, section: 'download',
    subject: { state: 'playlist', id: 'PLx', usesAccount: false, wishes: settings.downloads.last, playlist: { title: 'Songs for a long drive', entries: Array.from({ length: 24 }, (_, i) => ({ id: `v${i}`, title: `Song number ${i + 1}, with a title that is long enough for two lines`, seconds: 180 + i * 7, available: i !== 3 })) } },
  },
  downloads: {
    ...base, section: 'downloads',
    downloads: [
      item('w1', 'Waiting for its turn', { state: 'waiting' }),
      item('aqz-KE-bpKQ', 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film', { state: 'downloading', done: 61_000_000, total: 146_000_000, speed: 4_200_000 }),
      item('d1', 'A saved video that somebody has half watched', { position: 300 }),
      item('d2', 'One that was deleted meanwhile', { missing: true }),
      item('f1', 'One that needs an account', { state: 'failed', problem: { kind: 'needs-account', message: "This video is for the channel's members.", detail: '' } }),
      item('c1', 'Stopped when the phone ran out of battery', { state: 'cancelled', interrupted: true }),
    ],
  },
  settings: { ...base, section: 'settings' },
  'settings-below': { ...base, section: 'settings' },
  black: wearing({ ...base, section: 'settings' }, { theme: 'black', colors: settings.look.colors }),
  own: wearing({ ...base, section: 'settings' }, { theme: 'custom', colors: { background: '#fff4e0', boxes: '#ffe3b8', text: '#3b2500', accent: '#c2410c' } }),
  'black-video': wearing({ ...base, section: 'download', subject: video }, { theme: 'black', colors: settings.look.colors }),
  empty: { ...base, section: 'downloads' },
};

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
for (const [name, state] of Object.entries(states)) {
  const page = await browser.newPage({ ...devices['Pixel 7'], viewport: { width: 393, height: 700 }, deviceScaleFactor: Number(process.env.SCALE ?? 1) });
  await page.addInitScript((state) => {
    globalThis.browser = { runtime: { connect: () => ({ postMessage() {}, onDisconnect: { addListener() {} }, onMessage: { addListener: (hear) => setTimeout(() => hear({ state }), 10) } }) } };
  }, state);
  page.on('pageerror', (error) => console.log(name, String(error)));
  await page.goto(`http://127.0.0.1:${server.address().port}/window.html`);
  await page.waitForTimeout(400);
  if (name === 'own') await page.click('.mixer button >> nth=3');
  if (name === 'settings-below') await page.evaluate(() => document.querySelector('.section').scrollTo(0, 1e6));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  if (wide) console.log(`${name} is wider than the display`);
  await page.screenshot({ path: join(out, `${name}.png`) });
  await page.close();
}
await browser.close();
server.close();
