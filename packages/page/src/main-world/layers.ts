// For phones, where a video has a page of its own that lies above the others. Whatever belongs to the
// other page is handed over instead of being opened here.

import { isYouTubeHost, watchPath } from '../../../core/src/youtube-url.ts';
import { hear, tell } from '../across.ts';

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
