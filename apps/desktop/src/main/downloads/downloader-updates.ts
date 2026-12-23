// YouTube changes often, and the downloader follows within hours. So SwayDown fetches newer
// versions of it by itself, and uses one only after it has proved to work on this computer.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { move, saveJson } from '../files.ts';
import { runTool } from './processes.ts';
import { unzip } from './unzip.ts';

const LATEST = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const HOUR = 3600_000;
const VERSION = /^\d{4}(\.\d+){2,3}$/;

export interface UpdateOptions {
  /** The one that came with the app. */
  bundled: { path: string; version: string };
  /** Where newer ones are kept, each in a folder named after its version. */
  folder: string;
  /** What a release calls the download for this computer, and the program inside. */
  archive: string;
  program: string;
  fetch(url: string, init: { signal: AbortSignal }): Promise<Response>;
  now?(): number;
}

export type UpdateResult = 'updated' | 'current' | 'failed';

export class DownloaderUpdates {
  readonly #options: UpdateOptions;
  readonly #now: () => number;
  #checking: Promise<UpdateResult> | null = null;
  #tidying: Promise<unknown> = Promise.resolve();

  constructor(options: UpdateOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    mkdirSync(options.folder, { recursive: true });
  }

  /** The newest one that works. */
  current(): { path: string; version: string } {
    const { bundled, folder, program } = this.#options;
    const [newest] = this.#versions().sort(newestFirst);
    return newest && newestFirst(newest, bundled.version) < 0 ? { path: join(folder, newest, program), version: newest } : bundled;
  }

  /** Looks for a newer one at most once a day, or every ten minutes when something went wrong. */
  check(urgent = false): Promise<UpdateResult> {
    if (this.#checking) return this.#checking;
    if (this.#now() - this.#checkedAt() < (urgent ? HOUR / 6 : 24 * HOUR)) return Promise.resolve('current');
    this.#checking = this.#update()
      .catch((): UpdateResult => 'failed')
      .finally(() => (this.#checking = null));
    return this.#checking;
  }

  async #update(): Promise<UpdateResult> {
    const { folder, archive, program } = this.#options;
    await this.#tidying;
    const answer = await this.#get(LATEST);
    saveJson(join(folder, 'checked.json'), { at: this.#now() });
    const { tag_name: version, assets } = (await answer.json()) as {
      tag_name: string;
      assets: { name: string; browser_download_url: string; digest?: string }[];
    };
    if (!VERSION.test(version)) return 'failed';
    if (newestFirst(version, this.current().version) >= 0) return 'current';

    const asset = assets.find(({ name }) => name === archive);
    const expected = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1];
    if (!asset || !expected) return 'failed';

    const packed = join(folder, `${version}.zip`);
    const fresh = join(folder, `${version}.new`);
    try {
      const content = Buffer.from(await (await this.#get(asset.browser_download_url)).arrayBuffer());
      if (createHash('sha256').update(content).digest('hex') !== expected) return 'failed';
      await writeFile(packed, content);
      await rm(fresh, { recursive: true, force: true });
      await unzip(packed, fresh);
      const { code, out } = await runTool(join(fresh, program), ['--version']);
      if (code !== 0 || out.trim() !== version) return 'failed';
      // If that folder is there, its program is gone: virus scanners do that to what they do not know.
      await rm(join(folder, version), { recursive: true, force: true });
      await move(fresh, join(folder, version));
    } finally {
      await Promise.all([packed, fresh].map((path) => rm(path, { recursive: true, force: true, maxRetries: 3 })));
    }
    return 'updated';
  }

  /**
   * Removes older versions and what a crash left behind. Only when SwayDown starts: a download that
   * is running still reads files of the version it began with.
   */
  async tidy(): Promise<void> {
    const { folder } = this.#options;
    const inUse = dirname(this.current().path);
    const old = readdirSync(folder).map((name) => join(folder, name)).filter((path) => path !== inUse && !path.endsWith('.json'));
    this.#tidying = Promise.all(old.map((path) => rm(path, { recursive: true, force: true }).catch(() => {})));
    await this.#tidying;
  }

  async #get(url: string): Promise<Response> {
    const response = await this.#options.fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return response;
  }

  #versions(): string[] {
    const { folder, program } = this.#options;
    return readdirSync(folder).filter((name) => VERSION.test(name) && existsSync(join(folder, name, program)));
  }

  #checkedAt(): number {
    try {
      return (JSON.parse(readFileSync(join(this.#options.folder, 'checked.json'), 'utf8')) as { at: number }).at;
    } catch {
      return 0;
    }
  }
}

function newestFirst(a: string, b: string): number {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number)) as [number[], number[]];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const difference = (y[i] ?? 0) - (x[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}
