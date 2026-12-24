// What the downloads need, from the app: files, programs, and the person's folder.

import type { Finished, Host, Kept, RunOptions } from '../../../packages/downloads/src/host.ts';
import type { DownloadItem } from '../../../packages/downloads/src/queue.ts';
import browser, { type Port } from './browser.ts';

/** Every question has a number, and its answers have the same. */
interface Answer {
  id: number;
  value?: unknown;
  error?: string;
  /** A program printed something. It is not over yet. */
  line?: string;
}

/** What the app says about itself at the beginning. */
export interface About {
  /** The app's own folder for everything about downloads. */
  home: string;
  usualFolder: string;
  /** Whether the phone has a part of its own for AV1. */
  playsAv1: boolean;
  downloader: { path: string; version: string };
}

/** A saved video as the app's player needs it. */
export interface SavedVideo extends Pick<DownloadItem, 'id' | 'title' | 'channel' | 'seconds' | 'label' | 'picture' | 'position' | 'chapters' | 'playlist'> {
  file: string;
  /** What comes after and before it in its playlist. */
  next: string | null;
  previous: string | null;
}

export interface AppHost extends Host {
  about(): Promise<About>;
  /** Takes an archive apart. */
  unpack(archive: string, folder: string): Promise<void>;
  /** What a folder is called, for people. */
  nameOf(folder: string): Promise<string>;
  /** What a notification says about the downloads, and whether they have to go on without anybody looking. */
  busy(now: { active: number; title: string; done: number; total: number; saved: number }): Promise<void>;
  /** The saved videos, for the app's own player and its list without internet. */
  saved(list: SavedVideo[]): Promise<void>;
  /** Plays one of them. */
  watch(id: string): Promise<void>;
  /** Asks for what older versions of Android want to be asked before something is saved in a folder. */
  mayWrite(folder: string): Promise<void>;
  /** Lets somebody pick another folder. Null when they changed their mind. */
  pickFolder(): Promise<string | null>;
  /** Hands a saved video to another app. */
  openElsewhere(file: string): Promise<void>;
  /** A small picture, as an address that holds all of it. */
  picture(path: string): Promise<string | null>;
}

export function appHost(line: Port<object, Answer> = browser.runtime.connectNative('downloads')): AppHost {
  let last = 0;
  const waiting = new Map<number, { done(value: unknown): void; failed(problem: Error): void; onLine: ((line: string) => void) | undefined }>();
  line.onMessage.addListener(({ id, value, error, line: said }) => {
    const one = waiting.get(id);
    if (!one) return;
    if (said !== undefined) return one.onLine?.(said);
    waiting.delete(id);
    if (error === undefined) one.done(value);
    else one.failed(new Error(error));
  });

  function ask<T>(what: string, about: object = {}, { onLine, signal }: Pick<RunOptions, 'onLine' | 'signal'> = {}): Promise<T> {
    const id = (last += 1);
    const answer = new Promise<unknown>((done, failed) => waiting.set(id, { done, failed, onLine }));
    line.postMessage({ id, what, ...about });
    const stop = () => line.postMessage({ id: (last += 1), what: 'stop', which: id });
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
    return answer.finally(() => signal?.removeEventListener('abort', stop)) as Promise<T>;
  }
  const run = (what: string, words: readonly string[], { folder, onLine, signal }: RunOptions = {}, more: object = {}) =>
    ask<Finished>(what, { ...more, words, ...(folder ? { folder } : {}), lines: Boolean(onLine) }, { onLine, signal });

  return {
    join: (...parts) => parts.join('/'),
    // The app's own folder never moves here, and the person's files have addresses instead of paths.
    remember: (path) => path,
    recall: async (kept: Kept) => (typeof kept === 'string' ? kept : kept.path),

    files: {
      read: (path) => ask('read', { path }),
      save: (path, text) => ask('save', { path, text }),
      // Android keeps the whole folder from others.
      lock: (path, text) => ask('save', { path, text }),
      names: (path) => ask('names', { path }),
      makeFolder: (path) => ask('makeFolder', { path }),
      remove: (path) => ask('remove', { path }),
      move: (from, to) => ask('move', { from, to }),
      size: (path) => ask('size', { path }),
      sha256: (path) => ask('sha256', { path }),
    },

    shelf: {
      async reserve({ folder, subfolder, name, ending }) {
        const unfinished = await ask<string>('reserve', { folder, ...(subfolder === null ? {} : { subfolder }), name: name + ending });
        return { file: name + ending, unfinished };
      },
      finish: ({ unfinished }) => ask('finish', { unfinished }),
      release: ({ unfinished }) => ask('release', { unfinished }),
      tooSmall: ({ place, bytes, parts }) => ask('tooSmall', { unfinished: place.unfinished, bytes: Math.ceil(bytes), parts: Math.ceil(parts) }),
      exists: (path) => ask('exists', { path }),
    },

    downloader: (program, args, options) => run('downloader', args, options, { program }),
    media: (args, options) => run('media', args, options),
    fetch: (address, path) => ask('fetch', { address, path }),
    // Everything YouTube itself would be sent.
    cookies: () => browser.cookies.getAll({ url: 'https://www.youtube.com/' }),

    about: () => ask('about'),
    unpack: (path, folder) => ask('unpack', { path, folder }),
    nameOf: (folder) => ask('nameOf', { folder }),
    busy: (now) => ask('busy', now),
    saved: (list) => ask('saved', { list }),
    watch: (id) => ask('watch', { which: id }),
    mayWrite: (folder) => ask('mayWrite', { folder }),
    pickFolder: () => ask('pickFolder'),
    openElsewhere: (path) => ask('openElsewhere', { path }),
    picture: (path) => ask('picture', { path }),
  };
}
