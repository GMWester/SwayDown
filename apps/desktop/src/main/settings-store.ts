// Settings on disk.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  changeSettings,
  repairSettings,
  type Settings,
  type SettingsChange,
} from '../../../../packages/core/src/settings.ts';

export class SettingsStore {
  readonly #file: string;
  readonly #listeners = new Set<(settings: Settings) => void>();
  #settings: Settings;

  constructor(folder: string) {
    mkdirSync(folder, { recursive: true });
    this.#file = join(folder, 'settings.json');
    this.#settings = repairSettings(this.#read());
  }

  get(): Settings {
    return this.#settings;
  }

  update(change: SettingsChange): Settings {
    this.#settings = changeSettings(this.#settings, change);
    saveJson(this.#file, this.#settings);
    for (const listener of this.#listeners) listener(this.#settings);
    return this.#settings;
  }

  /** Calls back after every change. Returns a function that stops it. */
  onChange(listener: (settings: Settings) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #read(): unknown {
    if (!existsSync(this.#file)) return null;
    try {
      return JSON.parse(readFileSync(this.#file, 'utf8'));
    } catch {
      // Keep the damaged file: it may hold rules somebody wrote by hand.
      renameSync(this.#file, this.#file.replace(/\.json$/, `.damaged-${Date.now()}.json`));
      return null;
    }
  }
}

/** Writes beside the file and swaps it in, so a crash halfway never leaves half a file. */
export function saveJson(file: string, value: unknown, swap = renameSync): void {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const next = `${file}.next`;
  try {
    writeFileSync(next, text);
    swap(next, file);
  } catch {
    // Windows does not let a file be replaced while a virus scanner looks at it, but it can still
    // be written to.
    writeFileSync(file, text);
    rmSync(next, { force: true });
  }
}
