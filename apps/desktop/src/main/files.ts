// Writing files so that nothing is lost, whatever the disk or a virus scanner does.

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { asText } from '../../../../packages/downloads/src/host.ts';

/** What a file holds, or this instead when there is none, or nothing usable. */
export function readJson<T>(file: string, instead: T): T {
  try {
    return (JSON.parse(readFileSync(file, 'utf8')) as T) ?? instead;
  } catch {
    return instead;
  }
}

export function saveJson(file: string, value: unknown, swap = renameSync): void {
  saveText(file, asText(value), swap);
}

/** Writes beside the file and swaps it in, so a crash or a full disk never leaves half a file. */
export function saveText(file: string, text: string, swap = renameSync): void {
  const next = `${file}.next`;
  writeFileSync(next, text);
  try {
    swap(next, file);
  } catch {
    // Windows does not let a file be replaced while a virus scanner looks at it, but it can still
    // be written to.
    writeFileSync(file, text);
    rmSync(next, { force: true });
  }
}

export interface Patience {
  tries?: number;
  /** Between two tries, in milliseconds. */
  pause?: number;
  rename?(from: string, to: string): Promise<void>;
}

/** Renames a file or folder. Windows refuses while a virus scanner looks at it, which can take some seconds after it was written. */
export async function move(from: string, to: string, options: Patience = {}): Promise<void> {
  const { tries = 60, pause = 500 } = options;
  for (let tried = 1; ; tried += 1) {
    try {
      return await (options.rename ?? rename)(from, to);
    } catch (error) {
      const busy = ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '');
      if (!busy || tried >= tries) throw error;
      await new Promise((done) => setTimeout(done, pause));
    }
  }
}
