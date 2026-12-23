// Puts SwayDown's page scripts beside YouTube, as the app's switches say. The app waits for the
// answer before it opens a page, so that they are there before YouTube's own scripts.

import { EXCLUDE_MATCHES, MATCHES } from './where.ts';

interface Script {
  id: string;
  js: string[];
  matches: string[];
  excludeMatches: string[];
  runAt: 'document_start';
  world: 'MAIN';
  persistAcrossSessions: false;
}

interface Port {
  postMessage(message: { kind: 'ready' }): void;
  onMessage: { addListener(listener: (message: Switches) => void): void };
}

interface Switches {
  kind: 'switches';
  plainLinks: boolean;
  background: boolean;
}

declare const browser: {
  runtime: { connectNative(name: string): Port };
  scripting: { unregisterContentScripts(): Promise<void>; registerContentScripts(scripts: Script[]): Promise<void> };
};

const app = browser.runtime.connectNative('swaydown');

// One after the other, should somebody flick a switch faster than this works.
let last = Promise.resolve();
app.onMessage.addListener((switches) => {
  last = last.then(() => use(switches)).catch((error) => console.error('SwayDown could not set up its page scripts', error));
});

async function use({ plainLinks, background }: Switches): Promise<void> {
  const names = [...(plainLinks ? ['clean-share'] : []), ...(background ? ['keep-playing'] : [])];
  await browser.scripting.unregisterContentScripts();
  await browser.scripting.registerContentScripts(
    names.map((name) => ({
      id: name,
      js: [`${name}.js`],
      matches: MATCHES,
      excludeMatches: EXCLUDE_MATCHES,
      runAt: 'document_start',
      world: 'MAIN',
      persistAcrossSessions: false,
    })),
  );
  app.postMessage({ kind: 'ready' });
}
