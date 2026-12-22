// Keeps YouTube's pages and SwayDown's own in the theme somebody picked.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownColors, paletteFor, readColorNames, youtubeCss, type ColorNames, type Look, type Palette } from '../../../../packages/core/src/themes.ts';
import builtIn from '../../../../packages/core/src/youtube-colors.json' with { type: 'json' };
import type { PageColors } from '../../../../packages/page/src/isolated/colors.ts';
import { saveJson } from './settings-store.ts';

/** What is known about the colours of one of YouTube's sites. */
interface Site {
  /** The style sheets that were read, so that each is read only once. */
  sheets: string[];
  names: ColorNames;
}

const MOST_SHEETS = 20;
/** Far more than YouTube has. By then most of them are from versions long gone. */
const MOST_NAMES = 1000;

export interface AppearanceOptions {
  dataFolder: string;
  look(): Look;
  fetch(url: string): Promise<Response>;
}

export class Appearance {
  readonly #options: AppearanceOptions;
  readonly #file: string;
  readonly #sites: Record<string, Site>;

  constructor(options: AppearanceOptions) {
    this.#options = options;
    this.#file = join(options.dataFolder, 'youtube-colors.json');
    this.#sites = Object.fromEntries(Object.entries(builtIn).map(([host, names]) => [host, { sheets: [], names }]));
    try {
      Object.assign(this.#sites, JSON.parse(readFileSync(this.#file, 'utf8')));
    } catch {
      // Nothing learnt yet, or nothing usable. It will be learnt again.
    }
  }

  /** Null leaves YouTube's own look alone. */
  get palette(): Palette | null {
    return paletteFor(this.#options.look());
  }

  /** The colours of the bar and the panel. */
  get own(): Record<string, string> | null {
    return this.palette && ownColors(this.palette);
  }

  /** What one of YouTube's pages has to put on. Sites whose colours are not known stay as they are. */
  forPage(address: string): PageColors | null {
    const { palette } = this;
    const names = this.#sites[URL.parse(address)?.hostname ?? '']?.names;
    return palette && names ? { dark: palette.dark, css: youtubeCss(names, palette) } : null;
  }

  /** Reads style sheets that have not been seen before. True when there was something new in them. */
  async learn(address: string, sheets: string[]): Promise<boolean> {
    const host = URL.parse(address)?.hostname ?? '';
    const site = this.#sites[host] ?? { sheets: [], names: {} };
    const unseen = sheets.filter((sheet) => URL.parse(sheet)?.origin === `https://${host}` && !site.sheets.includes(sheet)).slice(0, MOST_SHEETS);
    if (!unseen.length) return false;
    const texts = await Promise.all(unseen.map((sheet) => this.#options.fetch(sheet).then((answer) => (answer.ok ? answer.text() : ''), () => '')));
    const found = readColorNames(texts.join('\n'));
    const values = Object.values(found);
    // A sheet without at least a page and a text colour is not where the theme is.
    const useful = values.includes('#0f0f0f') && values.some((value) => value === '#f1f1f1' || value === '#fff');
    if (!useful && !this.#sites[host]) return false;

    const known = Object.keys(site.names).length < MOST_NAMES ? site.names : {};
    const names = useful ? { ...known, ...found } : site.names;
    const news = Object.entries(names).some(([name, value]) => site.names[name] !== value);
    this.#sites[host] = { sheets: [...site.sheets, ...unseen].slice(-MOST_SHEETS), names };
    saveJson(this.#file, this.#sites);
    return news;
  }
}
