// Asks YouTube about videos and fetches their parts, by running yt-dlp.

import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { MkvInput } from '../../../../../packages/core/src/mkv.ts';
import { explainProblem, type Problem } from '../../../../../packages/core/src/problems.ts';
import { parseProgress, PROGRESS_TEMPLATE } from '../../../../../packages/core/src/progress.ts';
import { selectedInfo, type Choice, type RawInfo, type VideoOptions } from '../../../../../packages/core/src/video-options.ts';
import { startTool, type Finished, type ToolPaths } from './processes.ts';

/** A failure with an explanation that can be shown to a person. */
export class DownloadProblem extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.message);
    this.name = 'DownloadProblem';
    this.problem = problem;
  }
}

export interface DownloaderOptions {
  /** Asked for every time, because the downloader gets replaced by newer versions. */
  tools(): ToolPaths;
  /** Where it remembers how YouTube's player works, so it need not find out every time. */
  cache: string;
  retries?: number;
}

export interface Access {
  /** A cookie file. Without one, nothing about any account is sent. */
  cookies?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface FetchJob extends Access {
  info: RawInfo;
  options: VideoOptions;
  choice: Choice;
  /** A folder of its own for the unfinished parts. Used again when the same job is retried. */
  work: string;
}

export interface FetchProgress {
  done: number;
  total: number | null;
  speed: number | null;
}

export interface Fetched {
  inputs: MkvInput[];
  /** Subtitles YouTube would not hand out. */
  missing: string[];
}

export interface Playlist {
  title: string;
  entries: { id: string; title: string; seconds: number | null; available: boolean }[];
}

export class Downloader {
  readonly #options: DownloaderOptions;

  constructor(options: DownloaderOptions) {
    this.#options = options;
  }

  /** Everything a video can be saved as. */
  async describe(url: string, access: Access = {}): Promise<RawInfo> {
    const info = await this.#ask(['--no-playlist', '-J', '--', url], access);
    return info as RawInfo;
  }

  /** The videos in a playlist, without looking into each of them. */
  async describePlaylist(url: string, access: Access = {}): Promise<Playlist> {
    const list = (await this.#ask(['--yes-playlist', '--flat-playlist', '-J', '--', url], access)) as {
      title?: string;
      entries?: ({ id: string; title?: string; duration?: number | null } | null)[];
    };
    return {
      title: list.title ?? 'Playlist',
      entries: (list.entries ?? [])
        .filter((entry) => entry !== null)
        .map(({ id, title, duration }) => ({
          id,
          title: title ?? id,
          seconds: duration ?? null,
          // YouTube keeps a place for videos that are gone.
          available: !/^\[(private|deleted) video\]$/i.test(title ?? ''),
        })),
    };
  }

  /** Puts a sign-in where the downloader can read it, for as long as one question takes. */
  async lend(cookies: string): Promise<{ file: string; takeBack(): Promise<void> }> {
    const file = join(this.#options.cache, `sign-in-${randomUUID()}.txt`);
    await writeFile(file, cookies, { mode: 0o600 });
    return { file, takeBack: () => rm(file, { force: true }) };
  }

  /** Fetches the chosen parts, each into a file of its own. */
  async fetch(job: FetchJob, onProgress: (progress: FetchProgress) => void, signal: AbortSignal): Promise<Fetched> {
    const { info, options, choice, work } = job;
    await mkdir(work, { recursive: true });
    const source = join(work, 'info.json');
    await writeFile(source, JSON.stringify(selectedInfo(info, choice)));
    const parts = [...(choice.video ? [choice.video] : []), ...choice.audio];
    const access = { ...job, signal };

    // By themselves, so that YouTube refusing a subtitle does not cost the whole video.
    if (choice.subtitles.length) {
      await this.#run(
        ['--load-info-json', source, '--skip-download', '--ignore-errors', '--write-subs', '--sub-langs', 'all',
          '-f', parts.join('/'), '-o', 'subtitle:sub.%(ext)s'],
        access, { cwd: work },
      );
    }

    const progress = trackProgress(options, parts, onProgress);
    const result = await this.#run(
      ['--load-info-json', source, '-f', parts.join(','), '-o', '%(format_id)s.%(ext)s', '--fixup', 'never', '--no-mtime',
        '--concurrent-fragments', '4', '--newline', '--progress', '--progress-template', PROGRESS_TEMPLATE],
      access, { cwd: work, onLine: progress },
    );
    if (result.code !== 0) throw new DownloadProblem(explainProblem(result.err));
    return this.#collect(job);
  }

  async #collect({ options, choice, work }: FetchJob): Promise<Fetched> {
    const files = (await readdir(work)).filter((name) => !/\.(part|ytdl|json|txt)(-|$)/.test(name));
    const find = (start: string) => {
      const name = files.find((file) => file.startsWith(`${start}.`));
      return name ? join(work, name) : null;
    };
    const need = (id: string) => {
      const path = find(id);
      if (!path) throw new DownloadProblem(explainProblem(`Part ${id} was not downloaded`));
      return path;
    };

    const inputs: MkvInput[] = [];
    if (choice.video) {
      const combined = !choice.audio.length && options.qualities.some(({ formatId, hasAudio }) => formatId === choice.video && hasAudio);
      inputs.push({ path: need(choice.video), kind: combined ? 'both' : 'video' });
    }
    for (const id of choice.audio) {
      const track = options.audio.find(({ qualities }) => qualities.some(({ formatId }) => formatId === id));
      const codec = track?.qualities.find(({ formatId }) => formatId === id)?.codec ?? 'Other';
      inputs.push({ path: need(id), kind: 'audio', language: track?.language ?? null, label: track?.label ?? '', codec });
    }
    const missing: string[] = [];
    choice.subtitles.forEach((key, index) => {
      const track = options.subtitles.find((one) => one.key === key);
      const path = find(`sub.s${index}`);
      if (path) inputs.push({ path, kind: 'subtitle', language: track?.language ?? null, label: track?.label ?? '' });
      else missing.push(track?.label ?? key);
    });
    return { inputs, missing };
  }

  async #ask(args: string[], access: Access): Promise<unknown> {
    const result = await this.#run(args, access);
    if (result.code !== 0) throw new DownloadProblem(explainProblem(result.err));
    try {
      const answer: unknown = JSON.parse(result.out);
      if (answer && typeof answer === 'object') return answer;
    } catch {
      // Falls through to the same explanation.
    }
    throw new DownloadProblem(explainProblem(result.err || 'Failed to extract anything'));
  }

  async #run(
    args: string[],
    { cookies, signal }: Access,
    options: { cwd?: string; onLine?: (line: string) => void } = {},
  ): Promise<Finished> {
    signal?.throwIfAborted();
    const { downloader, engine, media } = this.#options.tools();
    const { cache, retries = 10 } = this.#options;
    const tool = startTool(
      downloader,
      [
        // Nothing from this computer's own yt-dlp, if it has one.
        '--ignore-config', '--no-plugin-dirs',
        ...(cookies ? ['--cookies', cookies] : ['--no-cookies', '--no-cookies-from-browser']),
        '--js-runtimes', `node:${engine}`,
        '--ffmpeg-location', dirname(media),
        '--cache-dir', cache,
        '--socket-timeout', '20', '--retries', String(retries), '--fragment-retries', String(retries),
        '--extractor-retries', String(Math.min(retries, 3)), '--file-access-retries', '3',
        '--color', 'never',
        ...args,
      ],
      // Makes SwayDown's own program act as the JavaScript engine the downloader needs.
      { ...options, env: { ELECTRON_RUN_AS_NODE: '1' } },
    );
    const stop = () => void tool.stop();
    signal?.addEventListener('abort', stop, { once: true });
    const result = await tool.done;
    signal?.removeEventListener('abort', stop);
    signal?.throwIfAborted();
    return result;
  }
}

/** Adds the parts up to one number that only ever grows. */
function trackProgress(options: VideoOptions, parts: string[], tell: (progress: FetchProgress) => void) {
  const sizes = new Map<string, number | null>(parts.map((id) => [id, null]));
  for (const { formatId, bytes } of [...options.qualities, ...options.audio.flatMap(({ qualities }) => qualities)]) {
    if (sizes.has(formatId)) sizes.set(formatId, bytes);
  }
  const done = new Map<string, number>();
  let furthest = 0;
  return (line: string) => {
    const progress = parseProgress(line);
    if (!progress || !sizes.has(progress.formatId)) return;
    if (progress.total !== null) sizes.set(progress.formatId, progress.total);
    done.set(progress.formatId, progress.done);
    const all = [...sizes.values()];
    furthest = Math.max(furthest, [...done.values()].reduce((sum, bytes) => sum + bytes, 0));
    tell({
      done: furthest,
      total: all.includes(null) ? null : all.reduce<number>((sum, bytes) => sum + (bytes ?? 0), 0),
      speed: progress.speed,
    });
  };
}

/** Removes everything a job left behind. */
export async function clearWork(work: string): Promise<void> {
  await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
