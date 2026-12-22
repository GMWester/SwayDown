// The Download button under a video, and what happens to YouTube's own.

import { downloadable, ownButton } from './own-button.ts';

/** The row under the video. The button goes beside YouTube's own buttons, not among them: YouTube
    measures that group and hides whatever does not fit. */
const ROW = 'ytd-watch-metadata #actions';
const THEIR_BUTTONS = 'ytd-download-button-renderer, .ytDownloadButtonViewModelHost, ytd-download-playlist-button-renderer';
const THEIR_MENU_ITEM = 'ytd-menu-service-item-download-renderer';
/** How long to let YouTube finish building before looking again. */
const SETTLE = 200;

const CSS = `
  /* Takes no height of its own: YouTube's buttons stand out below their row, and this one has to stay level with them. */
  :host { display: block; flex: none; align-self: flex-start; height: 0; margin-left: 8px; }
  button {
    display: flex; align-items: center; gap: 6px; height: var(--height, 36px); padding: 0 16px 0 12px; border: 0; border-radius: 99px;
    font: 500 14px/1 Roboto, Arial, sans-serif; white-space: nowrap; cursor: pointer;
    color: var(--yt-sys-color-baseline--text-primary, var(--yt-spec-text-primary, currentColor));
    background: color-mix(in srgb, currentColor 9%, transparent);
  }
  button:hover { background: color-mix(in srgb, currentColor 18%, transparent); }
  button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
  svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 78; stroke-linecap: round; stroke-linejoin: round; }
`;

export interface PagePart {
  on(): void;
  off(): void;
}

export function watchButton(download: (address: string) => void): PagePart {
  const { element } = ownButton(CSS, 'Download', () => download(location.href));
  const hideTheirs = new CSSStyleSheet();
  hideTheirs.replaceSync(`${ROW}:has(sway-button) :is(${THEIR_BUTTONS}) { display: none !important; }`);

  // As tall as YouTube's own buttons, which it changes now and then, and which it only styles once
  // they are there.
  let neighbour: HTMLElement | null = null;
  const sizes = new ResizeObserver(() => {
    if (neighbour?.offsetHeight) element.style.setProperty('--height', `${neighbour.offsetHeight}px`);
  });
  let settling = 0;
  const place = () => {
    settling = 0;
    const row = document.querySelector(ROW);
    if (!row) return;
    if (element.parentElement !== row) row.append(element);
    const beside = row.querySelector('button');
    if (beside === neighbour) return;
    neighbour = beside;
    sizes.disconnect();
    if (beside) sizes.observe(beside);
  };
  // YouTube builds its page bit by bit, and rebuilds parts of it whenever it likes.
  const watcher = new MutationObserver(() => (settling ||= window.setTimeout(place, SETTLE)));

  /** The video whose menu was opened last. The menu itself does not say what it belongs to. */
  let menuFor: string | null = null;
  const click = (event: MouseEvent) => {
    const { target } = event;
    if (!(target instanceof Element)) return;
    const theirs = target.closest(`${THEIR_BUTTONS}, ${THEIR_MENU_ITEM}`);
    if (!theirs) {
      if (target.closest('button, yt-icon-button') && !target.closest('ytd-popup-container')) menuFor = videoBeside(target);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.isTrusted) download((theirs.matches(THEIR_MENU_ITEM) && menuFor) || location.href);
  };

  return {
    on() {
      place();
      watcher.observe(document.documentElement, { childList: true, subtree: true });
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, hideTheirs];
      // On the window and first, so that YouTube never hears of it.
      addEventListener('click', click, true);
    },
    off() {
      watcher.disconnect();
      sizes.disconnect();
      neighbour = null;
      clearTimeout(settling);
      settling = 0;
      element.remove();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== hideTheirs);
      removeEventListener('click', click, true);
    },
  };
}

/** The one video shown in the box around a menu button, or null for the video being watched. */
function videoBeside(button: Element): string | null {
  if (button.closest('ytd-watch-metadata')) return null;
  for (let box = button.parentElement, steps = 0; box && box !== document.body && steps < 10; box = box.parentElement, steps += 1) {
    const videos = new Set([...box.querySelectorAll('a[href]')].map(downloadable).filter((address) => address !== null).map(withoutTime));
    if (videos.size === 1) return [...videos][0]!;
    if (videos.size > 1) return null;
  }
  return null;
}

/** A video's picture and its title can link to it in slightly different ways. */
function withoutTime(address: string): string {
  const url = new URL(address);
  for (const extra of ['t', 'pp', 'index', 'start_radio']) url.searchParams.delete(extra);
  return url.href;
}
