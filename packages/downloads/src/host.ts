// What the downloads need from whoever runs them: Node on a computer, the app itself on a phone.

import type { Cookie } from '../../core/src/cookies.ts';

/** How a program ended. */
export interface Finished {
  /** Null when it was stopped or never started. */
  code: number | null;
  out: string;
  err: string;
  stopped: boolean;
}

export interface RunOptions {
  /** The folder it works in. */
  folder?: string;
  /** Called with every line printed. The lines are then not collected in `out`. */
  onLine?: (line: string) => void;
  /** Ends it, and everything it started, the way Ctrl+C does. */
  signal?: AbortSignal | undefined;
}

/** A path as it is written down, so that it is found again after the app's own folder moved. */
export type Kept = string | { path: string; near: string | null };

export interface Host {
  /** Puts a path together. Nobody else knows what paths look like here. */
  join(...parts: string[]): string;
  remember(path: string): Kept;
  recall(kept: Kept): Promise<string>;

  /** The app's own files. */
  files: {
    /** Null when it is not there. */
    read(path: string): Promise<string | null>;
    /** Whole or not at all: neither a crash nor a full disk leaves half of it. */
    save(path: string, text: string): Promise<void>;
    /** A sign-in. No other program's user can read it. */
    lock(path: string, text: string): Promise<void>;
    /** What is in a folder. Nothing when there is no such folder. */
    names(folder: string): Promise<string[]>;
    makeFolder(path: string): Promise<void>;
    /** Takes away a file, or a folder with all that is in it. */
    remove(path: string): Promise<void>;
    move(from: string, to: string): Promise<void>;
    /** What the files directly in a folder take up. */
    size(folder: string): Promise<number>;
    sha256(path: string): Promise<string>;
  };

  /** The folder with the finished videos, which belongs to the person. */
  shelf: Shelf;

  /** Runs one version of the downloader, which gets to know where its helpers are. */
  downloader(program: string, args: readonly string[], options?: RunOptions): Promise<Finished>;
  /** Runs the small ffmpeg that writes the finished files. */
  media(args: readonly string[], options?: RunOptions): Promise<Finished>;
  /** Puts what an address answers into a file, with nothing about any account. */
  fetch(address: string, file: string): Promise<void>;
  /** The cookies YouTube has set. Asked for only when somebody chose to use their account. */
  cookies(): Promise<Cookie[]>;
}

export interface Shelf {
  /** Picks a free name close to the one wished for, and holds on to it. The folder is made if it is not there. */
  reserve(wish: Wish): Promise<Reserved>;
  /** Puts the finished file where it belongs. Tells where that is, and how many bytes it has. */
  finish(place: Reserved): Promise<{ file: string; bytes: number }>;
  /** Lets go of a name, with whatever was written so far. */
  release(place: Reserved): Promise<void>;
  /** Says what is missing when there is no room. The parts and the finished video exist side by side for a moment. */
  tooSmall(need: { place: Reserved; bytes: number; work: string; parts: number }): Promise<string | null>;
  exists(file: string): Promise<boolean>;
}

export interface Wish {
  folder: string;
  subfolder: string | null;
  name: string;
  ending: string;
}

export interface Reserved {
  /** What it will be called. */
  file: string;
  /** Where to write it until it is finished. */
  unfinished: string;
}

/** For files somebody may want to look into. */
export const asText = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
