// What the downloads need, from Node: files, programs and the internet.

import { createHash } from 'node:crypto';
import { createReadStream, existsSync, writeFileSync } from 'node:fs';
import { access, mkdir, readdir, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Cookie } from '../../../../../packages/core/src/cookies.ts';
import { distinctName } from '../../../../../packages/core/src/file-names.ts';
import type { Finished, Host, RunOptions } from '../../../../../packages/downloads/src/host.ts';
import { move, saveText } from '../files.ts';
import { findAgain, remember } from './media-files.ts';
import { startTool, type ToolPaths } from './processes.ts';

export interface NodeHostOptions {
  /** The app's own folder. Files are also remembered by their way from here, so that a portable one can move. */
  root: string;
  tools?: Omit<ToolPaths, 'downloader'>;
  fetch?(address: string, init: { signal: AbortSignal }): Promise<Response>;
  cookies?(): Promise<Cookie[]>;
  /** Room left on the disk that holds a folder, in bytes. */
  free?(folder: string): Promise<number>;
}

export function nodeHost({ root, tools = { media: '', engine: '' }, fetch = globalThis.fetch, cookies = async () => [], free = roomLeft }: NodeHostOptions): Host {
  const there = (path: string) => access(path).then(() => true, () => false);
  const names = (folder: string) => readdir(folder).catch((): string[] => []);
  return {
    join,
    remember: (path) => remember(root, path),
    recall: async (kept) => findAgain(root, kept),

    files: {
      read: (path) => readFile(path, 'utf8').catch(() => null),
      save: async (path, text) => saveText(path, text),
      lock: (path, text) => writeFile(path, text, { mode: 0o600 }),
      names,
      makeFolder: async (path) => void (await mkdir(path, { recursive: true })),
      remove: (path) => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
      move,
      async size(folder) {
        const sizes = await Promise.all((await names(folder)).map((name) => stat(join(folder, name)).then(({ size }) => size, () => 0)));
        return sizes.reduce((sum, size) => sum + size, 0);
      },
      async sha256(path) {
        const hash = createHash('sha256');
        await pipeline(createReadStream(path), hash);
        return hash.digest('hex');
      },
    },

    shelf: {
      async reserve({ folder: base, subfolder, name, ending }) {
        const folder = subfolder === null ? base : join(base, subfolder);
        await mkdir(folder, { recursive: true });
        // In one go: another download may be looking for a name at the same time.
        const taken = (one: string) => existsSync(join(folder, one)) || existsSync(join(folder, `${one}.part`));
        const file = join(folder, distinctName(name, ending, taken));
        const unfinished = `${file}.part`;
        writeFileSync(unfinished, '', { flag: 'wx' });
        return { file, unfinished };
      },
      async finish({ file, unfinished }) {
        await move(unfinished, file);
        return { file, bytes: (await stat(file)).size };
      },
      release: ({ unfinished }) => rm(unfinished, { force: true }),
      async tooSmall({ place, bytes, work, parts }) {
        const folder = dirname(place.file);
        const [one, other] = await Promise.all([stat(folder), stat(work)]);
        const needs = one.dev === other.dev ? [[folder, bytes + parts] as const] : [[folder, bytes] as const, [work, parts] as const];
        for (const [where, needed] of needs) if ((await free(where)) < needed) return `${needed} bytes needed in ${where}`;
        return null;
      },
      exists: there,
    },

    downloader: (program, args, options) =>
      run(program, ['--js-runtimes', `node:${tools.engine}`, '--ffmpeg-location', dirname(tools.media), ...args], options,
        // Makes SwayDown's own program act as the JavaScript engine the downloader needs.
        { ELECTRON_RUN_AS_NODE: '1' }),
    media: (args, options) => run(tools.media, args, options),

    async fetch(address, file) {
      const response = await fetch(address, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`${address} answered ${response.status}`);
      await writeFile(file, Buffer.from(await response.arrayBuffer()));
    },
    cookies,
  };
}

async function run(program: string, args: readonly string[], { folder, onLine, signal }: RunOptions = {}, env: Record<string, string> = {}): Promise<Finished> {
  const tool = startTool(program, args, { env, ...(folder ? { cwd: folder } : {}), ...(onLine ? { onLine } : {}) });
  const stop = () => void tool.stop();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  const result = await tool.done;
  signal?.removeEventListener('abort', stop);
  return result;
}

async function roomLeft(folder: string): Promise<number> {
  try {
    const { bavail, bsize } = await statfs(folder);
    return bavail * bsize;
  } catch {
    // Some network drives do not say. Then it is up to the download to find out.
    return Infinity;
  }
}
