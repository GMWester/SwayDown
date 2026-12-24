// Style rules that are in every page of YouTube's from its beginning, and can be changed while it is open.
//
// The engine has a way of its own for rules at a page's beginning and another one for pages that are open, but
// cannot take off with the one what has come with the other. So a script brings them, which is the same for both.

import browser, { type Registered } from './browser.ts';
import { EXCLUDE_MATCHES } from './where.ts';

/** Runs beside a page. Puts rules into it, in the place of those it had under that name. */
function put(id: string, css: string | null): void {
  const before = document.getElementById(id);
  if (css === null) return before?.remove();
  const style = before ?? document.createElement('style');
  style.textContent = css;
  if (before) return;
  style.id = id;
  // At a page's beginning there is nothing else yet to put it into.
  document.documentElement.append(style);
}

export class Styles {
  readonly #id: string;
  readonly #matches: string[];
  /** What is on the pages, and what is to be. */
  #css: string | null = null;
  #wanted: string | null = null;
  #registered: Registered | null = null;
  #changing: Promise<void> | null = null;

  constructor(name: string, matches: string[]) {
    this.#id = `sway-${name}`;
    this.#matches = matches;
  }

  /** Whoever drags a colour asks for many after one another. One is put on at a time, and of the others the last. */
  set(css: string | null): Promise<void> {
    this.#wanted = css;
    return (this.#changing ??= this.#change().finally(() => (this.#changing = null)));
  }

  /** For a page that the engine had kept for going back to, and that has missed what was changed meanwhile. */
  async again(): Promise<void> {
    await this.#changing;
    await this.#putOnOpenPages(this.#css);
  }

  async #change(): Promise<void> {
    while (this.#wanted !== this.#css) {
      const css = this.#wanted;
      const registered = this.#registered;
      this.#registered =
        css === null
          ? null
          : await browser.contentScripts.register({ js: [{ code: this.#code(css) }], matches: this.#matches, excludeMatches: EXCLUDE_MATCHES, runAt: 'document_start', allFrames: true });
      this.#css = css;
      await registered?.unregister();
      await this.#putOnOpenPages(css);
    }
  }

  async #putOnOpenPages(css: string | null): Promise<void> {
    const open = await browser.tabs.query({ url: this.#matches });
    await Promise.allSettled(
      open
        .filter(({ url = '' }) => !EXCLUDE_MATCHES.some((one) => url.startsWith(one.slice(0, -1))))
        .map(({ id }) => browser.tabs.executeScript(id, { code: this.#code(css), allFrames: true, runAt: 'document_start' })),
    );
  }

  #code(css: string | null): string {
    return `(${put})(${JSON.stringify(this.#id)}, ${JSON.stringify(css)});`;
  }
}
