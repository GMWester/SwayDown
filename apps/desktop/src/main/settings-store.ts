// Settings on disk.

import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import {
  changeSettings,
  repairSettings,
  type Settings,
  type SettingsChange,
} from '../../../../packages/core/src/settings.ts';
import { saveJson } from './files.ts';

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
    try {
      saveJson(this.#file, this.#settings);
    } catch (error) {
      // It still counts until SwayDown is closed, and the next change saves everything again.
      console.error('The settings could not be saved:', error);
    }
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
