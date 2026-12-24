// Puts a theme on one of YouTube's pages, and keeps YouTube's own light switch in step with it.

import type { PageColors } from '../../../core/src/appearance.ts';

/** `insert` adds style rules that outrank the page's own, and returns what takes them away again. */
export function pageColors(insert: (css: string) => () => void): (colors: PageColors | null) => void {
  let now: PageColors | null = null;
  let remove: (() => void) | null = null;
  /** What YouTube itself last wanted, to go back to. */
  let theirs: boolean | null = null;

  const agree = () => {
    const page = document.documentElement;
    if (!page) return;
    theirs ??= page.hasAttribute('dark');
    const wanted = now ? now.dark : theirs;
    if (page.hasAttribute('dark') !== wanted) page.toggleAttribute('dark', wanted);
    // Changes made here are not YouTube's wishes.
    watcher.takeRecords();
  };
  const watcher = new MutationObserver(() => {
    theirs = document.documentElement.hasAttribute('dark');
    agree();
  });
  const watch = () => {
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
    agree();
  };
  // This runs before there is anything on the page at all.
  if (document.documentElement) watch();
  else {
    const start = new MutationObserver(() => {
      if (!document.documentElement) return;
      start.disconnect();
      watch();
    });
    start.observe(document, { childList: true });
  }

  return (colors) => {
    now = colors;
    const before = remove;
    // The new rules go on before the old ones come off, so nothing flashes in between.
    remove = colors ? insert(colors.css) : null;
    before?.();
    agree();
  };
}
