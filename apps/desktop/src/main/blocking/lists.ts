// The filter lists: where they come from, and how a good copy is always kept.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { saveJson } from '../settings-store.ts';

export interface FilterList {
  id: string;
  title: string;
  about: string;
  /** Tried in this order. */
  urls: string[];
  onByDefault: boolean;
  refreshHours: number;
}

const from = (path: string) => [
  `https://ublockorigin.github.io/uAssets/${path}`,
  `https://raw.githubusercontent.com/uBlockOrigin/uAssetsCDN/main/${path}`,
];

/** What uBlock Origin uses by default, plus two of its optional lists. */
export const FILTER_LISTS: readonly FilterList[] = [
  { id: 'ublock-filters', title: 'uBlock filters', about: 'Ads, including YouTube video ads', urls: from('filters/filters.min.txt'), onByDefault: true, refreshHours: 24 },
  { id: 'ublock-quick-fixes', title: 'uBlock quick fixes', about: "Answers to YouTube's latest changes", urls: from('filters/quick-fixes.min.txt'), onByDefault: true, refreshHours: 6 },
  { id: 'ublock-privacy', title: 'uBlock privacy', about: 'Trackers', urls: from('filters/privacy.min.txt'), onByDefault: true, refreshHours: 24 },
  { id: 'ublock-badware', title: 'uBlock badware', about: 'Harmful and deceptive sites', urls: from('filters/badware.min.txt'), onByDefault: true, refreshHours: 24 },
  { id: 'ublock-unbreak', title: 'uBlock unbreak', about: 'Undoes rules that break pages', urls: from('filters/unbreak.min.txt'), onByDefault: true, refreshHours: 24 },
  { id: 'easylist', title: 'EasyList', about: 'Ads', urls: from('thirdparties/easylist.txt'), onByDefault: true, refreshHours: 24 },
  { id: 'easyprivacy', title: 'EasyPrivacy', about: 'Trackers', urls: from('thirdparties/easyprivacy.txt'), onByDefault: true, refreshHours: 24 },
  {
    id: 'peter-lowe',
    title: "Peter Lowe's list",
    about: 'Ad and tracking servers',
    urls: [
      // Not the format uBlock asks for: this engine does not read that one.
      'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=1&mimetype=plaintext',
      'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets/peter-lowe/serverlist.txt',
    ],
    onByDefault: true,
    refreshHours: 24,
  },
  { id: 'cookie-notices', title: 'Cookie notices', about: 'Hides "we use cookies" messages', urls: from('filters/annoyances-cookies.txt'), onByDefault: false, refreshHours: 24 },
  { id: 'annoyances', title: 'Other annoyances', about: 'Hides pop-ups and nagging', urls: from('filters/annoyances.min.txt'), onByDefault: false, refreshHours: 24 },
];

const HOUR = 3600_000;
const TIMEOUT = 45_000;

interface Copy {
  /** When it was fetched. */
  updated: number;
  /** Changes whenever the content does. */
  version: string;
}

type Index = Record<string, Copy>;

export interface ListStoreOptions {
  /** Where fetched copies are kept. */
  folder: string;
  /** The copies that came with the app. */
  bundled: string;
  fetch(url: string, init: { signal: AbortSignal }): Promise<Response>;
  now?(): number;
}

export class ListStore {
  readonly #options: ListStoreOptions;
  readonly #now: () => number;
  readonly #bundled: Index;
  #saved: Index;

  constructor(options: ListStoreOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    mkdirSync(options.folder, { recursive: true });
    this.#saved = readIndex(options.folder);
    this.#bundled = readIndex(options.bundled);
  }

  /** The best copy there is. */
  async load(id: string): Promise<string> {
    if (this.#newestIsSaved(id)) {
      const text = await readFile(join(this.#options.folder, `${id}.txt`), 'utf8').catch(() => '');
      if (looksLikeFilterList(text)) return text;
      delete this.#saved[id];
    }
    return readFile(join(this.#options.bundled, `${id}.txt`), 'utf8').catch(() => '');
  }

  /** Changes whenever `load` would give something else. */
  version(id: string): string {
    return (this.#newestIsSaved(id) ? this.#saved[id]?.version : this.#bundled[id]?.version) ?? 'bundled';
  }

  /** When these lists were last fetched, going by the oldest of them. Null if one never was. */
  updatedAt(ids: readonly string[]): number | null {
    const times = ids.map((id) => Math.max(this.#saved[id]?.updated ?? 0, this.#bundled[id]?.updated ?? 0));
    const oldest = Math.min(...times);
    return Number.isFinite(oldest) && oldest > 0 ? oldest : null;
  }

  /** Fetches the lists that are due, or all of them. A list that cannot be fetched keeps its old copy. */
  async refresh(ids: readonly string[], force = false): Promise<{ updated: string[]; failed: string[] }> {
    const due = FILTER_LISTS.filter(
      ({ id, refreshHours }) =>
        ids.includes(id) && (force || this.#now() - (this.#saved[id]?.updated ?? 0) >= refreshHours * HOUR),
    );
    const results = await Promise.all(due.map(async (list) => ({ id: list.id, ok: await this.#fetch(list) })));
    if (results.some(({ ok }) => ok)) saveJson(join(this.#options.folder, 'index.json'), this.#saved);
    return {
      updated: results.filter(({ ok }) => ok).map(({ id }) => id),
      failed: results.filter(({ ok }) => !ok).map(({ id }) => id),
    };
  }

  async #fetch({ id, urls }: FilterList): Promise<boolean> {
    const current = await this.load(id);
    for (const url of urls) {
      try {
        const response = await this.#options.fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
        if (!response.ok) continue;
        const text = await response.text();
        // Lists change a little at a time. One that suddenly halves was cut off.
        if (!looksLikeFilterList(text) || text.length < current.length / 2) continue;
        const file = join(this.#options.folder, `${id}.txt`);
        writeFileSync(`${file}.next`, text);
        renameSync(`${file}.next`, file);
        this.#saved[id] = { updated: this.#now(), version: createHash('sha256').update(text).digest('hex').slice(0, 16) };
        return true;
      } catch {
        // No connection, or it took too long. The next address may still work.
      }
    }
    return false;
  }

  /** A newer SwayDown can bring newer lists than the ones it fetched before. */
  #newestIsSaved(id: string): boolean {
    const saved = this.#saved[id];
    return Boolean(saved && saved.updated >= (this.#bundled[id]?.updated ?? 0));
  }
}

/** Networks that want a sign-in or a payment answer everything with a web page of their own. */
export function looksLikeFilterList(text: string): boolean {
  const start = text.slice(0, 5000).trimStart();
  if (!/^(!|#|\[adblock)/i.test(start) || /<(!doctype|html|head|body)\b/i.test(start)) return false;
  return start.split('\n').filter((line) => line.trim()).length >= 5;
}

function readIndex(folder: string): Index {
  try {
    const index: unknown = JSON.parse(readFileSync(join(folder, 'index.json'), 'utf8'));
    return index && typeof index === 'object' ? (index as Index) : {};
  } catch {
    return {};
  }
}
