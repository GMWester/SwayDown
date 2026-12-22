// Decides what gets blocked on YouTube, using uBlock Origin's lists.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE_VERSION, FiltersEngine, Request } from '@ghostery/adblocker';
import type { Settings } from '../../../../../packages/core/src/settings.ts';
import { isSwayPage } from '../navigation.ts';
import type { BuildEngine } from './build-engine.ts';
import { FILTER_LISTS, type ListStore } from './lists.ts';

export interface BlockRequest {
  url: string;
  /** The engine's word for what is being loaded, such as "script" or "image". */
  type: string;
  /** The page that asks for it. */
  page: string;
}

export type Decision = { action: 'allow' } | { action: 'block' } | { action: 'redirect'; url: string };

export interface BlockerOptions {
  lists: ListStore;
  /** Where the finished engine is kept between runs. */
  folder: string;
  /** A folder with an engine that came with the app, if there is one. */
  prebuilt?: string;
  fixes: string;
  build: BuildEngine;
}

type Options = Settings['blocking'];

const ALLOW: Decision = { action: 'allow' };
const NOTHING = { scripts: '', css: '' };

export class Blocker {
  readonly #options: BlockerOptions;
  readonly #listeners = new Set<(count: number) => void>();
  #engine: FiltersEngine | null = null;
  #settings: Options | null = null;
  #blocked = 0;
  #busy: Promise<unknown> = Promise.resolve();

  constructor(options: BlockerOptions) {
    this.#options = options;
  }

  /** Gets ready to block. Quick, unless the lists or rules changed since last time. */
  start(settings: Options): Promise<void> {
    return this.apply(settings);
  }

  /** Changes what is blocked. Until the new rules are ready the old ones stay in force. */
  apply(settings: Options): Promise<void> {
    this.#settings = settings;
    const turn = this.#busy.then(async () => {
      if (settings === this.#settings) this.#engine = settings.enabled ? await this.#prepare(settings) : null;
    });
    this.#busy = turn.catch(() => {});
    return turn;
  }

  /** Fetches lists that are due, or all lists in use, and puts them to work. */
  async refresh(force = false): Promise<{ updated: string[]; failed: string[] }> {
    if (!this.#settings) return { updated: [], failed: [] };
    const result = await this.#options.lists.refresh(listsInUse(this.#settings), force);
    if (result.updated.length && this.#settings.enabled) await this.apply({ ...this.#settings });
    return result;
  }

  decide({ url, type, page }: BlockRequest): Decision {
    if (!this.#engine || type === 'mainFrame' || !isSwayPage(page)) return ALLOW;
    const { match, redirect } = this.#engine.match(
      Request.fromRawDetails({ url, type: type as 'xhr', sourceUrl: page }),
    );
    if (!match && !redirect) return ALLOW;
    this.#blocked += 1;
    for (const listener of this.#listeners) listener(this.#blocked);
    return redirect ? { action: 'redirect', url: redirect.dataUrl } : { action: 'block' };
  }

  /** What has to run in a page before the page's own code does, and what it hides. */
  forPage(url: string): { scripts: string; css: string } {
    if (!this.#engine || !isSwayPage(url)) return NOTHING;
    const { hostname } = new URL(url);
    const { scripts, styles } = this.#engine.getCosmeticsFilters({
      url,
      hostname,
      domain: hostname.split('.').slice(-2).join('.'),
      // uBlock switches its general hiding rules off on YouTube, so only rules that name it count.
      getBaseRules: false,
      getRulesFromDOM: false,
      getExtendedRules: false,
      getInjectionRules: true,
      getRulesFromHostname: true,
    });
    return {
      // Each fix gets a scope of its own: one that fails does not stop the rest, and the page
      // finds none of their helpers.
      scripts: scripts.map((code) => `(()=>{try{${code}\n}catch{}})();`).join('\n'),
      css: styles,
    };
  }

  /** Names of fixes the lists ask for that this version of SwayDown has no code for. */
  missingFixes(url: string): string[] {
    if (!this.#engine) return [];
    const { hostname } = new URL(url);
    const { matches } = this.#engine.matchCosmeticFilters({
      url,
      hostname,
      domain: hostname.split('.').slice(-2).join('.'),
      getInjectionRules: true,
      getRulesFromHostname: true,
    });
    const names = matches.flatMap(({ filter }) => (filter?.isScriptInject() ? [filter.parseScript()?.name ?? '?'] : []));
    return [...new Set(names)].filter((name) => !this.#engine?.resources.getScriptlet(name));
  }

  get blocked(): number {
    return this.#blocked;
  }

  onCount(listener: (count: number) => void): void {
    this.#listeners.add(listener);
  }

  async #prepare(settings: Options): Promise<FiltersEngine> {
    const { lists, folder, prebuilt, fixes, build } = this.#options;
    const name = engineFile(lists, fixes, settings);
    for (const place of [folder, ...(prebuilt ? [prebuilt] : [])]) {
      try {
        return FiltersEngine.deserialize(new Uint8Array(readFileSync(join(place, name))));
      } catch {
        // Not there, or damaged. It can always be made again.
      }
    }
    const texts = await Promise.all(listsInUse(settings).map((id) => lists.load(id)));
    const built = await build({ lists: texts, ownRules: settings.ownRules, fixes });
    const engine = FiltersEngine.deserialize(built);
    try {
      writeFileSync(join(folder, `${name}.next`), built);
      renameSync(join(folder, `${name}.next`), join(folder, name));
      for (const old of readdirSync(folder)) {
        if (/^engine-.*\.bin/.test(old) && old !== name) rmSync(join(folder, old), { force: true });
      }
    } catch {
      // Without a saved copy the next start takes a second longer.
    }
    return engine;
  }
}

export function listsInUse(settings: Pick<Options, 'lists'>): string[] {
  return FILTER_LISTS.filter(({ id, onByDefault }) => settings.lists[id] ?? onByDefault).map(({ id }) => id);
}

/** The name of the finished engine for exactly these lists, rules and fixes. */
export function engineFile(lists: ListStore, fixes: string, settings: Pick<Options, 'lists' | 'ownRules'>): string {
  const parts = [ENGINE_VERSION, fixes, settings.ownRules, ...listsInUse(settings).map((id) => `${id}=${lists.version(id)}`)];
  return `engine-${createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 24)}.bin`;
}
