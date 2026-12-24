// YouTube's custom feeds on a phone. YouTube has them only on its page for computers. That page's home fits a
// narrow display by itself, so SwayDown leads there: with a button among the chips on the phone page's home,
// and with a way back in the place of the other page's bar. Whatever is opened there, opens on the phone's pages.

import { watchPath } from '../../../core/src/youtube-url.ts';
import { ownButton } from './own-button.ts';

/** YouTube's page for computers, for this once. */
export const FEEDS = 'https://www.youtube.com/?app=desktop';
const PHONE = 'https://m.youtube.com';
/** How long to let YouTube finish building before looking again. */
const SETTLE = 200;
const SVG = 'http://www.w3.org/2000/svg';

const CHIP = `
  :host { display: inline-block; margin-inline-end: 12px; padding-block: 8px; vertical-align: top; }
  button {
    display: flex; align-items: center; height: 32px; padding: 0 12px; border: 0; border-radius: 8px; font: inherit; white-space: nowrap;
    color: inherit; background: color-mix(in srgb, currentColor 6%, transparent);
  }
  button:active { background: color-mix(in srgb, currentColor 16%, transparent); }
  svg { display: none; }
`;

/** On the phone page's home. */
export function feedsButton(open: () => void): void {
  const { element, button } = ownButton(CHIP, 'Custom feeds', open);
  button.title = button.ariaLabel = 'Custom feeds';
  let settling = 0;
  const place = () => {
    settling = 0;
    const first = location.pathname === '/' ? document.querySelector('ytm-feed-filter-chip-bar-renderer .chip-bar-contents > ytm-chip-cloud-chip-renderer') : null;
    if (!first) return element.remove();
    if (first.nextElementSibling === element) return;
    element.style.font = getComputedStyle(first.querySelector('.chip-text') ?? first).font;
    first.after(element);
  };
  new MutationObserver(() => (settling ||= window.setTimeout(place, SETTLE))).observe(document, { childList: true, subtree: true });
}

const PAGE = `
  /* SwayDown's way back is in the place of what YouTube has there. */
  ytd-masthead #container.ytd-masthead, tp-yt-app-drawer#guide, ytd-mini-guide-renderer { visibility: hidden !important; }
  sway-feeds { position: fixed; inset: 0 0 auto; z-index: 2100; display: flex; align-items: center; height: 56px; color: var(--sway-text, light-dark(#0f0f0f, #f1f1f1)); font: 500 18px/24px Roboto, system-ui, sans-serif; }
  sway-feeds button { display: grid; place-items: center; width: 56px; height: 56px; padding: 0; border: 0; color: inherit; background: none; }
  sway-feeds svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
`;

/** On the page for computers: `open` is for addresses of the phone's pages. */
export function feedsPage(open: (address: string) => void): void {
  const bar = document.createElement('sway-feeds');
  const back = document.createElement('button');
  back.type = 'button';
  back.ariaLabel = 'Back';
  const arrow = document.createElementNS(SVG, 'svg');
  arrow.setAttribute('viewBox', '0 0 24 24');
  arrow.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(SVG, 'path');
  line.setAttribute('d', 'M20 12H4m7-7-7 7 7 7');
  arrow.append(line);
  back.append(arrow);
  back.addEventListener('click', () => (history.length > 1 ? history.back() : location.replace(`${PHONE}/`)));
  bar.append(back, 'Custom feeds');
  const style = Object.assign(document.createElement('style'), { textContent: PAGE });
  document.addEventListener('DOMContentLoaded', () => {
    document.head.append(style);
    document.body.append(bar);
  });

  // Before YouTube's own page hears of it.
  addEventListener(
    'click',
    (event) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      const target = link && URL.parse(link.href, location.href);
      if (!target || target.origin !== location.origin || target.pathname === '/redirect') return;
      if (target.pathname + target.search === location.pathname + location.search) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      open(watchPath(target.href) ?? PHONE + target.pathname + target.search);
    },
    true,
  );
}
