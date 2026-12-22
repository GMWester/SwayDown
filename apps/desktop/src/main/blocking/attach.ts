// Connects the blocker to the YouTube session and its pages.

import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Session } from 'electron';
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
