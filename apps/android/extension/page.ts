// Tells the app how the video is doing. The app keeps the display on while a picture moves, and
// notes in its details what may help to find a problem. Nothing here says what is being watched.

import type { FromPage } from './messages.ts';

declare const browser: { runtime: { sendMessage(message: FromPage): Promise<void> } };

const send = (message: FromPage) => void browser.runtime.sendMessage(message).catch(() => {});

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
