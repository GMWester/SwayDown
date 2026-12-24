// The theme on YouTube's pages: style rules that are there before YouTube's own, and in the pages that are open
// as soon as somebody picks another one.

import { Appearance, type Site } from '../../../packages/core/src/appearance.ts';
import { repairSettings } from '../../../packages/core/src/settings.ts';
import type { Look } from '../../../packages/core/src/themes.ts';
import browser, { type Registered } from './browser.ts';
import { EXCLUDE_MATCHES, MATCHES } from './where.ts';

/** YouTube's names for its colours are the same on both of its sites. The desktop's style sheet has both themes in it. */
const DESKTOP = 'https://www.youtube.com/';

export class PhoneAppearance {
  readonly #appearance: Appearance;
  #look: Look = repairSettings(null).look;
  #css: string | null = null;
  #registered: Registered | null = null;

  static async open(): Promise<PhoneAppearance> {
    const { colorNames = {} } = await browser.storage.local.get('colorNames').catch(() => ({}) as { colorNames?: Record<string, Site> });
    return new PhoneAppearance(colorNames);
  }

  private constructor(known: Record<string, Site>) {
    this.#appearance = new Appearance({
      known,
      save: (colorNames) => void browser.storage.local.set({ colorNames }),
      look: () => this.#look,
      // Nothing about any account goes along.
      fetch: async (url) => {
        const answer = await fetch(url, { credentials: 'omit' });
        return answer.ok ? answer.text() : '';
      },
    });
  }

  get look(): Look {
    return this.#look;
  }

  /** The colours for what is not a page of YouTube's, and whether they are dark. Null leaves everything as the phone has it. */
  get own(): { dark: boolean; colors: Record<string, string> } | null {
    const { palette, own } = this.#appearance;
    return palette && own ? { dark: palette.dark, colors: own } : null;
  }

  /** Puts a look on YouTube: on what opens from now on, and on what is open. */
  async use(wanted: unknown): Promise<void> {
    this.#look = repairSettings({ look: wanted }).look;
    await this.#wear();
  }

  /** Learns what YouTube calls its colours now, from its desktop page. */
  async learn(page: string): Promise<void> {
    if (this.#look.theme === 'youtube') return;
    const sheets = [...page.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(([, address]) => new URL(address!.replaceAll('&amp;', '&'), DESKTOP).href);
    if (await this.#appearance.learn(DESKTOP, sheets)) await this.#wear();
  }

  async #wear(): Promise<void> {
    const css = this.#appearance.forPage(DESKTOP)?.css ?? null;
    if (css === this.#css) return;
    const [before, registered] = [this.#css, this.#registered];
    this.#css = css;
    this.#registered = css === null ? null : await browser.contentScripts.register({ css: [{ code: css }], matches: MATCHES, excludeMatches: EXCLUDE_MATCHES, runAt: 'document_start', allFrames: true });
    await registered?.unregister();
    const open = await browser.tabs.query({ url: MATCHES });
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
