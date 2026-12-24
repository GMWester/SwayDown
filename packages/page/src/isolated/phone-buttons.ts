// SwayDown's Download button on YouTube's pages for phones: under a video, beside a Short, and on top of a
// playlist. Beside YouTube's search it leads to everything that was downloaded. Each looks like YouTube's own
// buttons next to it.

import { ownButton } from './own-button.ts';

interface Place {
  /** YouTube's own row of buttons, on the pages where the address begins like this. */
  row: string;
  path: string;
  /** It is not about the page, but leads to all downloads. */
  all?: true;
  css: string;
  put(row: Element, element: HTMLElement): void;
}

const COMMON = `
  /* YouTube's bar on top lets touches through wherever it has no button of its own. */
  :host { pointer-events: auto; }
  button { border: 0; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; font: 500 12px/16px Roboto, Arial, sans-serif; }
  button:focus-visible { outline: 2px solid currentColor; }
  svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 62; stroke-linecap: round; stroke-linejoin: round; }
`;

/** Before the last one, which holds everything else YouTube offers. */
const beforeLast = (row: Element, element: HTMLElement) => {
  const others = [...row.children].filter((one) => one !== element);
  if (others.length > 1) others.at(-1)!.before(element);
  else row.append(element);
};

const PLACES: Place[] = [
  {
    row: '.ytCompactifyVideoActionBarViewModelActionButtons',
    path: '/watch',
    // YouTube's own are 48 wide as well and overlap a little.
    css: `
      :host { display: block; flex: none; width: 48px; height: 48px; margin-right: -7px; color: var(--yt-sys-color-baseline--text-primary, var(--yt-spec-text-primary, currentColor)); }
      button { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 0; border-radius: 50%; background: none; font-size: 0; }
      button:active { background: color-mix(in srgb, currentColor 12%, transparent); }
      /* No room in the row: a line of its own below it. */
      :host([below]) { width: auto; height: auto; margin: 2px 16px 10px; }
      :host([below]) button { display: inline-flex; align-items: center; gap: 6px; width: auto; height: 36px; padding: 0 16px 0 12px; border-radius: 18px; background: color-mix(in srgb, currentColor 9%, transparent); font-size: 14px; }
      :host([below]) svg { width: 20px; height: 20px; }
    `,
    put(row, element) {
      if (!element.hasAttribute('below')) row.prepend(element);
      else if (element.previousElementSibling !== row.parentElement) row.parentElement?.after(element);
    },
  },
  {
    row: '.ytwReelActionBarViewModelHost',
    path: '/shorts/',
    css: `
      :host { display: block; flex: none; width: 56px; margin: 0 0 10px; color: #fff; }
      button { display: grid; justify-items: center; gap: 2px; width: 100%; padding: 4px 0; background: none; text-shadow: 0 1px 4px rgb(0 0 0 / 60%); }
      button:active { opacity: 0.6; }
      svg { width: 28px; height: 28px; filter: drop-shadow(0 1px 3px rgb(0 0 0 / 50%)); }
    `,
    put: beforeLast,
  },
  {
    row: '.ytPageHeaderViewModelFlexibleActions .ytFlexibleActionsViewModelActionRow',
    path: '/playlist',
    css: `
      :host { display: block; flex: none; width: 40px; height: 40px; margin-right: 8px; color: var(--yt-sys-color-baseline--overlay-text-primary, #fff); }
      button { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 0; border-radius: 50%; background: color-mix(in srgb, currentColor 14%, transparent); font-size: 0; }
      button:active { background: color-mix(in srgb, currentColor 28%, transparent); }
    `,
    put: beforeLast,
  },
  {
    row: '.mobile-topbar-header-content:has(> .topbar-button-search-button)',
    path: '/',
    all: true,
    css: `
      :host { display: block; flex: none; width: 48px; height: 48px; margin-left: auto; color: var(--yt-sys-color-baseline--text-primary, var(--yt-spec-text-primary, currentColor)); }
      button { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; padding: 0; border-radius: 50%; background: none; font-size: 0; }
      button:active { background: color-mix(in srgb, currentColor 12%, transparent); }
    `,
    put: (row, element) => {
      const search = row.querySelector('.topbar-button-search-button')!;
      if (search.previousElementSibling !== element) search.before(element);
    },
  },
];

/** How long to let YouTube finish building before looking again. */
const SETTLE = 200;

/** Puts the buttons into YouTube's pages, and again whenever it rebuilds them. */
export function phoneButtons(download: (address: string) => void, showAll: () => void): void {
  const buttons = PLACES.map((place) => {
    const { element, button } = ownButton(COMMON + place.css, place.all ? 'Downloads' : 'Download', () => (place.all ? showAll() : download(location.href)));
    if (place.all) button.title = button.ariaLabel = 'Downloads in SwayDown';
    return { ...place, element };
  });
  let settling = 0;

  const placeAll = () => {
    settling = 0;
    for (const { row: selector, path, element, put } of buttons) {
      // YouTube keeps the pages from before, out of sight.
      const row = location.pathname.startsWith(path) ? [...document.querySelectorAll(selector)].find((one) => one.getClientRects().length > 0) : undefined;
      if (!row) {
        element.remove();
        continue;
      }
      put(row, element);
      // On a narrow phone there may be no room left beside a long word for having subscribed.
      if (path === '/watch' && !element.hasAttribute('below') && element.getBoundingClientRect().left < row.getBoundingClientRect().left - 1) {
        element.setAttribute('below', '');
        put(row, element);
      }
    }
  };
  new MutationObserver(() => (settling ||= window.setTimeout(placeAll, SETTLE))).observe(document, { childList: true, subtree: true });
}
