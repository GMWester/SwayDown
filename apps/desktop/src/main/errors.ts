// What to do about errors nobody expected. The engine would stop everything and show a box full of
// code, which even keeps SwayDown from quitting when it appears at the very end.

import { appendFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Enough for whoever looks into a problem, and never in the way on the disk. */
const MOST_BYTES = 500_000;

/** Writes them down and carries on. */
export function noteErrors(dataFolder: string): void {
  const file = join(dataFolder, 'logs', 'errors.log');
  const note = (error: unknown) => {
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    console.error(`SwayDown did not expect this: ${text}`);
    try {
      mkdirSync(join(dataFolder, 'logs'), { recursive: true });
      if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MOST_BYTES) rmSync(file);
      appendFileSync(file, `${new Date().toISOString()}\n${text}\n\n`);
    } catch {
      // Then it is not written down.
    }
  };
  process.on('uncaughtException', note);
  process.on('unhandledRejection', note);
}
