// Connects the blocker to the YouTube session and its pages.

import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { ipcMain, type Session } from 'electron';
import { isSwayPage } from '../navigation.ts';
import type { Blocker } from './blocker.ts';
import type { BuildEngine, EngineSource } from './build-engine.ts';

export function attachBlocker(blocker: Blocker, session: Session): void {
  session.webRequest.onBeforeRequest((details, done) => {
    const decision = blocker.decide({
      url: details.url,
      type: details.resourceType,
      page: details.webContents?.getURL() || details.referrer,
    });
    if (decision.action === 'allow') done({});
    else if (decision.action === 'block') done({ cancel: true });
    else done({ redirectURL: decision.url });
  });

  // The page waits for this answer: anything later would come after YouTube's own first script.
  ipcMain.on('youtube:start', (event) => {
    const page = event.senderFrame?.url ?? '';
    const own = event.sender.session === session && isSwayPage(page);
    event.returnValue = own ? blocker.forPage(page) : { scripts: '', css: '' };
  });
}

/** Builds the engine on a thread of its own. */
export function buildOnThread(folder: string): BuildEngine {
  return (source: EngineSource) =>
    new Promise((done, failed) => {
      const worker = new Worker(join(folder, 'blocking-worker.cjs'), { workerData: source });
      worker.once('message', (engine: Uint8Array) => done(engine));
      worker.once('error', failed);
      worker.once('exit', (code) => failed(new Error(`The filter lists could not be read (${code})`)));
    });
}
