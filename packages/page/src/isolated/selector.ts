// Names a thing on YouTube's page so that it can be found again tomorrow: by YouTube's own words
// for it and by where it leads, never by its position or by anything made up for one visit.

import { parseYouTubeUrl } from '../../../core/src/youtube-url.ts';

/** Marks that come and go while a page is used. */
const PASSING = /(^|-)(active|animating|collapsed|disabled|dragging|dismissed|expanded|fixed|focused|hidden|hover|hovered|loading|opened|playing|pressed|selected|visible|empty)$/;

export function selectorFor(element: Element): string {
  const name = nameOf(element);
  if (!name) {
    // A plain part, such as a heading. It goes by the nearest thing that has a name.
    let around = element.parentElement;
    while (around && !nameOf(around)) around = around.parentElement;
    const tag = element.localName;
    return around && around !== document.body ? `${selectorFor(around)} ${tag}` : tag;
  }

  let best = name;
  const sharpen = (tried: string) => {
    if (count(tried) < count(best) && element.matches(tried)) best = tried;
  };
  for (const mark of marks(element)) if (count(best) > 1) sharpen(best + mark);
  for (let around = element.parentElement; around && around !== document.body && count(best) > 1; around = around.parentElement) {
    const place = nameOf(around);
    if (place) sharpen(`${place} ${best}`);
  }
  return best;
}

export function count(selector: string): number {
  return document.querySelectorAll(selector).length;
}

/** What YouTube calls it, if it calls it anything. */
function nameOf(element: Element): string | null {
  const { localName, id, classList } = element;
  const tag = localName.includes('-') ? localName : '';
  // Numbers in an id mean it was made up on the spot.
  const mark = /^[a-z][a-z-]{1,40}$/i.test(id) ? `#${id}` : '';
  if (tag || mark) return (tag || localName) + mark;
  const word = [...classList].find((one) => /^yt[a-z]?[A-Z][A-Za-z]{5,}$/.test(one));
  return word ? `.${word}` : null;
}

/** What tells it apart from others with the same name, the most telling first. */
function* marks(element: Element): Generator<string> {
  const flags = [...element.attributes].filter(({ name, value }) => value === '' && /^[a-z][a-z-]+$/.test(name) && !PASSING.test(name));
  const telling = ({ name }: Attr) => (name.startsWith('is-') ? 0 : 1);
  for (const { name } of flags.sort((a, b) => telling(a) - telling(b))) yield `[${name}]`;

  // Another video is there tomorrow, with another title.
  const links = [...element.querySelectorAll<HTMLAnchorElement>('a[href]'), ...(element instanceof HTMLAnchorElement ? [element] : [])];
  if (links.some((link) => ['video', 'playlist'].includes(parseYouTubeUrl(link.href)?.kind ?? ''))) return;
  const inside = (part: Element) => (part === element ? '' : part.parentElement === element ? '> ' : ' ').trimStart();
  const mark = (part: Element, name: string, value: string) =>
    part === element ? `[${name}="${value}"]` : `:has(${inside(part)}${part.localName}[${name}="${value}"])`;

  // Where it leads says more than what it is called, which depends on the language.
  for (const link of links) {
    const href = link.getAttribute('href')!;
    if (/^\/[\w@./-]*$/.test(href)) yield mark(link, 'href', href);
  }
  for (const part of [element, ...element.querySelectorAll('a, button')]) {
    for (const name of ['title', 'aria-label']) {
      const value = part.getAttribute(name);
      if (value && /^[^"\\#\n]{1,60}$/.test(value)) yield mark(part, name, value);
    }
  }
}
