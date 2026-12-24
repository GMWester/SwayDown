import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { nodeHost } from '../../apps/desktop/src/main/downloads/node-host.ts';
import { toolPaths } from '../../apps/desktop/src/main/downloads/processes.ts';

export const temp = (name: string) => mkdtempSync(join(tmpdir(), `sway-${name}-`));

/** The real tools, with the Node that runs the tests lending its JavaScript engine. */
export const tools = toolPaths({
  platform: process.platform,
  arch: process.arch,
  resources: '',
  project: resolve(import.meta.dirname, '../..'),
  engine: process.execPath,
});

export const host = nodeHost({ root: '/', tools });
export const program = async () => tools.downloader;

/** What is inside a finished file, read back by the media tool. */
export function lookInside(file: string) {
  const stderr = spawnSync(tools.media, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr.replaceAll('\r', '');
  const streams = [...stderr.matchAll(/Stream #0:\d+(?:\((\w+)\))?: (\w+): (\w+)([^\n]*)(?:\n\s+Metadata:\n((?:\s{6,}\S[^\n]*\n)*))?/g)].map(
    ([, language, kind, codec, rest, tags]) => ({
      kind: kind!.toLowerCase(),
      codec: codec!,
      language: language ?? null,
      title: /title\s*: (.*)/.exec(tags ?? '')?.[1] ?? null,
      isDefault: /\(default\)/.test(rest!),
    }),
  );
  return {
    streams,
    chapters: [...stderr.matchAll(/Chapter #0:\d+: start ([\d.]+), end ([\d.]+)\s+Metadata:\s+title\s*: ([^\n]+)/g)].map(([, start, end, title]) => ({ start: Number(start), end: Number(end), title })),
    title: /\n {4}title\s*: (.*)/i.exec(stderr)?.[1] ?? null,
    seconds: Number(/Duration: \d+:\d+:([\d.]+)/.exec(stderr)?.[1]),
    raw: stderr,
  };
}

export async function until<T>(check: () => T, what: string, timeout = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = check();
    if (value) return value as NonNullable<T>;
    await new Promise((done) => setTimeout(done, 25));
  }
  throw new Error(`Gave up waiting for ${what}`);
}
