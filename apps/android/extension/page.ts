// Tells the app how the page and its video are doing. The app keeps the display on while a picture
// moves, and notes in its details what may help to find a problem. Nothing here says what is being
// watched.

import type { FromPage } from './messages.ts';

declare const browser: { runtime: { sendMessage(message: FromPage): Promise<void> } };

const send = (message: FromPage) => void browser.runtime.sendMessage(message).catch(() => {});

// uBlock Origin takes the ads out of YouTube's data with fixes that have to be in the page before
// anything else. When it meets a site for the first time after it started or renewed its lists, they
// come too late. From the next time on they are in place. One of them watches over this name.
// By the time the first element arrives, whatever is meant to be there from the start has run.
const first = new MutationObserver(() => {
  first.disconnect();
  const page = (window as unknown as { wrappedJSObject: object }).wrappedJSObject;
  send({ kind: 'fixes', there: Boolean(Object.getOwnPropertyDescriptor(page, 'ytInitialPlayerResponse')?.get) });
});
first.observe(document, { childList: true, subtree: true });

/** How long a video may load before that is worth a note. */
const LONG = 4_000;
let loading = 0;

for (const kind of ['playing', 'pause', 'ended', 'emptied', 'resize'] as const) {
  document.addEventListener(
    kind,
    ({ target }) => {
      if (!(target instanceof HTMLVideoElement)) return;
      if (loading && kind === 'playing') {
        const took = performance.now() - loading;
        loading = 0;
        if (took > LONG) send({ kind: 'trouble', what: 'waiting', seconds: Math.round(took / 1000) });
      }
      const { totalVideoFrames, droppedVideoFrames } = target.getVideoPlaybackQuality();
      send({
        kind: 'video',
        playing: !target.paused && !target.ended && kind !== 'emptied',
        width: target.videoWidth,
        height: target.videoHeight,
        drawn: totalVideoFrames,
        dropped: droppedVideoFrames,
      });
    },
    true,
  );
}

document.addEventListener(
  'waiting',
  ({ target }) => {
    if (target instanceof HTMLVideoElement && !loading) loading = performance.now();
  },
  true,
);

document.addEventListener(
  'error',
  ({ target }) => {
    if (target instanceof HTMLVideoElement && target.error) send({ kind: 'trouble', what: 'error', code: target.error.code });
  },
  true,
);
