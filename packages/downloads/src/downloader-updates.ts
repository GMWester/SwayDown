// YouTube changes often, and the downloader follows within hours. So SwayDown fetches newer
// versions of it by itself, and uses one only after it has proved to work on this device.

import { asText, type Host } from './host.ts';

const LATEST = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const HOUR = 3600_000;
const VERSION = /^\d{4}(\.\d+){2,3}$/;

export interface Version {
  path: string;
  version: string;
}

/** What a release calls the download for this kind of device, and what is in it. */
export interface Packing {
  archive: string;
  /** The program inside. */
  program: string;
  /** Puts what is in the archive into a folder. */
  unpack(archive: string, folder: string): Promise<void>;
}

export interface UpdateOptions {
  host: Pick<Host, 'join' | 'files' | 'fetch' | 'downloader'>;
  /** The one that came with the app. */
  bundled: Version;
  /** Where newer ones are kept, each in a folder named after its version. */
  folder: string;
  packing: Packing;
  now?(): number;
}

export type UpdateResult = 'updated' | 'current' | 'failed';

export class DownloaderUpdates {
  readonly #options: UpdateOptions;
  readonly #now: () => number;
  #checking: Promise<UpdateResult> | null = null;
  #tidying: Promise<unknown> = Promise.resolve();
  /** What the last look at the folder found. */
  #last: Version;

  static async open(options: UpdateOptions): Promise<DownloaderUpdates> {
    await options.host.files.makeFolder(options.folder);
    const updates = new DownloaderUpdates(options);
    await updates.current();
    return updates;
  }

  private constructor(options: UpdateOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#last = options.bundled;
  }

  /** The newest one that works. */
  async current(): Promise<Version> {
    const { host, bundled, folder, packing } = this.#options;
    const [newest] = (await this.#versions()).sort(newestFirst);
    this.#last = newest && newestFirst(newest, bundled.version) < 0 ? { path: host.join(folder, newest, packing.program), version: newest } : bundled;
    return this.#last;
  }

  /** The version of that, for showing it. */
  get version(): string {
    return this.#last.version;
  }

  /** Looks for a newer one at most once a day, or every ten minutes when something went wrong. */
  async check(urgent = false): Promise<UpdateResult> {
    if (!this.#checking && this.#now() - (await this.#checkedAt()) < (urgent ? HOUR / 6 : 24 * HOUR)) return 'current';
    this.#checking ??= this.#update()
      .catch((): UpdateResult => 'failed')
      .finally(() => (this.#checking = null));
    return this.#checking;
  }

  async #update(): Promise<UpdateResult> {
    const { host, folder, packing } = this.#options;
    const { files } = host;
    await this.#tidying;
    const answer = host.join(folder, 'latest.new');
    await host.fetch(LATEST, answer);
    const text = (await files.read(answer)) ?? '';
    await files.remove(answer);
    await files.save(host.join(folder, 'checked.json'), asText({ at: this.#now() }));
    const { tag_name: version, assets } = JSON.parse(text) as {
      tag_name: string;
      assets: { name: string; browser_download_url: string; digest?: string }[];
    };
    if (!VERSION.test(version)) return 'failed';
    if (newestFirst(version, (await this.current()).version) >= 0) return 'current';

    const asset = assets.find(({ name }) => name === packing.archive);
    const expected = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1];
    if (!asset || !expected) return 'failed';

    const packed = host.join(folder, `${version}.zip`);
    const fresh = host.join(folder, `${version}.new`);
    try {
      await host.fetch(asset.browser_download_url, packed);
      if ((await files.sha256(packed)) !== expected) return 'failed';
      await files.remove(fresh);
      await packing.unpack(packed, fresh);
      const { code, out } = await host.downloader(host.join(fresh, packing.program), ['--version']);
      if (code !== 0 || out.trim() !== version) return 'failed';
      // If that folder is there, its program is gone: virus scanners do that to what they do not know.
      await files.remove(host.join(folder, version));
      await files.move(fresh, host.join(folder, version));
    } finally {
      await Promise.all([packed, fresh].map((path) => files.remove(path)));
    }
    await this.current();
    return 'updated';
  }

  /**
   * Removes older versions and what a crash left behind. Only when SwayDown starts: a download that
   * is running still reads files of the version it began with.
   */
  async tidy(): Promise<void> {
    const { host, folder } = this.#options;
    const { version } = await this.current();
    const old = (await host.files.names(folder)).filter((name) => name !== version && !name.endsWith('.json'));
    this.#tidying = Promise.all(old.map((name) => host.files.remove(host.join(folder, name)).catch(() => {})));
    await this.#tidying;
  }

  async #versions(): Promise<string[]> {
    const { host, folder, packing } = this.#options;
    const names = (await host.files.names(folder)).filter((name) => VERSION.test(name));
    const whole = await Promise.all(names.map(async (name) => (await host.files.names(host.join(folder, name))).includes(packing.program)));
    return names.filter((_, index) => whole[index]);
  }

  async #checkedAt(): Promise<number> {
    try {
      const { host, folder } = this.#options;
      return (JSON.parse((await host.files.read(host.join(folder, 'checked.json'))) ?? '') as { at: number }).at;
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
