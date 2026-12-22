// Puts finished downloads into a data folder, the way SwayDown itself leaves them.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkvArguments, type MkvInput } from '../../packages/core/src/mkv.ts';
import { tools } from '../integration/helpers.ts';
import { root } from './harness.ts';

const media = (name: string) => join(root, 'tests/fixtures/media', name);

const SPANISH: MkvInput = { path: media('sound-es.webm'), kind: 'audio', language: 'es-419', label: 'Spanish (Latin America) (original)', codec: 'Opus' };
const ENGLISH: MkvInput = { path: media('sound-en.m4a'), kind: 'audio', language: 'en-US', label: 'English (United States)', codec: 'AAC' };
export const DOLBY: MkvInput = { path: media('sound-dolby.mp4'), kind: 'audio', language: 'en-US', label: 'English', codec: 'Dolby' };

export interface SavedVideo {
  id: string;
  title: string;
  sounds?: MkvInput[];
  subtitles?: boolean;
  playlist?: string;
  place?: number;
  position?: number;
}

/** Six seconds of a test picture. Newest first, like the real list. */
export function putSavedVideos(data: string, videos: string, saved: SavedVideo[]): string[] {
  const list = saved.map(({ id, title, sounds = [SPANISH, ENGLISH], subtitles = true, playlist = null, place = null, position = 0 }, index) => {
    const file = join(videos, `${title}.mkv`);
    const inputs: MkvInput[] = [{ path: media('picture.mp4'), kind: 'video' }, ...sounds];
    const made = spawnSync(tools.media, mkvArguments(inputs, { title, channel: 'Blender', date: null, url: `https://www.youtube.com/watch?v=${id}` }, null, file), { encoding: 'utf8' });
    if (!existsSync(file)) throw new Error(made.stderr);
    const kept = join(data, 'downloads', 'library', id);
    mkdirSync(kept, { recursive: true });
    copyFileSync(media('thumbnail.jpg'), join(kept, 'picture'));
    const text = readFileSync(media('en.srt'), 'utf8').replaceAll('\r', '').replaceAll(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2');
    writeFileSync(join(kept, '0.vtt'), `WEBVTT\n\n${text}`);
    return {
      id, url: `https://www.youtube.com/watch?v=${id}`, title, channel: 'Blender', seconds: 6, label: '1080p', state: 'done', done: 0, total: null, speed: null,
      problem: null, note: null, interrupted: false, file, bytes: 60_000, savedAt: 1_790_000_000_000 - index, picture: join(kept, 'picture'),
      subtitles: subtitles ? [{ label: 'English', language: 'en', file: join(kept, '0.vtt') }] : [],
      sounds: sounds.map(({ label, language, codec }) => ({ label, language, playable: codec !== 'Dolby' })),
      position, playlist, place, missing: false, request: { url: '', title, wishes: {} }, turn: saved.length - index,
    };
  });
  writeFileSync(join(data, 'downloads', 'downloads.json'), JSON.stringify(list));
  return list.map(({ file }) => file);
}
