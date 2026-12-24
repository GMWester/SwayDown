// Tells the app how the page and its video are doing, and passes on what is meant for the app's other
// page. The app keeps the display on while a picture moves, and notes in its details what may help to
// find a problem. Nothing of that says what is being watched.

import { hear, tell } from '../../../packages/page/src/across.ts';
import { pickToHide } from '../../../packages/page/src/isolated/picker.ts';
import { watchBar, watchFingers, watchPlace } from '../../../packages/page/src/isolated/video-place.ts';
import type { About } from '../../../packages/page/src/main-world/media.ts';
import type { FromPage, ToPage, Wanted } from './messages.ts';

interface Line {
  postMessage(message: FromPage): void;
  onMessage: { addListener(listener: (message: ToPage) => void): void };
}

declare const browser: { runtime: { connectNative(name: string): Line; sendMessage(message: Wanted): Promise<unknown> } };

const ask = (wanted: Wanted) => void browser.runtime.sendMessage(wanted);
/** Puts style rules into the page, and returns what takes them out again. */
const insert = (css: string) => {
  const style = Object.assign(document.createElement('style'), { textContent: css });
  document.head.append(style);
  return () => style.remove();
};
/** Where a finger rested last. */
let pressed: { x: number; y: number } | null = null;
addEventListener('contextmenu', ({ clientX: x, clientY: y }) => { pressed = { x, y }; }, true);

/** Room for the small player below the last entry. */
const room = document.createElement('style');

function connect(): Line {
  const line = browser.runtime.connectNative('page');
  line.onMessage.addListener((message) => {
    switch (message.kind) {
      case 'rest':
        return rest();
      case 'room':
        // In addition to the room the page itself leaves for its bar.
        room.textContent = message.height ? `body::after { content: ""; display: block; height: ${message.height}px; }` : '';
        return;
      case 'order':
        if (message.what === 'play') wake();
        return tell('order', message);
      case 'go':
        return tell('go', message.address);
      case 'pick':
        return pickToHide({ insert, keep: (rule) => ask({ kind: 'hide', rule }), forget: (rule) => ask({ kind: 'show', rule }) }, message.pressed ? pressed : null);
      default:
        tell(message.kind, message.on);
    }
  });
  return line;
}

let app = connect();
// The engine keeps pages for going back to, but not their line to the app.
addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return;
  app = connect();
  ask({ kind: 'back' });
  if (about) send({ kind: 'about', ...about });
});

const send = (message: FromPage) => app.postMessage(message);

hear<{ address: string; picture: string | null }>('open', (what) => send({ kind: 'open', ...what }));

document.addEventListener('DOMContentLoaded', () => document.head.append(room));
if (location.pathname === '/watch') {
  watchPlace((place) => send({ kind: 'place', ...place }));
  watchFingers((free) => send({ kind: 'finger', free }));
} else {
  watchBar((height) => send({ kind: 'bar', height }));
}

// uBlock Origin takes the ads out of YouTube's data with fixes that have to be in the page before
// anything else. When it meets a site for the first time after it started or renewed its lists, they
// come too late. From the next time on they are in place. One of them watches over this name.
// The engine puts the page's beginning in place, but does not let its first script run before everything that is
// meant to be there first. So what counts is how things are when the page has gone on after that script.
const first = new MutationObserver(() => {
  const script = document.querySelector('script');
  if (!script?.nextSibling && !script?.parentNode?.nextSibling) return;
  first.disconnect();
  const page = (window as unknown as { wrappedJSObject: object }).wrappedJSObject;
  send({ kind: 'fixes', there: Boolean(Object.getOwnPropertyDescriptor(page, 'ytInitialPlayerResponse')?.get) });
});
first.observe(document, { childList: true, subtree: true });

/** How long a video may load before that is worth a note. */
const LONG = 4_000;
let loading = 0;

/** The video that made a sound last. */
let heard: HTMLVideoElement | undefined;

/** What the page said last about its video. */
let about: About | undefined;
hear<About>('about', (now) => {
  about = now;
  send({ kind: 'about', ...now });
});

/** A video that was brought back does not start by itself, but when somebody wants it to. */
const STARTS = ['play', 'playing'] as const;
function rest(): void {
  for (const start of STARTS) document.addEventListener(start, stop, true);
}
function stop({ target }: Event): void {
  if (!(target instanceof HTMLVideoElement)) return;
  wake();
  if (!navigator.userActivation.hasBeenActive) target.pause();
}
function wake(): void {
  for (const start of STARTS) document.removeEventListener(start, stop, true);
}

for (const kind of ['playing', 'pause', 'ended', 'emptied', 'resize', 'seeked', 'ratechange', 'durationchange', 'volumechange'] as const) {
  document.addEventListener(
    kind,
    ({ target }) => {
      if (!(target instanceof HTMLVideoElement)) return;
      if (loading && kind === 'playing') {
        const took = performance.now() - loading;
        loading = 0;
        if (took > LONG) send({ kind: 'trouble', what: 'waiting', seconds: Math.round(took / 1000) });
      }
      const sound = !target.muted && target.volume > 0;
      const playing = !target.paused && !target.ended;
      if (playing && sound) heard = target;
      // Silent previews come and go beside the video somebody watches.
      if (heard && target !== heard) return;
      if (kind === 'emptied') {
        heard = undefined;
        send({ kind: 'empty' });
        return;
      }
      const { totalVideoFrames, droppedVideoFrames } = target.getVideoPlaybackQuality();
      send({
        kind: 'video',
        playing,
        sound,
        width: target.videoWidth,
        height: target.videoHeight,
        drawn: totalVideoFrames,
        dropped: droppedVideoFrames,
        at: target.currentTime,
        length: Number.isFinite(target.duration) ? target.duration : null,
        speed: target.playbackRate,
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
