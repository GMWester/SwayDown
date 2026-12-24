// The list of downloads: what runs when, what has been saved, and what can be tried again.

import { defaultChoice, describeChoice, estimateBytes, isPossible } from '../../core/src/choices.ts';
import { safeFileName } from '../../core/src/file-names.ts';
import type { MkvAbout, MkvInput } from '../../core/src/mkv.ts';
import { explainProblem, problem, type Problem } from '../../core/src/problems.ts';
import type { Preferences } from '../../core/src/settings.ts';
import { readOptions, type Choice, type Prefer, type RawInfo, type VideoOptions } from '../../core/src/video-options.ts';
import { DownloadProblem, type Access, type Downloader } from './downloader.ts';
import { asText, type Host, type Kept, type Reserved } from './host.ts';

export interface DownloadRequest {
  url: string;
  /** Shown until the video itself has been looked at. */
  title: string;
  /** Exactly these parts, picked by a person for this video. */
  choice?: Choice;
  /** What the person likes in general. Used without a choice, or when the chosen parts are gone. */
  wishes: Preferences;
  /** Set only by somebody saying so for this download. */
  useAccount?: boolean;
  /** The playlist this belongs to, and its place in there. */
  playlist?: string;
  number?: { place: number; of: number };
  /** A folder inside the save folder. */
  subfolder?: string;
}

export type DownloadState = 'waiting' | 'preparing' | 'downloading' | 'saving' | 'done' | 'failed' | 'cancelled';

export interface DownloadItem {
  id: string;
  url: string;
  title: string;
  channel: string | null;
  seconds: number | null;
  /** What is being saved, in a few words. */
  label: string;
  state: DownloadState;
  done: number;
  total: number | null;
  speed: number | null;
  problem: Problem | null;
  /** Something to know about a finished download. */
  note: string | null;
  /** Stopped because SwayDown was closed, not by a person. */
  interrupted: boolean;
  file: string | null;
  bytes: number | null;
  savedAt: number | null;
  /** Kept with SwayDown's data, so the list looks the same without a connection. */
  picture: string | null;
  subtitles: { label: string; language: string; file: string }[];
  sounds: Sound[];
  /** Where its chapters begin, in seconds. */
  chapters: number[];
  /** Where the person stopped watching, in seconds. */
  position: number;
  playlist: string | null;
  place: number | null;
  /** The saved file is no longer where it was. */
  missing: boolean;
}

export interface Sound {
  label: string;
  language: string;
  /** Dolby sound needs a player that has paid for it, which the engine has not. */
  playable: boolean;
}

export interface QueueTools extends Pick<Downloader, 'describe' | 'fetch'> {
  write(inputs: MkvInput[], about: MkvAbout, chapters: VideoOptions['chapters'], output: string, work: string, signal: AbortSignal): Promise<void>;
  subtitle(input: string, output: string): Promise<void>;
  picture(url: string, file: string): Promise<void>;
  /** The YouTube sign-in, as the text of a cookie file. */
  cookies(): Promise<string>;
}

export interface QueueOptions {
  host: Pick<Host, 'join' | 'remember' | 'recall' | 'files' | 'shelf'>;
  /** Where the list, unfinished parts and pictures are kept. */
  folder: string;
  tools: QueueTools;
  settings(): { folder: string; atOnce: number; prefer: Prefer };
  /** Looks for a newer downloader. True when it found one. */
  update?(): Promise<boolean>;
  pace?: Pace;
}

/**
 * YouTube turns away whoever asks for more than about 300 videos an hour. This many an hour go as
 * fast as they can; after that there is a pause, in milliseconds, before each one.
 */
interface Pace {
  free: number;
  pause: number;
}

const PACE: Pace = { free: 40, pause: 15_000 };
const HOUR = 3600_000;
/** How long changes to the list are collected before it is written. */
const SAVE_AFTER = 250;

interface Entry extends DownloadItem {
  request: DownloadRequest;
  /** Decides who goes first. */
  turn: number;
}

/** How a list entry looks on the disk. */
type KeptEntry = Omit<Entry, 'file' | 'picture' | 'subtitles'> & {
  file: Kept | null;
  picture: Kept | null;
  subtitles: { label: string; language: string; file: Kept }[];
};

const BUSY: readonly DownloadState[] = ['waiting', 'preparing', 'downloading', 'saving'];

class Stopped extends Error {
  readonly byPerson: boolean;

  constructor(byPerson: boolean) {
    super('Stopped');
    this.byPerson = byPerson;
  }
}

export class DownloadQueue {
  readonly #options: QueueOptions;
  readonly #file: string;
  readonly #listeners = new Set<() => void>();
  readonly #running = new Map<string, { stop: AbortController; ended: Promise<void> }>();
  #entries: Entry[];
  #turn = 0;
  #closing = false;
  #paused: Problem | null = null;
  /** When videos were started in the last hour, oldest first. */
  #starts: number[] = [];
  #nextLater: ReturnType<typeof setTimeout> | undefined;
  #saveLater: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<void> = Promise.resolve();

  static async open(options: QueueOptions): Promise<DownloadQueue> {
    const { host, folder } = options;
    await host.files.makeFolder(folder);
    const file = host.join(folder, 'downloads.json');
    return new DownloadQueue(options, file, await load(host, file));
  }

  private constructor(options: QueueOptions, file: string, entries: Entry[]) {
    this.#options = options;
    this.#file = file;
    this.#entries = entries;
    this.#turn = Math.max(0, ...entries.map(({ turn }) => turn));
  }

  /** Newest first. */
  list(): DownloadItem[] {
    return this.#entries.map(({ request: _request, turn: _turn, ...item }) => item);
  }

  add(request: DownloadRequest): string {
    return this.addAll([request])[0]!;
  }

  /** Adds many at once, such as a playlist. The first one goes first. */
  addAll(requests: DownloadRequest[]): string[] {
    const entries = requests.map((request): Entry => ({
      id: crypto.randomUUID().slice(0, 8),
      url: request.url,
      title: request.title,
      channel: null,
      seconds: null,
      label: '',
      ...FRESH,
      note: null,
      file: null,
      bytes: null,
      savedAt: null,
      picture: null,
      subtitles: [],
      sounds: [],
      chapters: [],
      position: 0,
      playlist: request.playlist ?? null,
      place: request.number?.place ?? null,
      missing: false,
      request,
      turn: (this.#turn += 1),
    }));
    this.#entries.unshift(...entries.toReversed());
    this.#changed();
    this.#next();
    return entries.map(({ id }) => id);
  }

  cancel(id: string): void {
    const running = this.#running.get(id);
    if (running) return running.stop.abort(new Stopped(true));
    const entry = this.#find(id);
    if (entry?.state !== 'waiting') return;
    entry.state = 'cancelled';
    this.#changed();
  }

  cancelAll(): void {
    this.#paused = null;
    for (const entry of this.#entries) {
      if (entry.state === 'waiting') entry.state = 'cancelled';
    }
    this.#changed();
    for (const { stop } of this.#running.values()) stop.abort(new Stopped(true));
  }

  /** Why nothing new is started, when YouTube wants a break. */
  get paused(): Problem | null {
    return this.#paused;
  }

  /** How many wait for nothing but a word: turned away by YouTube, or stopped when SwayDown was closed. */
  get heldUp(): number {
    return this.#entries.filter(isHeldUp).length;
  }

  /** Goes on with all of those, in the order they had. */
  goOn(): void {
    this.#paused = null;
    for (const entry of this.#entries) {
      if (isHeldUp(entry)) Object.assign(entry, FRESH);
    }
    this.#changed();
    this.#next();
  }

  /** Goes on with what was cut off when the app ended or had to rest. What YouTube turned away waits for a word. */
  resume(): void {
    let any = false;
    for (const entry of this.#entries) {
      if (entry.state !== 'cancelled' || !entry.interrupted) continue;
      Object.assign(entry, FRESH);
      any = true;
    }
    if (!any) return;
    this.#changed();
    this.#next();
  }

  retry(id: string, change: { useAccount?: boolean } = {}): void {
    const entry = this.#find(id);
    if (!entry || (entry.state !== 'failed' && entry.state !== 'cancelled')) return;
    Object.assign(entry, FRESH);
    entry.request = { ...entry.request, ...change };
    entry.turn = this.#turn += 1;
    this.#changed();
    this.#next();
  }

  /** Takes something off the list, with all SwayDown kept about it. The saved video stays. */
  async remove(id: string): Promise<void> {
    const running = this.#running.get(id);
    if (running) {
      running.stop.abort(new Stopped(true));
      await running.ended;
    }
    this.#entries = this.#entries.filter((entry) => entry.id !== id);
    this.#changed();
    const { files } = this.#options.host;
    await Promise.all([files.remove(this.#work(id)), files.remove(this.#kept(id))]);
  }

  setPosition(id: string, seconds: number): void {
    const entry = this.#find(id);
    if (!entry) return;
    entry.position = seconds;
    this.#saveSoon();
  }

  /** Notices saved files that were moved, deleted, or brought back. */
  async checkFiles(): Promise<void> {
    const saved = this.#entries.filter(({ state, file }) => state === 'done' && file);
    const { shelf } = this.#options.host;
    const missing = await Promise.all(saved.map(async ({ file }) => !(await shelf.exists(file!))));
    let changed = false;
    saved.forEach((entry, index) => {
      if (entry.missing === missing[index]) return;
      entry.missing = missing[index]!;
      changed = true;
    });
    if (changed) this.#changed();
  }

  /** Starts more at once after that setting was raised. */
  settingsChanged(): void {
    this.#next();
  }

  /** Stops everything for a while. What was fetched so far is kept, and `resume` goes on with it. */
  async rest(): Promise<void> {
    await this.stopAll();
    this.#closing = false;
  }

  /** Stops everything because SwayDown closes. What was fetched so far is kept for next time. */
  async stopAll(): Promise<void> {
    this.#closing = true;
    clearTimeout(this.#nextLater);
    for (const entry of this.#entries) {
      if (entry.state === 'waiting') Object.assign(entry, { state: 'cancelled', interrupted: true });
    }
    const ending = [...this.#running.values()].map(({ stop, ended }) => {
      stop.abort(new Stopped(false));
      return ended;
    });
    await Promise.all(ending);
    await this.#saveNow();
  }

  get active(): number {
    return this.#entries.filter(({ state }) => BUSY.includes(state)).length;
  }

  onChange(listener: () => void): void {
    this.#listeners.add(listener);
  }

  // ---- running

  #next(): void {
    clearTimeout(this.#nextLater);
    if (this.#closing || this.#paused) return;
    const waiting = this.#entries.filter(({ state }) => state === 'waiting').sort((a, b) => a.turn - b.turn);
    for (const entry of waiting) {
      if (this.#running.size >= this.#options.settings().atOnce) return;
      const rest = this.#rest();
      if (rest > 0) {
        this.#nextLater = setTimeout(() => this.#next(), rest);
        return;
      }
      this.#starts.push(Date.now());
      const stop = new AbortController();
      const ended = this.#run(entry, stop.signal).finally(() => {
        this.#running.delete(entry.id);
        this.#next();
      });
      this.#running.set(entry.id, { stop, ended });
    }
  }

  /** How long to wait before asking YouTube for another video. */
  #rest(): number {
    const { free, pause } = this.#options.pace ?? PACE;
    const now = Date.now();
    this.#starts = this.#starts.filter((time) => now - time < HOUR);
    return this.#starts.length < free ? 0 : this.#starts.at(-1)! + pause - now;
  }

  async #run(entry: Entry, signal: AbortSignal): Promise<void> {
    const { files } = this.#options.host;
    try {
      try {
        await this.#download(entry, signal);
      } catch (error) {
        // YouTube changes things now and then. An update usually exists within hours.
        const outdated = error instanceof DownloadProblem && error.problem.kind === 'outdated';
        if (!outdated || signal.aborted || !(await this.#options.update?.())) throw error;
        await this.#download(entry, signal);
      }
      await files.remove(this.#work(entry.id));
      this.#set(entry, { state: 'done', speed: null, savedAt: Date.now() });
    } catch (error) {
      if (!signal.aborted) {
        const why = error instanceof DownloadProblem ? error.problem : explainProblem(String(error));
        // The rest would only be turned away too, and make YouTube more suspicious.
        if (why.kind === 'robot-check' && this.#entries.some(({ state }) => state === 'waiting')) this.#paused = why;
        this.#set(entry, { state: 'failed', speed: null, problem: why });
        return;
      }
      const byPerson = !(signal.reason instanceof Stopped) || signal.reason.byPerson;
      if (byPerson) await files.remove(this.#work(entry.id));
      this.#set(entry, { state: 'cancelled', speed: null, done: 0, interrupted: !byPerson });
    }
  }

  async #download(entry: Entry, signal: AbortSignal): Promise<void> {
    const { tools, host } = this.#options;
    const { files, shelf } = host;
    const { request } = entry;
    const work = this.#work(entry.id);
    this.#set(entry, { state: 'preparing' });
    await files.makeFolder(work);

    const access: Access = { signal };
    let place: Reserved | null = null;
    try {
      if (request.useAccount) {
        access.cookies = host.join(work, 'cookies.txt');
        await files.lock(access.cookies, await tools.cookies());
      }
      const info = await tools.describe(request.url, access);
      signal.throwIfAborted();
      const options = readOptions(info, this.#options.settings().prefer);
      refuseImpossible(options);
      const choice = request.choice && isPossible(options, request.choice) ? request.choice : defaultChoice(options, request.wishes);
      const { title, channel, seconds } = options;
      this.#set(entry, { title, channel, seconds, label: describeChoice(options, choice) });

      place = await this.#reserve(entry, title, options.id);
      await this.#checkRoom(estimateBytes(options, choice), place, work);
      signal.throwIfAborted();

      this.#set(entry, { state: 'downloading' });
      const { inputs, missing } = await tools.fetch(
        { info, options, choice, work, ...access },
        ({ done, total, speed }) => {
          Object.assign(entry, { done, total, speed });
          this.#tell();
        },
        signal,
      );
      // Nothing from here on needs the sign-in.
      if (access.cookies) await files.remove(access.cookies);

      this.#set(entry, { state: 'saving', speed: null });
      const about = { title, channel, date: info.upload_date ?? null, url: options.url };
      await tools.write(inputs, about, options.chapters, place.unfinished, work, signal);
      signal.throwIfAborted();
      const { file, bytes } = await shelf.finish(place);
      place = null;
      this.#set(entry, {
        file,
        bytes,
        note: missing.length ? `YouTube did not give out these subtitles: ${missing.join(', ')}` : null,
        missing: false,
        chapters: options.chapters.map(({ start }) => start),
        sounds: inputs
          .filter(({ kind }) => kind === 'audio')
          .map(({ label, language, codec }) => ({ label: label ?? '', language: language ?? '', playable: codec !== 'Dolby' })),
        ...(await this.#keep(entry.id, info, inputs)),
      });
    } finally {
      if (access.cookies) await files.remove(access.cookies);
      if (place) await shelf.release(place);
    }
  }

  /** Holds on to a free name, so two downloads never take the same one. */
  async #reserve(entry: Entry, title: string, videoId: string): Promise<Reserved> {
    const { subfolder, number } = entry.request;
    const place = number ? `${String(number.place).padStart(String(number.of).length, '0')} - ` : '';
    try {
      return await this.#options.host.shelf.reserve({
        folder: this.#options.settings().folder,
        subfolder: subfolder ? safeFileName(subfolder, 'Playlist') : null,
        name: place + safeFileName(title, videoId),
        ending: '.mkv',
      });
    } catch (error) {
      const known = explainProblem(String(error));
      throw new DownloadProblem(known.kind === 'unknown' ? problem('folder', String(error)) : known);
    }
  }

  /** The parts and the finished file exist side by side for a moment. */
  async #checkRoom(bytes: number | null, place: Reserved, work: string): Promise<void> {
    if (bytes === null) return;
    const { files, shelf } = this.#options.host;
    // Some of them may be there already, from before SwayDown was closed.
    const parts = Math.max(0, bytes - (await files.size(work)));
    const tight = await shelf.tooSmall({ place, bytes, work, parts });
    if (tight) throw new DownloadProblem(problem('disk-full', tight));
  }

  /** Keeps the picture and the subtitles for watching without a connection. Nothing here is worth failing for. */
  async #keep(id: string, info: RawInfo, inputs: MkvInput[]): Promise<Pick<DownloadItem, 'picture' | 'subtitles'>> {
    const { tools, host } = this.#options;
    const folder = this.#kept(id);
    await host.files.makeFolder(folder);
    const attempt = <T>(work: Promise<T>) => work.then(() => true, () => false);

    const image = host.join(folder, 'picture');
    const picture = info.thumbnail && (await attempt(tools.picture(info.thumbnail, image))) ? image : null;
    const subtitles: DownloadItem['subtitles'] = [];
    for (const { kind, path, label, language } of inputs) {
      if (kind !== 'subtitle') continue;
      const file = host.join(folder, `${subtitles.length}.vtt`);
      if (await attempt(tools.subtitle(path, file))) subtitles.push({ label: label ?? '', language: language ?? '', file });
    }
    return { picture, subtitles };
  }

  // ---- the list

  #find(id: string): Entry | undefined {
    return this.#entries.find((entry) => entry.id === id);
  }

  #work(id: string): string {
    return this.#options.host.join(this.#options.folder, 'work', id);
  }

  #kept(id: string): string {
    return this.#options.host.join(this.#options.folder, 'library', id);
  }

  #set(entry: Entry, change: Partial<DownloadItem>): void {
    Object.assign(entry, change);
    this.#changed();
  }

  #changed(): void {
    this.#saveSoon();
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }

  #saveSoon(): void {
    this.#saveLater ??= setTimeout(() => void this.#saveNow(), SAVE_AFTER);
  }

  #saveNow(): Promise<void> {
    clearTimeout(this.#saveLater);
    this.#saveLater = undefined;
    const { host } = this.#options;
    const text = asText(
      this.#entries.map((entry): KeptEntry => ({
        ...entry,
        file: entry.file && host.remember(entry.file),
        picture: entry.picture && host.remember(entry.picture),
        subtitles: entry.subtitles.map((one) => ({ ...one, file: host.remember(one.file) })),
      })),
    );
    // One after the other, or an older list could be the last one written. A full disk is reported by the
    // download itself, and the list is written again at the next change.
    return (this.#saving = this.#saving.then(() => host.files.save(this.#file, text)).catch(() => {}));
  }
}

async function load(host: QueueOptions['host'], file: string): Promise<Entry[]> {
  try {
    const entries = JSON.parse((await host.files.read(file)) ?? '[]') as KeptEntry[];
    return await Promise.all(
      entries.map(async (entry): Promise<Entry> => ({
        ...entry,
        // Lists from before these existed.
        sounds: entry.sounds ?? [],
        chapters: entry.chapters ?? [],
        playlist: entry.playlist ?? null,
        place: entry.place ?? null,
        file: entry.file && (await host.recall(entry.file)),
        picture: entry.picture && (await host.recall(entry.picture)),
        subtitles: await Promise.all(entry.subtitles.map(async (one) => ({ ...one, file: await host.recall(one.file) }))),
        missing: false,
        // After a crash nothing runs any more, whatever the list says.
        ...(BUSY.includes(entry.state) ? { state: 'cancelled', speed: null, interrupted: true } : {}),
      })),
    );
  } catch {
    return [];
  }
}

/** How every try begins. */
const FRESH = { state: 'waiting', done: 0, total: null, speed: null, problem: null, interrupted: false } as const;

function isHeldUp({ state, interrupted, problem: why }: DownloadItem): boolean {
  return (state === 'cancelled' && interrupted) || (state === 'failed' && why?.kind === 'robot-check');
}

/** Some videos can be looked at but not saved. */
export function refuseImpossible(options: VideoOptions): void {
  if (options.live) {
    throw new DownloadProblem(problem('upcoming', 'live', 'This is live right now. It can be downloaded once it is over.'));
  }
  if (options.copyProtected) throw new DownloadProblem(problem('copy-protected', 'every version is copy-protected'));
  if (!options.qualities.length && !options.audio.length) {
    throw new DownloadProblem(problem('unavailable', 'no versions', 'YouTube offers nothing to download for this video.'));
  }
}
