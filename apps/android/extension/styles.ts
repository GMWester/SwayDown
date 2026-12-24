// Style rules that are in every page of YouTube's from its beginning, and can be changed while it is open.

import browser, { type Registered } from './browser.ts';
import { EXCLUDE_MATCHES } from './where.ts';

export class Styles {
  readonly #matches: string[];
  #css: string | null = null;
  #registered: Registered | null = null;

  constructor(matches: string[]) {
    this.#matches = matches;
  }

  async set(css: string | null): Promise<void> {
    if (css === this.#css) return;
    const [before, registered] = [this.#css, this.#registered];
    this.#css = css;
    this.#registered =
      css === null ? null : await browser.contentScripts.register({ css: [{ code: css }], matches: this.#matches, excludeMatches: EXCLUDE_MATCHES, runAt: 'document_start', allFrames: true });
    await registered?.unregister();
    const open = await browser.tabs.query({ url: this.#matches });
    await Promise.allSettled(
      open
        .filter(({ url = '' }) => !EXCLUDE_MATCHES.some((one) => url.startsWith(one.slice(0, -1))))
        .map(async ({ id }) => {
          // The new rules go on before the old ones come off, so nothing flashes in between.
          if (css !== null) await browser.tabs.insertCSS(id, { code: css, allFrames: true, runAt: 'document_start' });
          if (before !== null) await browser.tabs.removeCSS(id, { code: before, allFrames: true });
        }),
    );
  }
}
