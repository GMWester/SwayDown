// The list of downloads: what runs when, what has been saved, and what can be tried again.

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { access as canReach, mkdir, readdir, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultChoice, describeChoice, estimateBytes, isPossible } from '../../../../../packages/core/src/choices.ts';
import { distinctName, safeFileName } from '../../../../../packages/core/src/file-names.ts';
import type { MkvAbout, MkvInput } from '../../../../../packages/core/src/mkv.ts';
import { explainProblem, problem, type Problem } from '../../../../../packages/core/src/problems.ts';
import type { Preferences } from '../../../../../packages/core/src/settings.ts';
import { readOptions, type Choice, type Prefer, type RawInfo, type VideoOptions } from '../../../../../packages/core/src/video-options.ts';
import { move, saveJson } from '../files.ts';
import { clearWork, DownloadProblem, type Access, type Downloader } from './downloader.ts';
import { findAgain, remember, type Whereabouts } from './media-files.ts';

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
  /** Where the list, unfinished parts and pictures are kept. */
  folder: string;
  /** The app's own folder. Files are also remembered by their way from here. */
  root: string;
  tools: QueueTools;
  settings(): { folder: string; atOnce: number; prefer: Prefer };
  /** Looks for a newer downloader. True when it found one. */
  update?(): Promise<boolean>;
  /** Room left on the disk that holds a folder, in bytes. */
  free?(folder: string): Promise<number>;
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
type Kept = Omit<Entry, 'file' | 'picture' | 'subtitles'> & {
  file: Whereabouts | string | null;
  picture: Whereabouts | string | null;
  subtitles: { label: string; language: string; file: Whereabouts | string }[];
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
  #nextLater: NodeJS.Timeout | undefined;
  #saveLater: NodeJS.Timeout | undefined;

  constructor(options: QueueOptions) {
    this.#options = options;
    mkdirSync(options.folder, { recursive: true });
    this.#file = join(options.folder, 'downloads.json');
    this.#entries = this.#load();
    this.#turn = Math.max(0, ...this.#entries.map(({ turn }) => turn));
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
      id: randomUUID().slice(0, 8),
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
    await Promise.all([clearWork(this.#work(id)), clearWork(this.#kept(id))]);
  }

  setPosition(id: string, seconds: number): void {
    const entry = this.#find(id);
    if (!entry) return;
    entry.position = seconds;
    this.#saveLater ??= setTimeout(() => this.#saveNow(), SAVE_AFTER);
  }

  /** Notices saved files that were moved, deleted, or brought back. */
  async checkFiles(): Promise<void> {
    const saved = this.#entries.filter(({ state, file }) => state === 'done' && file);
    const missing = await Promise.all(saved.map(({ file }) => canReach(file!).then(() => false, () => true)));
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
    this.#saveNow();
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
    try {
      try {
        await this.#download(entry, signal);
      } catch (error) {
        // YouTube changes things now and then. An update usually exists within hours.
        const outdated = error instanceof DownloadProblem && error.problem.kind === 'outdated';
        if (!outdated || signal.aborted || !(await this.#options.update?.())) throw error;
        await this.#download(entry, signal);
      }
      await clearWork(this.#work(entry.id));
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
      if (byPerson) await clearWork(this.#work(entry.id));
      this.#set(entry, { state: 'cancelled', speed: null, done: 0, interrupted: !byPerson });
    }
  }

  async #download(entry: Entry, signal: AbortSignal): Promise<void> {
    const { tools } = this.#options;
    const { request } = entry;
    const work = this.#work(entry.id);
    this.#set(entry, { state: 'preparing' });
    await mkdir(work, { recursive: true });

    const access: Access = { signal };
    let unfinished: string | null = null;
    try {
      if (request.useAccount) {
        access.cookies = join(work, 'cookies.txt');
        await writeFile(access.cookies, await tools.cookies(), { mode: 0o600 });
      }
      const info = await tools.describe(request.url, access);
      signal.throwIfAborted();
      const options = readOptions(info, this.#options.settings().prefer);
      refuseImpossible(options);
      const choice = request.choice && isPossible(options, request.choice) ? request.choice : defaultChoice(options, request.wishes);
      const { title, channel, seconds } = options;
      this.#set(entry, { title, channel, seconds, label: describeChoice(options, choice) });

      const { folder, file } = await this.#reserve(entry, title, options.id);
      unfinished = `${file}.part`;
      await this.#checkRoom(estimateBytes(options, choice), folder, work);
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

      this.#set(entry, { state: 'saving', speed: null });
      const about = { title, channel, date: info.upload_date ?? null, url: options.url };
      await tools.write(inputs, about, options.chapters, unfinished, work, signal);
      signal.throwIfAborted();
      await move(unfinished, file);
      unfinished = null;
      this.#set(entry, {
        file,
        bytes: (await stat(file)).size,
        note: missing.length ? `YouTube did not give out these subtitles: ${missing.join(', ')}` : null,
        missing: false,
        sounds: inputs
          .filter(({ kind }) => kind === 'audio')
          .map(({ label, language, codec }) => ({ label: label ?? '', language: language ?? '', playable: codec !== 'Dolby' })),
        ...(await this.#keep(entry.id, info, inputs)),
      });
    } finally {
      if (access.cookies) await rm(access.cookies, { force: true });
      if (unfinished) await rm(unfinished, { force: true });
    }
  }

  /** Picks a free name and holds on to it, so two downloads never take the same one. */
  async #reserve(entry: Entry, title: string, videoId: string): Promise<{ folder: string; file: string }> {
    const { subfolder, number } = entry.request;
    const base = this.#options.settings().folder;
    const folder = subfolder ? join(base, safeFileName(subfolder, 'Playlist')) : base;
    const place = number ? `${String(number.place).padStart(String(number.of).length, '0')} - ` : '';
    try {
      await mkdir(folder, { recursive: true });
      const taken = (name: string) => existsSync(join(folder, name)) || existsSync(join(folder, `${name}.part`));
      const file = join(folder, distinctName(place + safeFileName(title, videoId), '.mkv', taken));
      writeFileSync(`${file}.part`, '', { flag: 'wx' });
      return { folder, file };
    } catch (error) {
      const known = explainProblem(String(error));
      throw new DownloadProblem(known.kind === 'unknown' ? problem('folder', String(error)) : known);
    }
  }

  /** The parts and the finished file exist side by side for a moment. */
  async #checkRoom(bytes: number | null, folder: string, work: string): Promise<void> {
    if (bytes === null) return;
    const free = this.#options.free ?? roomLeft;
    // Some of them may be there already, from before SwayDown was closed.
    const parts = Math.max(0, bytes - (await sizeOf(work)));
    const [one, other] = await Promise.all([stat(folder), stat(work)]);
    const needs = one.dev === other.dev ? [[folder, bytes + parts] as const] : [[folder, bytes] as const, [work, parts] as const];
    for (const [place, needed] of needs) {
      if ((await free(place)) < needed) throw new DownloadProblem(problem('disk-full', `${needed} bytes needed in ${place}`));
    }
  }

  /** Keeps the picture and the subtitles for watching without a connection. Nothing here is worth failing for. */
  async #keep(id: string, info: RawInfo, inputs: MkvInput[]): Promise<Pick<DownloadItem, 'picture' | 'subtitles'>> {
    const { tools } = this.#options;
    const folder = this.#kept(id);
    await mkdir(folder, { recursive: true });
    const attempt = <T>(work: Promise<T>) => work.then(() => true, () => false);

    const image = join(folder, 'picture');
    const picture = info.thumbnail && (await attempt(tools.picture(info.thumbnail, image))) ? image : null;
    const subtitles: DownloadItem['subtitles'] = [];
    for (const { kind, path, label, language } of inputs) {
      if (kind !== 'subtitle') continue;
      const file = join(folder, `${subtitles.length}.vtt`);
      if (await attempt(tools.subtitle(path, file))) subtitles.push({ label: label ?? '', language: language ?? '', file });
    }
    return { picture, subtitles };
  }

  // ---- the list

  #find(id: string): Entry | undefined {
    return this.#entries.find((entry) => entry.id === id);
  }

  #work(id: string): string {
    return join(this.#options.folder, 'work', id);
  }

  #kept(id: string): string {
    return join(this.#options.folder, 'library', id);
  }

  #set(entry: Entry, change: Partial<DownloadItem>): void {
    Object.assign(entry, change);
    this.#changed();
  }

  #changed(): void {
    this.#saveLater ??= setTimeout(() => this.#saveNow(), SAVE_AFTER);
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }

  #saveNow(): void {
    clearTimeout(this.#saveLater);
    this.#saveLater = undefined;
    try {
      const { root } = this.#options;
      saveJson(
        this.#file,
        this.#entries.map((entry): Kept => ({
          ...entry,
          file: entry.file && remember(root, entry.file),
          picture: entry.picture && remember(root, entry.picture),
          subtitles: entry.subtitles.map((one) => ({ ...one, file: remember(root, one.file) })),
        })),
      );
    } catch {
      // A full disk is reported by the download itself. The list is written again at the next change.
    }
  }

  #load(): Entry[] {
    try {
      const { root } = this.#options;
      const entries = JSON.parse(readFileSync(this.#file, 'utf8')) as Kept[];
      return entries.map((entry): Entry => ({
        ...entry,
        // Lists from before these existed.
        sounds: entry.sounds ?? [],
        playlist: entry.playlist ?? null,
        place: entry.place ?? null,
        file: findAgain(root, entry.file),
        picture: findAgain(root, entry.picture),
        subtitles: entry.subtitles.map((one) => ({ ...one, file: findAgain(root, one.file) })),
        missing: false,
        // After a crash nothing runs any more, whatever the list says.
        ...(BUSY.includes(entry.state) ? { state: 'cancelled', speed: null, interrupted: true } : {}),
      }));
    } catch {
      return [];
    }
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

/** What the files in a folder take up. */
async function sizeOf(folder: string): Promise<number> {
  const names = await readdir(folder);
  const sizes = await Promise.all(names.map((name) => stat(join(folder, name)).then(({ size }) => size, () => 0)));
  return sizes.reduce((sum, size) => sum + size, 0);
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
