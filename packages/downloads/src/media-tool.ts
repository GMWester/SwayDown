// Writes the finished files, by running the small ffmpeg that comes with SwayDown.

import { chaptersText, mkvArguments, type MkvAbout, type MkvInput } from '../../core/src/mkv.ts';
import { explainProblem } from '../../core/src/problems.ts';
import type { VideoOptions } from '../../core/src/video-options.ts';
import { DownloadProblem } from './downloader.ts';
import type { Host } from './host.ts';

export async function writeMkv(
  host: Pick<Host, 'join' | 'files' | 'media'>,
  inputs: readonly MkvInput[],
  about: MkvAbout,
  chapters: VideoOptions['chapters'],
  output: string,
  work: string,
  signal?: AbortSignal,
): Promise<void> {
  let chaptersFile: string | null = null;
  if (chapters.length) {
    await host.files.makeFolder(work);
    chaptersFile = host.join(work, 'chapters.txt');
    await host.files.save(chaptersFile, chaptersText(chapters));
  }
  await run(host, mkvArguments(inputs, about, chaptersFile, output), signal);
}

/** The built-in player shows subtitles in this form only. */
export async function toWebVtt(host: Pick<Host, 'media'>, input: string, output: string): Promise<void> {
  await run(host, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-i', input, '-f', 'webvtt', output]);
}

async function run(host: Pick<Host, 'media'>, args: string[], signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const result = await host.media(args, { signal });
  signal?.throwIfAborted();
  if (result.code !== 0) throw new DownloadProblem(explainProblem(result.err));
}
