// Puts SwayDown's page scripts beside YouTube, as the app's switches say. The app waits for the answer
// before it opens a page, so that they are there before YouTube's own scripts.

import { PhoneAppearance } from './appearance.ts';
import browser, { type Script } from './browser.ts';
import { Daily } from './daily.ts';
import { DownloadWindow } from './download-window.ts';
import { Hidden } from './hidden.ts';
import type { FromBackground, Switches, ToBackground, Wanted } from './messages.ts';
import { EXCLUDE_MATCHES, MATCHES } from './where.ts';

const app = browser.runtime.connectNative<FromBackground, ToBackground>('swaydown');

const appearance = PhoneAppearance.open();
/** Wears a look on every page, and lets the app know. */
async function wear(look: unknown): Promise<void> {
  const it = await appearance;
  await it.use(look);
  app.postMessage({ kind: 'look', look: it.look, own: it.own });
}
const hidden = Hidden.open();
const daily = appearance.then((it) => Daily.open(it));
/** After the app was opened, in milliseconds. */
const LATER = 8000;
const downloads = new DownloadWindow({ tell: (message) => app.postMessage(message), appearance, wear, hidden });
browser.runtime.onConnect.addListener((line) => {
  if (line.name === 'window') downloads.connect(line);
});
browser.runtime.onMessage.addListener((message) => {
  const wanted = message as Wanted;
  if (wanted.kind === 'download') void downloads.look(wanted.address);
  if (wanted.kind === 'downloads') void downloads.showDownloads();
  if (wanted.kind === 'hide') void hidden.then((it) => it.hide(wanted.rule));
  if (wanted.kind === 'show') void hidden.then((it) => it.show(wanted.rule));
  if (wanted.kind === 'back') for (const one of [appearance, hidden]) void one.then((it) => it.again());
});

// One after the other, should somebody flick a switch faster than this works.
let last = Promise.resolve();
const next = (work: () => Promise<void>) => void (last = last.then(work).catch((error) => console.error('SwayDown could not set up its page scripts', error)));
app.onMessage.addListener((message) => {
  switch (message.kind) {
    case 'switched': return downloads.know({ switches: message.all });
    case 'look': return void downloads.look(message.address);
    case 'goOnDownloading':
      setTimeout(() => void lookDaily(), LATER);
      return downloads.goOnSoon();
    case 'stopDownloads': return void downloads.open().then(({ downloads: { queue } }) => queue.cancelAll());
    case 'pauseDownloads': return void downloads.open().then(({ downloads: { queue } }) => queue.rest());
    case 'showDownloads': return void downloads.showDownloads();
    case 'checkSaved': return void downloads.open().then(({ downloads: { queue } }) => queue.checkFiles());
    case 'watched': return void downloads.open().then(({ downloads: { queue } }) => queue.setPosition(message.id, message.seconds));
  }
  next(() => use(message));
});

let latest: Switches | null = null;
/** Looks once a day whether there are custom feeds, after YouTube itself has had its turn. */
async function lookDaily(): Promise<void> {
  const it = await daily;
  if (await it.look(latest?.feeds ?? false)) next(() => setUp(latest!));
  if (it.feeds && latest?.feeds) app.postMessage({ kind: 'feeds' });
}

async function use(switches: Switches): Promise<void> {
  // Somebody has just switched custom feeds on, and does not want to wait for tomorrow.
  if (latest && !latest.feeds && switches.feeds) setTimeout(() => void lookDaily());
  latest = switches;
  downloads.know({ switches: switches.all, versions: switches.versions });
  // Before anything of YouTube opens. Whatever goes wrong with it is no reason to do without the rest.
  await wear(switches.look).catch((error) => console.error('SwayDown could not put on its theme', error));
  await hidden.then((it) => it.use()).catch((error) => console.error('SwayDown could not hide what is to be hidden', error));
  await setUp(switches);
  app.postMessage({ kind: 'ready' });
}

/** Puts the page scripts beside every page that opens from now on. */
async function setUp({ plainLinks, background, noOpenApp, downloads: buttons, feeds, layer, shorts, subscriptions }: Switches): Promise<void> {
  const inPage = [
    // Before everything else, so that it hears first where the page wants to go.
    ...(layer ? ['layers'] : []),
    // What the lock screen shows and does.
    'media',
    ...(plainLinks ? ['clean-share'] : []),
    ...(noOpenApp ? ['no-open-app'] : []),
    ...(background ? ['keep-playing', 'off-screen'] : []),
    subscriptions ? 'subscriptions-in-bar' : 'no-subscriptions-in-bar',
  ];
  const beside = (id: string, world: Script['world'], parts: Pick<Script, 'js' | 'css'>): Script => ({
    id,
    ...parts,
    matches: MATCHES,
    excludeMatches: EXCLUDE_MATCHES,
    runAt: 'document_start',
    world,
    persistAcrossSessions: false,
  });
  await browser.scripting.unregisterContentScripts();
  await browser.scripting.registerContentScripts([
    beside('page', 'ISOLATED', { js: ['page.js'] }),
    ...(buttons ? [beside('download-buttons', 'ISOLATED', { js: ['download-buttons.js'] })] : []),
    ...(feeds && (await daily).feeds ? [beside('feeds', 'ISOLATED', { js: ['feeds.js'] })] : []),
    ...inPage.map((id) => beside(id, 'MAIN', { js: [`${id}.js`] })),
    ...(layer ? [beside('layers-look', 'ISOLATED', { css: ['layers-look.css'] })] : []),
    ...(shorts ? [] : [beside('no-shorts-in-bar', 'ISOLATED', { css: ['no-shorts-in-bar.css'] })]),
  ]);
}
