// Everything about downloads in one place: the tools, the queue, and what the panel is looking at.

import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultChoice, isPossible, rememberChoice } from '../../../../../packages/core/src/choices.ts';
import { netscapeCookies } from '../../../../../packages/core/src/cookies.ts';
import { explainProblem, problem } from '../../../../../packages/core/src/problems.ts';
import { readOptions, type Choice, type RawInfo } from '../../../../../packages/core/src/video-options.ts';
import { parseYouTubeUrl, watchUrl } from '../../../../../packages/core/src/youtube-url.ts';
import type { Subject } from '../../shared/contract.ts';
import type { SettingsStore } from '../settings-store.ts';
import { Downloader, DownloadProblem, type Access } from './downloader.ts';
import { DownloaderUpdates } from './downloader-updates.ts';
import { toWebVtt, writeMkv } from './media-tool.ts';
import { downloaderArchive, downloaderName, type ToolPaths } from './processes.ts';
import { DownloadQueue } from './queue.ts';

/** How long YouTube's answer about a video stays good. The links in it last a few hours. */
const FRESH_FOR = 20 * 60_000;

export interface DownloadsOptions {
  dataFolder: string;
  /** The tools that came with the app. */
  tools: ToolPaths;
  bundledVersion: string;
  settings: SettingsStore;
  /** Where videos go until somebody picks another place. */
  usualFolder: string;
  fetch(url: string, init?: { signal: AbortSignal }): Promise<Response>;
  /** The cookies YouTube has set. Asked for only when somebody chose to use their account. */
  cookies(): Promise<Parameters<typeof netscapeCookies>[0]>;
  onChange(): void;
}

export class Downloads {
  readonly queue: DownloadQueue;
  readonly updates: DownloaderUpdates;
  readonly #options: DownloadsOptions;
  readonly #downloader: Downloader;
  readonly #known = new Map<string, { info: RawInfo; at: number }>();
  #subject: Subject = { state: 'none' };
  #url = '';
  #looking: AbortController | null = null;

  constructor(options: DownloadsOptions) {
    this.#options = options;
    const { dataFolder, tools, settings } = options;
    this.updates = new DownloaderUpdates({
      bundled: { path: tools.downloader, version: options.bundledVersion },
      folder: join(dataFolder, 'downloader'),
      archive: downloaderArchive(process.platform, process.arch),
      program: downloaderName(process.platform, process.arch),
      fetch: options.fetch,
    });
    const cache = join(dataFolder, 'downloader-cache');
    mkdirSync(cache, { recursive: true });
    this.#downloader = new Downloader({ tools: () => ({ ...tools, downloader: this.updates.current().path }), cache });

    this.queue = new DownloadQueue({
      folder: join(dataFolder, 'downloads'),
      settings: () => ({ ...settings.get().downloads, folder: this.folder }),
      update: async () => (await this.updates.check(true)) === 'updated',
      tools: {
        describe: (url, access) => this.#describe(url, access),
        fetch: (job, progress, signal) => this.#downloader.fetch(job, progress, signal),
        write: (inputs, about, chapters, output, work, signal) =>
          writeMkv(tools.media, inputs, about, chapters, output, work, signal),
        subtitle: (input, output) => toWebVtt(tools.media, input, output),
        picture: async (url, file) => {
          const response = await options.fetch(url);
          if (!response.ok) throw new Error(`The picture answered ${response.status}`);
          await writeFile(file, Buffer.from(await response.arrayBuffer()));
        },
        cookies: async () => netscapeCookies(await options.cookies()),
      },
    });
    this.queue.onChange(options.onChange);
  }

  get subject(): Subject {
    return this.#subject;
  }

  /** The folder every download goes to. */
  get folder(): string {
    return this.#options.settings.get().downloads.folder ?? this.#options.usualFolder;
  }

  /** Finds out what an address can be saved as, and shows it in the panel. */
  async look(url: string, useAccount = false): Promise<void> {
    const target = parseYouTubeUrl(url);
    const address = target?.kind === 'video' ? watchUrl(target.videoId) : null;
    if (address === this.#url && !useAccount && this.#subject.state !== 'problem') return;
    this.#looking?.abort();
    this.#url = address ?? '';
    if (!address) return this.#show({ state: 'none' });

    const looking = new AbortController();
    this.#looking = looking;
    this.#show({ state: 'looking' });
    try {
      const info = await this.#withAccess(useAccount, looking.signal, (access) => this.#describe(address, access));
      if (looking.signal.aborted) return;
      const { prefer, last } = this.#options.settings.get().downloads;
      const options = readOptions(info, prefer);
      const why = options.live
        ? problem('upcoming', 'live', 'This is live right now. It can be downloaded once it is over.')
        : options.copyProtected
          ? problem('copy-protected', 'every version is copy-protected')
          : !options.qualities.length && !options.audio.length
            ? problem('unavailable', 'no versions', 'YouTube offers nothing to download for this video.')
            : null;
      this.#show(why ? { state: 'problem', problem: why } : { state: 'video', options, choice: defaultChoice(options, last), usesAccount: useAccount });
    } catch (error) {
      if (looking.signal.aborted) return;
      this.#show({ state: 'problem', problem: error instanceof DownloadProblem ? error.problem : explainProblem(String(error)) });
      // A newer downloader may already know what changed.
      if (error instanceof DownloadProblem && error.problem.kind === 'outdated' && (await this.updates.check(true)) === 'updated') {
        this.#url = '';
        await this.look(url, useAccount);
      }
    }
  }

  lookWithAccount(): Promise<void> {
    return this.look(this.#url, true);
  }

  /** Starts saving what the panel is showing. */
  download(choice: Choice): void {
    const { settings } = this.#options;
    if (this.#subject.state !== 'video' || !isPossible(this.#subject.options, choice)) return;
    const { options, usesAccount } = this.#subject;
    const wishes = rememberChoice(options, choice, settings.get().downloads.last);
    settings.update({ downloads: { last: wishes } });
    this.queue.add({ url: options.url, title: options.title, choice, wishes, useAccount: usesAccount });
  }

  async #describe(url: string, access: Access = {}): Promise<RawInfo> {
    // What an account may see is kept apart from what everybody may.
    const key = `${access.cookies ? 'account ' : ''}${url}`;
    const known = this.#known.get(key);
    if (known && Date.now() - known.at < FRESH_FOR) return known.info;
    const info = await this.#downloader.describe(url, access);
    this.#known.set(key, { info, at: Date.now() });
    if (this.#known.size > 50) this.#known.delete(this.#known.keys().next().value!);
    return info;
  }

  async #withAccess<T>(useAccount: boolean, signal: AbortSignal, run: (access: Access) => Promise<T>): Promise<T> {
    if (!useAccount) return run({ signal });
    const cookies = await this.#downloader.lend(netscapeCookies(await this.#options.cookies()));
    try {
      return await run({ signal, cookies: cookies.file });
    } finally {
      await cookies.takeBack();
    }
  }

  #show(subject: Subject): void {
    this.#subject = subject;
    this.#options.onChange();
  }
}
