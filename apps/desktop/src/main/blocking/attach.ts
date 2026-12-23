// Connects the blocker to the YouTube session and its pages.

import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Session } from 'electron';
import type { Blocker } from './blocker.ts';
import type { BuildEngine, EngineSource } from './build-engine.ts';

/** Where the stand-ins for ad scripts come from. */
export const STAND_IN_SCHEME = 'sway-stand-in';

export function attachBlocker(blocker: Blocker, session: Session): void {
  const standIns = serveStandIns(session);
  session.webRequest.onBeforeRequest((details, done) => {
    const decision = blocker.decide({
      url: details.url,
      type: details.resourceType,
      page: details.webContents?.getURL() || details.referrer,
    });
    if (decision.action === 'allow') done({});
    else if (decision.action === 'block') done({ cancel: true });
    else done({ redirectURL: standIns(decision.url) });
  });
}

/**
 * YouTube's player loads an ad script just to see whether it arrives, and tells YouTube when it does
 * not. So some requests get a harmless answer instead of none. The lists give it as a data: address,
 * which the engine does not let a request end up at. Under an address of SwayDown's own it does.
 * That address is a new one every time, so that no page can look for it.
 */
function serveStandIns(session: Session): (content: string) => string {
  const place = `${STAND_IN_SCHEME}://${randomBytes(16).toString('hex')}/`;
  const contents: string[] = [];
  session.protocol.handle(STAND_IN_SCHEME, async (request) => {
    const content = request.url.startsWith(place) ? contents[Number(request.url.slice(place.length))] : undefined;
    if (!content) return new Response(null, { status: 404 });
    const answer = await fetch(content);
    return new Response(await answer.arrayBuffer(), {
      headers: {
        'content-type': answer.headers.get('content-type') ?? 'text/plain',
        'access-control-allow-origin': request.headers.get('origin') ?? '*',
        'access-control-allow-credentials': 'true',
      },
    });
  });
  return (content) => {
    if (!contents.includes(content)) contents.push(content);
    return `${place}${contents.indexOf(content)}`;
  };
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
