// What somebody pointed at and never wants to see again. Written the way uBlock Origin writes it.

import browser from './browser.ts';
import { Styles } from './styles.ts';

const RULE = /^((?:[a-z]+\.)+youtube\.com)##(.+)$/;

export class Hidden {
  readonly #styles = new Map<string, Styles>();
  #rules: string[];

  static async open(): Promise<Hidden> {
    const { hidden } = await browser.storage.local.get('hidden').catch((): Record<string, unknown> => ({}));
    return new Hidden(Array.isArray(hidden) ? hidden.filter((rule) => typeof rule === 'string' && RULE.test(rule)) : []);
  }

  private constructor(rules: string[]) {
    this.#rules = rules;
  }

  get rules(): string[] {
    return this.#rules;
  }

  async hide(rule: string): Promise<void> {
    if (!RULE.test(rule) || this.#rules.includes(rule)) return;
    await this.#keep([...this.#rules, rule]);
  }

  async show(rule: string): Promise<void> {
    await this.#keep(this.#rules.filter((one) => one !== rule));
  }

  /** Hides all of it, in every page. */
  async use(): Promise<void> {
    const sites = new Map<string, string[]>([...this.#styles.keys()].map((host) => [host, []]));
    for (const rule of this.#rules) {
      const [, host, selector] = RULE.exec(rule)!;
      sites.set(host!, [...(sites.get(host!) ?? []), selector!]);
    }
    for (const [host, selectors] of sites) {
      if (!this.#styles.has(host)) this.#styles.set(host, new Styles('hidden', [`https://${host}/*`]));
      // Each for itself: one that the engine does not understand takes no other along.
      await this.#styles.get(host)!.set(selectors.length ? selectors.map((selector) => `${selector} { display: none !important; }`).join('\n') : null);
    }
  }

  /** For a page that comes back and may have missed a change. */
  async again(): Promise<void> {
    for (const styles of this.#styles.values()) await styles.again();
  }

  async #keep(rules: string[]): Promise<void> {
    this.#rules = rules;
    await browser.storage.local.set({ hidden: rules });
    await this.use();
  }
}
