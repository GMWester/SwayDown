// Writes the finished files, by running the small ffmpeg that comes with SwayDown.

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chaptersText, mkvArguments, type MkvAbout, type MkvInput } from '../../../../../packages/core/src/mkv.ts';
import { explainProblem } from '../../../../../packages/core/src/problems.ts';
import type { VideoOptions } from '../../../../../packages/core/src/video-options.ts';
import { DownloadProblem } from './downloader.ts';
import { startTool } from './processes.ts';

export async function writeMkv(
  media: string,
  inputs: readonly MkvInput[],
  about: MkvAbout,
  chapters: VideoOptions['chapters'],
  output: string,
  work: string,
  signal?: AbortSignal,
): Promise<void> {
  let chaptersFile: string | null = null;
  if (chapters.length) {
    await mkdir(work, { recursive: true });
    chaptersFile = join(work, 'chapters.txt');
    await writeFile(chaptersFile, chaptersText(chapters));
  }
  await run(media, mkvArguments(inputs, about, chaptersFile, output), signal);
}

/** The built-in player shows subtitles in this form only. */
export async function toWebVtt(media: string, input: string, output: string): Promise<void> {
  await run(media, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', input, '-f', 'webvtt', output]);
}

async function run(media: string, args: string[], signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const tool = startTool(media, args);
  const stop = () => void tool.stop();
  signal?.addEventListener('abort', stop, { once: true });
  const result = await tool.done;
  signal?.removeEventListener('abort', stop);
  signal?.throwIfAborted();
  if (result.code !== 0) throw new DownloadProblem(explainProblem(result.err));
}
