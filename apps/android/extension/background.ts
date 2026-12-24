// Puts SwayDown's page scripts beside YouTube, as the app's switches say. The app waits for the answer
// before it opens a page, so that they are there before YouTube's own scripts.

import browser, { type Script } from './browser.ts';
import type { Ready, Switches } from './messages.ts';
import { EXCLUDE_MATCHES, MATCHES } from './where.ts';

const app = browser.runtime.connectNative<Ready, Switches>('swaydown');

// One after the other, should somebody flick a switch faster than this works.
let last = Promise.resolve();
app.onMessage.addListener((switches) => {
  last = last.then(() => use(switches)).catch((error) => console.error('SwayDown could not set up its page scripts', error));
});

async function use({ plainLinks, background, noOpenApp, layer, shorts, subscriptions }: Switches): Promise<void> {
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
    ...inPage.map((id) => beside(id, 'MAIN', { js: [`${id}.js`] })),
    ...(layer ? [beside('layers-look', 'ISOLATED', { css: ['layers-look.css'] })] : []),
    ...(shorts ? [] : [beside('no-shorts-in-bar', 'ISOLATED', { css: ['no-shorts-in-bar.css'] })]),
  ]);
  app.postMessage({ kind: 'ready' });
}
