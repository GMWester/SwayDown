// Everything about downloads in one place: the tools, the queue, and what the panel is looking at.

import { defaultChoice, isPossible, rememberChoice } from '../../core/src/choices.ts';
import { netscapeCookies } from '../../core/src/cookies.ts';
import { explainProblem, problem, type Problem } from '../../core/src/problems.ts';
import type { Preferences, Settings, SettingsChange } from '../../core/src/settings.ts';
import { readOptions, type Choice, type Prefer, type RawInfo, type VideoOptions } from '../../core/src/video-options.ts';
import { isEndless, parseYouTubeUrl, playlistUrl, watchUrl } from '../../core/src/youtube-url.ts';
import { Downloader, DownloadProblem, type Access, type Playlist } from './downloader.ts';
import { DownloaderUpdates, type Packing, type Version } from './downloader-updates.ts';
import type { Host } from './host.ts';
import { toWebVtt, writeMkv } from './media-tool.ts';
import { DownloadQueue, refuseImpossible, type DownloadItem } from './queue.ts';

/** How long YouTube's answer about a video stays good. The links in it last a few hours. */
const FRESH_FOR = 20 * 60_000;

/** What the download window is about. */
export type Subject =
  | { state: 'none' }
  | { state: 'looking'; at: 'video' | 'playlist' }
  | { state: 'video'; options: VideoOptions; choice: Choice; usesAccount: boolean; playlistId: string | null }
  | { state: 'playlist'; id: string; playlist: Playlist; wishes: Preferences; usesAccount: boolean }
  | { state: 'problem'; at: 'video' | 'playlist'; problem: Problem };

export interface DownloadsOptions {
  host: Host;
  /** The app's own folder for all but the videos. */
  dataFolder: string;
  /** The downloader that came with the app. */
  bundled: Version;
  packing: Packing;
  settings: {
    get(): Settings;
    update(change: SettingsChange): unknown;
    onChange(listener: () => void): unknown;
  };
  /** Where videos go until somebody picks another place. */
  usualFolder: string;
  /** False where nothing is built in for AV1. A phone without it plays such videos badly, or not at all. */
  playsAv1?: boolean;
  onChange(): void;
}

export class Downloads {
  readonly queue: DownloadQueue;
  readonly updates: DownloaderUpdates;
  readonly #options: DownloadsOptions;
  readonly #downloader: Downloader;
  readonly #known = new Map<string, { info: RawInfo; at: number }>();
  #folder: string;
  #subject: Subject = { state: 'none' };
  #url = '';
  #looking: AbortController | null = null;

  static async open(options: DownloadsOptions): Promise<Downloads> {
    const { host, dataFolder, bundled, packing, settings, usualFolder } = options;
    const updates = await DownloaderUpdates.open({ host, bundled, packing, folder: host.join(dataFolder, 'downloader') });
    const cache = host.join(dataFolder, 'downloader-cache');
    await host.files.makeFolder(cache);
    const downloader = new Downloader({ host, program: async () => (await updates.current()).path, cache });
    const known = settings.get().downloads;
    const folder = known.folder ? await host.recall({ path: known.folder, near: known.folderNear }) : usualFolder;

    // The queue asks for things that only the whole can tell.
    let whole: Downloads;
    const queue = await DownloadQueue.open({
      host,
      folder: host.join(dataFolder, 'downloads'),
      settings: () => ({ ...settings.get().downloads, folder: whole.folder, prefer: whole.#prefer }),
      update: async () => (await updates.check(true)) === 'updated',
      tools: {
        describe: (url, access) => whole.#describe(url, access),
        fetch: (job, progress, signal) => downloader.fetch(job, progress, signal),
        write: (inputs, about, chapters, output, work, signal) => writeMkv(host, inputs, about, chapters, output, work, signal),
        subtitle: (input, output) => toWebVtt(host, input, output),
        picture: (url, file) => host.fetch(url, file),
        cookies: async () => netscapeCookies(await host.cookies()),
      },
    });
    whole = new Downloads(options, updates, downloader, queue, folder);
    return whole;
  }

  private constructor(options: DownloadsOptions, updates: DownloaderUpdates, downloader: Downloader, queue: DownloadQueue, folder: string) {
    this.#options = options;
    this.updates = updates;
    this.#downloader = downloader;
    this.queue = queue;
    this.#folder = folder;
    queue.onChange(options.onChange);
    void updates.tidy();
  }

  get subject(): Subject {
    return this.#subject;
  }

  /** What comes first when several versions of a video look the same. */
  get #prefer(): Prefer {
    const { prefer } = this.#options.settings.get().downloads;
    return prefer === 'smallest' && this.#options.playsAv1 === false ? 'smallest-without-av1' : prefer;
  }

  /** The folder every download goes to. */
  get folder(): string {
    return this.#folder;
  }

  chooseFolder(path: string): void {
    const kept = this.#options.host.remember(path);
    this.#folder = path;
    this.#options.settings.update({ downloads: { folder: path, folderNear: typeof kept === 'string' ? null : kept.near } });
  }

  find(id: string): DownloadItem | undefined {
    return this.queue.list().find((item) => item.id === id);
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
    const { last } = this.#options.settings.get().downloads;
    const options = readOptions(info, this.#prefer);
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
    const cookies = await this.#downloader.lend(netscapeCookies(await this.#options.host.cookies()));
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
