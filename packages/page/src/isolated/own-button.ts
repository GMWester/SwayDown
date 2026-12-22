// SwayDown's own button inside YouTube's pages, where the page's styles can't reach it.

import { parseYouTubeUrl } from '../../../core/src/youtube-url.ts';

const SVG = 'http://www.w3.org/2000/svg';
/** The arrow from SwayDown's icon. */
const ARROW = 'M560 214C410 262 344 356 420 452C486 536 566 560 520 786M338 640L516 806L676 624';

export interface OwnButton {
  /** What goes into the page. */
  element: HTMLElement;
  button: HTMLButtonElement;
}

export function ownButton(css: string, text: string, act: () => void): OwnButton {
  const element = document.createElement('sway-button');
  const style = new CSSStyleSheet();
  style.replaceSync(css);
  const root = element.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [style];

  const arrow = document.createElementNS(SVG, 'svg');
  arrow.setAttribute('viewBox', '120 120 784 784');
  arrow.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ARROW);
  arrow.append(path);

  const button = document.createElement('button');
  button.type = 'button';
  button.title = 'Download with SwayDown';
  button.setAttribute('aria-label', 'Download with SwayDown');
  button.append(arrow, text);
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Only a person can press it, not a script on the page.
    if (event.isTrusted) act();
  });
  root.append(button);
  return { element, button };
}

/** The address of the video or playlist a link leads to. */
export function downloadable(link: Element | null): string | null {
  if (!(link instanceof HTMLAnchorElement)) return null;
  const target = parseYouTubeUrl(link.href);
  return target && target.kind !== 'other' ? link.href : null;
}
