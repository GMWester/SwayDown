// Turns filter lists into something that can answer in microseconds. This takes most of a
// second, so the app does it on another thread and keeps the result.

import { createHash } from 'node:crypto';
import { FiltersEngine } from '@ghostery/adblocker';

export interface EngineSource {
  /** Filter lists, the person's own rules last. */
  texts: string[];
  /** The code behind the lists' page fixes, as JSON. */
  fixes: string;
}

export type BuildEngine = (source: EngineSource) => Promise<Uint8Array>;

export function buildEngine({ texts, fixes }: EngineSource): Uint8Array {
  // Rules that make no sense are left out; they never stop the others.
  const engine = FiltersEngine.parse(texts.join('\n'), { enableCompression: false });
  engine.updateResources(fixes, createHash('sha256').update(fixes).digest('hex'));
  return engine.serialize();
}
