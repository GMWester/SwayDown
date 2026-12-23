// Everything about downloads in one place: the tools, the queue, and what the panel is looking at.

import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { defaultChoice, isPossible, rememberChoice } from '../../../../../packages/core/src/choices.ts';
import { netscapeCookies } from '../../../../../packages/core/src/cookies.ts';
import { explainProblem, problem } from '../../../../../packages/core/src/problems.ts';
import type { Preferences } from '../../../../../packages/core/src/settings.ts';
import { readOptions, type Choice, type RawInfo } from '../../../../../packages/core/src/video-options.ts';
import { isEndless, parseYouTubeUrl, playlistUrl, watchUrl } from '../../../../../packages/core/src/youtube-url.ts';
import type { Subject } from '../../shared/contract.ts';
import type { SettingsStore } from '../settings-store.ts';
import { Downloader, DownloadProblem, type Access } from './downloader.ts';
import { DownloaderUpdates } from './downloader-updates.ts';
import { findAgain, remember, serveFile } from './media-files.ts';
import { toWebVtt, writeMkv } from './media-tool.ts';
import { downloaderArchive, downloaderName, type ToolPaths } from './processes.ts';
import { DownloadQueue, refuseImpossible, type DownloadItem } from './queue.ts';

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
  /** The app's own folder, which holds the data folder and, for a portable version, the videos. */
  readonly #root: string;
  #folder: string;
  #subject: Subject = { state: 'none' };
  #url = '';
  #looking: AbortController | null = null;

  constructor(options: DownloadsOptions) {
    this.#options = options;
    const { dataFolder, tools, settings } = options;
    this.#root = dirname(dataFolder);
    this.#folder = this.#findFolder();
    settings.onChange(() => (this.#folder = this.#findFolder()));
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
      root: this.#root,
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
    void this.updates.tidy();
  }

  get subject(): Subject {
    return this.#subject;
  }

  /** The folder every download goes to. */
  get folder(): string {
    return this.#folder;
  }

  chooseFolder(path: string): void {
    const { near } = remember(this.#root, path);
    this.#options.settings.update({ downloads: { folder: path, folderNear: near } });
  }

  #findFolder(): string {
    const { folder, folderNear } = this.#options.settings.get().downloads;
    return folder ? findAgain(this.#root, { path: folder, near: folderNear }) : this.#options.usualFolder;
  }

  find(id: string): DownloadItem | undefined {
    return this.queue.list().find((item) => item.id === id);
  }

  /** Hands out what belongs to a saved video, for "id/video", "id/picture" and "id/subtitle/0". */
  async serve(what: string, request: Request): Promise<Response> {
    const [id = '', part = '', number = ''] = what.split('/');
    const item = this.find(id);
    const [file, type] =
      part === 'video'
        ? [item?.file, 'video/x-matroska']
        : part === 'picture'
          ? [item?.picture, 'image/jpeg']
          : part === 'subtitle'
            ? [item?.subtitles[Number(number)]?.file, 'text/vtt; charset=utf-8']
            : [];
    return file && type ? serveFile(file, type, request) : new Response('Not found', { status: 404 });
  }

  /** Finds out what an address can be saved as, and shows it in the panel. */
  async look(address: string, useAccount = false): Promise<void> {
    const target = parseYouTubeUrl(address);
    if (!target || target.kind === 'other') {
      this.#looking?.abort();
      this.#url = '';
      return this.#show({ state: 'none' });
    }
    const at = target.kind;
    const url = at === 'video' ? watchUrl(target.videoId) : playlistUrl(target.playlistId);
    const playlistId = at === 'video' && target.playlistId && !isEndless(target.playlistId) ? target.playlistId : null;
    if (url === this.#url && !useAccount && this.#subject.state !== 'problem') {
      if (this.#subject.state === 'video') this.#show({ ...this.#subject, playlistId });
      return;
    }

    this.#looking?.abort();
    this.#url = url;
    const looking = new AbortController();
    this.#looking = looking;
    this.#show({ state: 'looking', at });
    try {
      const subject = await this.#withAccess(useAccount, looking.signal, (access): Promise<Subject> =>
        at === 'video' ? this.#lookAtVideo(url, playlistId, access) : this.#lookAtPlaylist(target.playlistId!, access),
      );
      if (!looking.signal.aborted) this.#show(subject);
    } catch (error) {
      if (looking.signal.aborted) return;
      const why = error instanceof DownloadProblem ? error.problem : explainProblem(String(error));
      this.#show({ state: 'problem', at, problem: why });
      // A newer downloader may already know what changed.
      if (why.kind === 'outdated' && (await this.updates.check(true)) === 'updated' && !looking.signal.aborted) await this.look(address, useAccount);
    }
  }

  lookAgain(): Promise<void> {
    return this.look(this.#url);
  }

  lookWithAccount(): Promise<void> {
    return this.look(this.#url, true);
  }

  /** Starts saving the video on show. */
  download(choice: Choice): void {
    const { settings } = this.#options;
    if (this.#subject.state !== 'video' || !isPossible(this.#subject.options, choice)) return;
    const { options, usesAccount } = this.#subject;
    const wishes = rememberChoice(options, choice, settings.get().downloads.last);
    settings.update({ downloads: { last: wishes } });
    this.queue.add({ url: options.url, title: options.title, choice, wishes, useAccount: usesAccount });
  }

  /** Starts saving videos of the playlist on show. An account that opened the playlist is not used for them. */
  downloadPlaylist(places: number[], wishes: Preferences): void {
    if (this.#subject.state !== 'playlist') return;
    const { title, entries } = this.#subject.playlist;
    this.#options.settings.update({ downloads: { last: wishes } });
    const { last, playlistFolders } = this.#options.settings.get().downloads;
    const chosen = new Set(places);
    this.queue.addAll(
      entries
        .map((entry, index) => ({ ...entry, place: index + 1 }))
        .filter(({ available, place }) => available && chosen.has(place))
        .map((entry) => ({
          url: watchUrl(entry.id),
          title: entry.title,
          wishes: last,
          playlist: title,
          number: { place: entry.place, of: entries.length },
          ...(playlistFolders ? { subfolder: title } : {}),
        })),
    );
  }

  async #lookAtVideo(url: string, playlistId: string | null, access: Access): Promise<Subject> {
    const info = await this.#describe(url, access);
    const { prefer, last } = this.#options.settings.get().downloads;
    const options = readOptions(info, prefer);
    refuseImpossible(options);
    return { state: 'video', options, choice: defaultChoice(options, last), usesAccount: Boolean(access.cookies), playlistId };
  }

  async #lookAtPlaylist(id: string, access: Access): Promise<Subject> {
    if (isEndless(id)) {
      throw new DownloadProblem(problem('unavailable', id, 'This is a mix. YouTube makes it up as you listen, so there is no whole to save.'));
    }
    const playlist = await this.#downloader.describePlaylist(playlistUrl(id), access);
    if (!playlist.entries.some(({ available }) => available)) {
      throw new DownloadProblem(problem('unavailable', id, 'There is nothing in this playlist that can be downloaded.'));
    }
    return { state: 'playlist', id, playlist, wishes: this.#options.settings.get().downloads.last, usesAccount: Boolean(access.cookies) };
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
