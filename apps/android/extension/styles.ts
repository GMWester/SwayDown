// Style rules that are in every page of YouTube's from its beginning, and can be changed while it is open.

import browser, { type Registered } from './browser.ts';
import { EXCLUDE_MATCHES } from './where.ts';

export class Styles {
  readonly #matches: string[];
  /** What is on the pages, and what is to be. */
  #css: string | null = null;
  #wanted: string | null = null;
  #registered: Registered | null = null;
  #changing: Promise<void> | null = null;

  constructor(matches: string[]) {
    this.#matches = matches;
  }

  /** Whoever drags a colour asks for many after one another. One is put on at a time, and of the others the last. */
  set(css: string | null): Promise<void> {
    this.#wanted = css;
    return (this.#changing ??= this.#change().finally(() => (this.#changing = null)));
  }

  async #change(): Promise<void> {
    while (this.#wanted !== this.#css) {
      const css = this.#wanted;
      const [before, registered] = [this.#css, this.#registered];
      this.#registered =
        css === null ? null : await browser.contentScripts.register({ css: [{ code: css }], matches: this.#matches, excludeMatches: EXCLUDE_MATCHES, runAt: 'document_start', allFrames: true });
      this.#css = css;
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
}
