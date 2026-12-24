// Once a day SwayDown looks at YouTube's page for computers: whether this account has custom feeds, and what
// YouTube calls its colours now. The phone's pages tell neither. Without a theme and without somebody signed
// in there is nothing to look for.

import browser from './browser.ts';
import type { PhoneAppearance } from './appearance.ts';

const PAGE = 'https://www.youtube.com/?app=desktop';
/** The chip somebody with custom feeds makes another one with. */
const SIGN = 'ATTRIBUTE_FILTER_TYPE_CUSTOM_FEED';
const A_DAY = 24 * 3600_000;

interface Looked {
  at: number;
  signedIn: boolean;
  /** Whether custom feeds were asked for, and whether the account has any. */
  asked: boolean;
  feeds: boolean;
}

export class Daily {
  readonly #appearance: PhoneAppearance;
  #looked: Looked;
  #looking = false;

  static async open(appearance: PhoneAppearance): Promise<Daily> {
    const { looked } = await browser.storage.local.get('looked').catch((): Record<string, unknown> => ({}));
    return new Daily(appearance, { at: 0, signedIn: false, asked: false, feeds: false, ...(looked as Partial<Looked> | undefined) });
  }

  private constructor(appearance: PhoneAppearance, looked: Looked) {
    this.#appearance = appearance;
    this.#looked = looked;
  }

  get feeds(): boolean {
    return this.#looked.feeds;
  }

  /** Looks if it is time to. True when it is another answer than before. */
  async look(wantsFeeds: boolean): Promise<boolean> {
    if (this.#looking) return false;
    this.#looking = true;
    try {
      const signedIn = (await browser.cookies.getAll({ url: PAGE })).some(({ name }) => name === 'LOGIN_INFO');
      const { at, signedIn: before, asked, feeds } = this.#looked;
      const asksForFeeds = signedIn && wantsFeeds;
      if (Date.now() - at < A_DAY && signedIn === before && (asked || !asksForFeeds)) return false;
      let there = false;
      if (asksForFeeds || this.#appearance.look.theme !== 'youtube') {
        const answer = await fetch(PAGE, { credentials: asksForFeeds ? 'include' : 'omit' });
        if (!answer.ok) return false;
        const page = await answer.text();
        there = asksForFeeds && page.includes(SIGN);
        await this.#appearance.learn(page);
      }
      this.#looked = { at: Date.now(), signedIn, asked: asksForFeeds, feeds: there };
      await browser.storage.local.set({ looked: this.#looked });
      return there !== feeds;
    } catch {
      // Without internet, for example. The next time will do.
      return false;
    } finally {
      this.#looking = false;
    }
  }
}
