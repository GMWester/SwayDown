// Stands in for YouTube's mobile page with a player that does what makes background play hard:
// it stops when the page is hidden or loses the focus, asks whether somebody is still there, and
// moves on to the next video from a call it gets for a new frame on the display.

import { readFileSync } from 'node:fs';
import { html, type Answer, type Request } from '../stand-in/internet.ts';
import { API, FLOATS, PACKAGE, pause, shell, until, type Phone } from './harness.ts';

const video = (name: string) => readFileSync(new URL(`../fixtures/media/${name}.webm`, import.meta.url));
const videos: Record<string, Buffer> = { '/wide.webm': video('wide'), '/tall.webm': video('tall') };

/** Answers for the videos, with the parts of the file the engine asks for. */
export function media({ url, headers }: Request): Answer | undefined {
  const file = videos[url.pathname];
  if (!file) return undefined;
  const [, from = '0', to = ''] = /bytes=(\d+)-(\d*)/.exec(headers.range ?? '') ?? [];
  const start = Number(from);
  const end = to ? Number(to) : file.length - 1;
  return {
    status: headers.range ? 206 : 200,
    headers: { 'content-type': 'video/webm', 'accept-ranges': 'bytes', ...(headers.range && { 'content-range': `bytes ${start}-${end}/${file.length}` }) },
    body: file.subarray(start, end + 1),
  };
}

/**
 * The page of one video. In its address: `shape` is wide or tall, `loop` plays it for ever,
 * `next` is the video after it, `gap` lets it come with a page of its own after so many seconds
 * without any video, `times` how often it plays before that, `asks` the seconds until it
 * asks whether somebody is there, `late` the seconds until it starts, `muted` lets it play without
 * sound, and `fill` stretches the picture in full screen, so that its shape leaves no bars.
 */
export function player(request: Request): Answer | undefined {
  const { url } = request;
  const file = media(request);
  if (file) return file;
  if (!url.pathname.startsWith('/watch')) return undefined;
  const set = url.searchParams;
  return html(
    `<div id="player"><video id="v" src="/${set.get('shape') ?? 'wide'}.webm" playsinline ${set.has('loop') ? 'loop' : ''}></video></div>
    <h1>${set.get('v')}</h1>
    <button id="play">Play</button> <button id="full">Full screen</button>
    <p id="asked"></p>
    <p><a id="channel" href="/@channel">A channel</a></p>
    <p><a id="related" href="/watch?v=related&loop">A related video</a></p>
    <div id="more" style="height: 150vh"></div>
    <script>
      const video = document.querySelector('#v');
      const set = new URLSearchParams(location.search);
      const seen = [];
      const stop = (why) => { seen.push(why); video.pause(); };
      // Seconds played in all, over the end of a video that starts again.
      let played = 0, before = 0;
      // The longest time in which nothing went on, in seconds.
      let gap = 0, heard = 0;
      video.addEventListener('timeupdate', () => {
        const now = performance.now();
        if (heard) gap = Math.max(gap, (now - heard) / 1000);
        heard = now;
        const step = video.currentTime - before;
        if (step > 0 && step < 3) played += step;
        before = video.currentTime;
      });
      document.addEventListener('visibilitychange', () => { if (document.hidden) stop('hidden'); });
      addEventListener('blur', () => stop('blur'));
      addEventListener('pagehide', () => stop('pagehide'));
      document.querySelector('#play').onclick = () => video.play();

      // YouTube counts these as a sign that somebody is there. Without one it asks and stops.
      let signs = 0;
      let asking = set.has('asks') && setTimeout(() => { document.querySelector('#asked').textContent = 'Continue watching?'; stop('asked'); }, set.get('asks') * 1000);
      for (const kind of ['keydown', 'keyup', 'mousedown', 'mouseup', 'touchstart', 'touchend']) {
        document.addEventListener(kind, () => { signs++; clearTimeout(asking); });
      }

      // The next video, as YouTube's page does it: in the same page, and from a call for a new frame.
      const next = (id) => {
        if (!set.has('gap')) return requestAnimationFrame(() => go(id));
        video.remove();
        setTimeout(() => (location.href = '/watch?v=' + id), set.get('gap') * 1000);
      };
      const go = (id) => {
        set.set('v', id);
        // Numbers count down to 1, words go on to the last one.
        if (Number(id) > 1) set.set('next', id - 1); else if (id !== 'last' && !Number(id)) set.set('next', 'last'); else set.delete('next');
        history.pushState(null, '', '/watch?' + set);
        begin();
      };
      function begin() {
        document.querySelector('h1').textContent = set.get('v');
        navigator.mediaSession.metadata = new MediaMetadata({ title: 'Video ' + set.get('v'), artist: 'A channel' });
        navigator.mediaSession.setActionHandler('nexttrack', set.has('next') ? () => next(set.get('next')) : null);
        video.src = '/' + (set.get('shape') ?? 'wide') + '.webm?' + set.get('v');
        video.muted = set.has('muted');
        const start = () => video.play().catch((error) => seen.push(String(error)));
        if (set.has('late')) setTimeout(start, set.get('late') * 1000); else start();
      }
      let round = 0;
      video.addEventListener('ended', () => {
        if (++round < (set.get('times') ?? 1)) { video.play(); return; }
        round = 0;
        if (set.has('next')) next(set.get('next'));
      });

      document.querySelector('#full').onclick = () => document.querySelector('#player').requestFullscreen();

      // What reached the page of the fingers, for finding out why something did not work.
      const touched = [];
      let touches = 0;
      for (const kind of ['touchstart', 'touchend', 'touchcancel']) addEventListener(kind, ({ changedTouches }) => touched.push(kind.slice(5) + ' ' + Math.round(changedTouches[0]?.clientY)), true);
      addEventListener('touchmove', () => { touches += 1; }, true);

      // YouTube's own movements on the video: up fills the display, down leaves it again.
      let from = 0;
      const box = document.querySelector('#player');
      box.addEventListener('touchstart', ({ touches }) => { from = touches[0].clientY; });
      box.addEventListener('touchend', ({ changedTouches }) => {
        const up = from - changedTouches[0].clientY;
        if (up > 100 && !document.fullscreenElement) box.requestFullscreen();
        if (up < -100 && document.fullscreenElement) document.exitFullscreen();
      });

      // YouTube's page announces every move, and follows it in place if nobody objects.
      addEventListener('click', (event) => {
        const link = event.target.closest('a[href]');
        if (!link) return;
        event.preventDefault();
        dispatchEvent(new CustomEvent('navigate', { detail: { href: link.getAttribute('href') } }));
      });
      addEventListener('navigate', ({ detail }) => {
        const url = new URL(detail.href, location);
        for (const name of [...set.keys()]) set.delete(name);
        for (const [name, value] of url.searchParams) set.append(name, value);
        history.pushState(null, '', url.pathname + url.search);
        begin();
      });
      begin();
      // YouTube's data for the page says where the chapters are.
      if (set.has('chapters')) JSON.parse(JSON.stringify({ playerOverlays: { playerOverlayRenderer: { decoratedPlayerBarRenderer: { decoratedPlayerBarRenderer: { playerBar: { multiMarkersPlayerBarRenderer: { markersMap: [{ key: 'DESCRIPTION_CHAPTERS', value: { chapters: set.get('chapters').split(',').map((start) => ({ chapterRenderer: { timeRangeStartMillis: start * 1000 } })) } }] } } } } } } }));
    </script>`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { margin: 0; font: 16px sans-serif; }
      #player { position: sticky; top: 0; z-index: 1; }
      video { display: block; width: 100%; max-height: 60vh; background: #00a040; }
      :fullscreen video { height: 100%; max-height: none; background: black; ${set.has('fill') ? 'object-fit: fill;' : ''} }
    </style>`,
  );
}

/** How the video is doing. */
export interface Playing {
  at: number;
  played: number;
  paused: boolean;
  video: string;
  seen: string[];
}

export const PLAYING = `({ at: video.currentTime, played, paused: video.paused, video: document.querySelector('h1').textContent, seen })`;

/** The player, and an empty page for everything else. */
export const site = (request: Request): Answer => player(request) ?? html('<h1>Start</h1>');

export const playing = (phone: Phone): Promise<Playing> => phone.video.evaluate<Playing>(PLAYING);

/** Opens a video the way YouTube's page does when one is tapped, and waits until it plays. */
export async function watch(phone: Phone, address: string): Promise<void> {
  await phone.page.evaluate(`void dispatchEvent(new CustomEvent('navigate', { detail: { href: ${JSON.stringify(address)} } }))`);
  await until(async () => {
    const now = await playing(phone);
    return now.played > 0.5 || Promise.reject(new Error(JSON.stringify(now)));
  }, 'the video to play', 20_000);
}

/** Leaves only the sound when the app is left, as on a phone without floating windows. */
export async function onlySound(phone: Phone): Promise<void> {
  if (FLOATS) await phone.turn('Floating window');
}

/** How many seconds of the video go by in five. */
export async function progress(phone: Phone): Promise<number> {
  const { played } = await playing(phone);
  await pause(5000);
  return (await playing(phone)).played - played;
}

/** A button for the sound, on the lock screen or on headphones. */
export async function press(phone: Phone, button: 'Play' | 'Pause' | 'Next'): Promise<void> {
  if (API >= 28) {
    // Android gives headphones to whoever made the last sound, and takes a moment to notice.
    await until(async () => (await shell(`dumpsys media_session | grep -i 'media button session is'`)).includes(PACKAGE), 'the headphones to belong to SwayDown');
    // The way a real button takes. A key made up by a test goes to the window in front instead, and
    // with the display dark there is none.
    await shell(`cmd media_session dispatch ${button.toLowerCase()}`);
    return;
  }
  // Android 8 has rules of its own for headphones. There it is the button in the notification.
  await until(async () => {
    await shell('input keyevent KEYCODE_WAKEUP; cmd statusbar expand-notifications');
    await pause(700);
    return phone.tapText(button === 'Next' ? 'Seek to next item' : button, 2000).then(() => true);
  }, `the button ${button}`, 15_000);
}
