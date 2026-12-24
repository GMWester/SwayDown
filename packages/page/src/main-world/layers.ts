// For phones, where a video has a page of its own that lies above the others. Whatever belongs to the
// other page is handed over instead of being opened here.

import { chapterFrom, chaptersIn } from '../../../core/src/chapters.ts';
import { isYouTubeHost, watchPath } from '../../../core/src/youtube-url.ts';
import { hear, tell } from '../across.ts';
import { changeData } from './page-data.ts';

/** This is the page with the video, and it stays that: it was opened with one. */
const watches = location.pathname === '/watch';

/** Longer than one tap can take to arrive by two ways. */
const ONE_TAP = 400;
let last = { address: '', at: -Infinity };

/** Hands an address over if it belongs to the other page. */
function handOver(address: string | undefined, from?: Element | null): boolean {
  const target = address === undefined ? null : URL.parse(address, location.href);
  // The second is a link to another site, by way of YouTube's counter.
  if (!target || !isYouTubeHost(target.hostname) || target.pathname === '/redirect') return false;
  // Menus and dialogs change only what follows the #.
  if (target.pathname + target.search === location.pathname + location.search) return false;
  const video = watchPath(target.href);
  if (Boolean(video) === watches) return false;
  const now = performance.now();
  const next = video ?? (target.origin === location.origin ? target.pathname + target.search : target.href);
  if (last.address !== next || now - last.at > ONE_TAP) tell('open', { address: next, picture: video && pictureOf(video, from) });
  last = { address: next, at: now };
  return true;
}

/** The picture the person tapped, for the moment until the video is there. */
function pictureOf(video: string, from?: Element | null): string {
  const id = new URLSearchParams(video.split('?')[1]).get('v')!;
  const shown = [from, document].flatMap((where) => [...(where?.querySelectorAll('img') ?? [])]).find((one) => one.currentSrc.includes(`/${id}/`));
  return shown?.currentSrc ?? `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
}

// YouTube's page announces every move this way. Whoever hears it first can stop it.
addEventListener(
  'navigate',
  (event) => {
    const { href, element } = (event as CustomEvent<{ href?: string; element?: unknown } | null>).detail ?? {};
    if (handOver(href, element instanceof Element ? element : null)) event.stopImmediatePropagation();
  },
  true,
);

// Links nobody inside the page has taken care of.
addEventListener('click', (event) => {
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
  if (!link || event.defaultPrevented || !handOver(link.href, link)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
});

/** How long the page may take to follow its own way of moving. */
const PATIENCE = 500;

// The app has something for this page. Its own way does not load everything anew.
hear<string>('go', (address) => {
  const before = location.href;
  dispatchEvent(new CustomEvent('navigate', { detail: { href: address, params: {}, pushState: true } }));
  setTimeout(() => {
    if (location.href === before && location.pathname + location.search !== address) location.assign(address);
  }, PATIENCE);
});

/** What of YouTube's player is needed here. */
interface Player extends HTMLElement {
  getPlayerState?(): number;
  playVideo?(): void;
}
/** Not begun, and waiting with a picture for a tap. */
const [UNSTARTED, CUED] = [-1, 5];

// A page that is opened as a whole shows a picture and waits for somebody to tap it. Here somebody has
// already done that, on the other page.
if (watches) {
  const asking = setInterval(() => {
    const own = document.querySelector<Player>('#movie_player');
    const state = own?.getPlayerState?.();
    if (state === undefined || state === UNSTARTED) return;
    clearInterval(asking);
    if (state === CUED) own?.playVideo?.();
  }, 100);
  setTimeout(() => clearInterval(asking), 30_000);
}

const player = () => document.querySelector('#player-container-id') ?? document.querySelector('video')?.parentElement;

// Full screen the way YouTube's own button does it. The page listens for the new size.
hear<boolean>('full', async (on) => {
  if (on === Boolean(document.fullscreenElement)) return;
  await (on ? player()?.requestFullscreen({ navigationUI: 'hide' }) : document.exitFullscreen());
  dispatchEvent(new Event('resize'));
});

const picture = () => document.querySelector<HTMLVideoElement>('#movie_player video') ?? document.querySelector('video');

// Two fingers apart: no bars. That takes a little off the edges, but a wide video would lose most of itself
// on an upright display, and a tall one on a wide display. There it stays whole.
let fills = false;
function fill(): void {
  const { videoWidth: width = 0, videoHeight: height = 0 } = picture() ?? {};
  mark('fill', fills && width > 0 && width > height === innerWidth > innerHeight);
}
hear<boolean>('fill', (on) => {
  fills = on;
  fill();
});
addEventListener('resize', fill);
for (const kind of ['loadedmetadata', 'resize', 'fullscreenchange']) document.addEventListener(kind, fill, true);

// Where the chapters of the video begin. They come with the data for its page.
let chapters: number[] = [];
if (watches) changeData((answer) => (chapters = chaptersIn(answer) ?? chapters));

hear<boolean>('chapter', (next) => {
  const video = picture();
  const start = video && chapterFrom(chapters, video.currentTime, next);
  if (start !== undefined && start !== null) video!.currentTime = start;
});

/** What the style sheet goes by. YouTube uses the page's classes itself, so this is beside them. */
const marks = new Set<string>(watches ? ['watch'] : []);

function mark(name: string, on: boolean): void {
  if (marks.has(name) === on) return;
  if (on) marks.add(name);
  else marks.delete(name);
  write();
}

function write(): void {
  if (document.documentElement) document.documentElement.dataset['sway'] = [...marks].join(' ');
}

// This may run before there is anything to write it on.
new MutationObserver((_, me) => {
  me.disconnect();
  write();
}).observe(document, { childList: true });
write();
