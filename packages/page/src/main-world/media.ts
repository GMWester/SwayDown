// What the page says about its video for a lock screen, and what a lock screen asks of the page. The
// browser would do both, but not reliably: it may take a video for one that nobody can control.

import { hear, tell } from '../across.ts';

export interface About {
  title: string;
  channel: string;
  picture: string | null;
  next: boolean;
  previous: boolean;
}

export type Order = { what: 'play' | 'pause' | 'next' | 'previous' } | { what: 'seek'; to: number };

const handlers = new Map<string, MediaSessionActionHandler>();
let last = '';

function say(): void {
  const { metadata } = navigator.mediaSession;
  // The largest picture there is.
  const width = ({ sizes }: MediaImage) => parseInt(sizes ?? '0', 10) || 0;
  const [picture] = [...(metadata?.artwork ?? [])].sort((a, b) => width(b) - width(a));
  const about: About = {
    title: metadata?.title ?? '',
    channel: metadata?.artist ?? '',
    picture: picture?.src ?? null,
    next: handlers.has('nexttrack'),
    previous: handlers.has('previoustrack'),
  };
  const now = JSON.stringify(about);
  if (now === last) return;
  last = now;
  tell('about', about);
}

/** Several of these come at once when a video begins. */
let waiting = false;
function soon(): void {
  if (waiting) return;
  waiting = true;
  queueMicrotask(() => {
    waiting = false;
    say();
  });
}

const session = MediaSession.prototype;
session.setActionHandler = new Proxy(session.setActionHandler, {
  apply(target, self, given: [MediaSessionAction, MediaSessionActionHandler | null]) {
    const [action, handler] = given;
    if (handler) handlers.set(action, handler);
    else handlers.delete(action);
    soon();
    return Reflect.apply(target, self, given);
  },
});

const metadata = Object.getOwnPropertyDescriptor(session, 'metadata')!;
Object.defineProperty(session, 'metadata', {
  ...metadata,
  set(value) {
    metadata.set!.call(this, value);
    soon();
  },
});

/** The video that made a sound last, and the one that moved last. A page may have silent ones besides. */
let heard: HTMLVideoElement | undefined;
let moved: HTMLVideoElement | undefined;
document.addEventListener(
  'playing',
  ({ target }) => {
    if (!(target instanceof HTMLVideoElement)) return;
    moved = target;
    if (!target.muted) heard = target;
  },
  true,
);

/** How long the page may take to do it in its own way. */
const PATIENCE = 400;

const NAMES = { next: 'nexttrack', previous: 'previoustrack', play: 'play', pause: 'pause', seek: 'seekto' } as const;

hear<Order>('order', (order) => {
  const action = NAMES[order.what];
  const handler = handlers.get(action);
  handler?.({ action, ...(order.what === 'seek' && { seekTime: order.to }) });
  if (order.what === 'next' || order.what === 'previous') return;
  // A page without a way of its own, or one that does not follow, is no reason not to pause.
  const video = heard?.isConnected ? heard : moved;
  const doIt = () => {
    if (!video) return;
    if (order.what === 'seek') video.currentTime = order.to;
    else if (order.what === 'pause') video.pause();
    else if (video.paused) void video.play().catch(() => {});
  };
  if (!handler) doIt();
  else if (order.what !== 'seek') setTimeout(() => video?.paused === (order.what === 'play') && doIt(), PATIENCE);
});
