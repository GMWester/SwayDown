import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readOptions, selectedInfo, type Prefer } from '../../packages/core/src/video-options.ts';
import { copyProtected, dubbed, fourK, live, nothing, onlyCombined, short } from '../fixtures/info.ts';

const labels = (list: { label: string }[]) => list.map(({ label }) => label);

test('lists each quality once, best first', () => {
  const { qualities } = readOptions(fourK(), 'smallest');
  assert.deepEqual(labels(qualities), ['2160p60', '1440p60', '1080p60', '720p60', '720p', '480p', '360p', '240p', '144p']);
  assert.deepEqual(qualities[0], {
    formatId: '401', label: '2160p60', lines: 2160, fps: 60, hdr: false, upscaled: false, codec: 'AV1',
    bytes: Math.round(669.04 * 1024 * 1024), hasAudio: false,
  });
});

test('picks the smallest files, or the ones that play everywhere', () => {
  const picked = (prefer: Prefer) =>
    Object.fromEntries(readOptions(fourK(), prefer).qualities.map(({ label, formatId }) => [label, formatId]));
  assert.deepEqual(
    ['2160p60', '1080p60', '720p', '360p'].map((label) => picked('smallest')[label]),
    ['401', '399', '136', '396'],
  );
  assert.deepEqual(
    ['2160p60', '1440p60', '1080p60', '720p60', '360p'].map((label) => picked('compatible')[label]),
    ['315', '308', '299', '298', '134'],
  );
  // On a phone with nothing built in for AV1.
  const without = readOptions(fourK(), 'smallest-without-av1').qualities;
  assert.ok(without.every(({ codec }) => codec !== 'AV1'), JSON.stringify(without.map(({ label, codec }) => [label, codec])));
  assert.equal(without.find(({ label }) => label === '1080p60')!.codec, 'VP9');
});

test('names a tall video the way YouTube does', () => {
  assert.deepEqual(labels(readOptions(short(), 'smallest').qualities), ['1080p60', '720p60']);
});

test('keeps HDR apart, and says when a picture was enlarged by a computer', () => {
  const { qualities } = readOptions(dubbed(), 'smallest');
  assert.deepEqual(labels(qualities), ['2160p AI-upscaled', '1080p60 HDR', '1080p', '720p']);
  assert.equal(qualities.find(({ label }) => label === '1080p')!.formatId, '137', 'the real one, although the enlarged one is smaller');
});

test('offers every language, the original first', () => {
  const { audio } = readOptions(dubbed(), 'smallest');
  assert.deepEqual(labels(audio), ['Spanish (Latin America) (original)', 'English (United States)', 'Japanese', 'Spanish (Latin America), described']);
  assert.deepEqual(audio.map(({ original }) => original), [true, false, false, false]);
  assert.deepEqual(audio[0]!.qualities.map(({ formatId }) => formatId), ['251-1', '140-1']);
  assert.deepEqual(readOptions(dubbed(), 'compatible').audio[0]!.qualities.map(({ formatId }) => formatId), ['140-1', '251-1']);
});

test('one language needs no "original"', () => {
  const { audio } = readOptions(fourK(), 'smallest');
  assert.deepEqual(labels(audio), ['English']);
  assert.equal(audio[0]!.original, true);
  assert.equal(readOptions(short(), 'smallest').audio[0]!.label, 'Original sound', 'and a language nobody noted is not made up');
});

test('offers the qualities of a sound track, with surround that SwayDown can play itself', () => {
  assert.deepEqual(labels(readOptions(fourK(), 'smallest').audio[0]!.qualities), [
    '129 kbps Opus', '129 kbps AAC', '50 kbps Opus', 'Surround, 388 kbps AAC', 'Surround, 195 kbps AAC',
    'Surround, 384 kbps Dolby', 'Stable volume, 129 kbps Opus', 'Stable volume, 49 kbps AAC',
  ]);
});

test('tells written captions from automatic and translated ones', () => {
  const { subtitles } = readOptions(dubbed(), 'smallest');
  assert.deepEqual(
    subtitles.map(({ label, language, automatic, translated }) => ({ label, language, automatic, translated })),
    [
      { label: 'English', language: 'en', automatic: false, translated: false },
      { label: 'Portuguese (Brazil)', language: 'pt-BR', automatic: false, translated: false },
      { label: 'Spanish (automatic)', language: 'es', automatic: true, translated: false },
      { label: 'English (automatic translation)', language: 'en', automatic: true, translated: true },
      { label: 'French (automatic translation)', language: 'fr', automatic: true, translated: true },
    ],
  );
  assert.equal(new Set(subtitles.map(({ key }) => key)).size, subtitles.length);
});

test('reads the rest of what the panel shows', () => {
  const { id, title, channel, seconds, url, chapters, live: isLive } = readOptions(dubbed(), 'smallest');
  assert.deepEqual({ id, title, channel, seconds, url, isLive }, {
    id: 'dubbedVideo', title: 'Un vídeo doblado', channel: 'Blender', seconds: 635, url: 'https://www.youtube.com/watch?v=dubbedVideo', isLive: false,
  });
  assert.deepEqual(chapters, [{ start: 0, end: 60, title: 'Inicio' }, { start: 60, end: 635, title: 'Fin' }]);
});

test('an old video with everything in one piece is still a choice', () => {
  const { qualities, audio, subtitles } = readOptions(onlyCombined(), 'smallest');
  assert.deepEqual(qualities.map(({ label, hasAudio, formatId }) => ({ label, hasAudio, formatId })), [{ label: '240p', hasAudio: true, formatId: '18' }]);
  assert.deepEqual([audio, subtitles], [[], []]);
});

test('videos with nothing to offer give empty lists, never an error', () => {
  for (const info of [copyProtected(), nothing()]) {
    const { qualities, audio, subtitles } = readOptions(info, 'smallest');
    assert.deepEqual([qualities, audio, subtitles], [[], [], []], info.title);
  }
  assert.equal(readOptions(copyProtected(), 'smallest').copyProtected, true);
  assert.equal(readOptions(nothing(), 'smallest').copyProtected, false);
  assert.equal(readOptions(nothing(), 'smallest').title, 'emptyVideo1', 'something to call it by');
  assert.equal(readOptions(live(), 'smallest').live, true);
});

test('hands the downloader exactly the chosen parts', () => {
  const options = readOptions(dubbed(), 'smallest');
  const spanish = options.subtitles.find(({ label }) => label === 'Spanish (automatic)')!;
  const english = options.subtitles.find(({ label }) => label === 'English')!;
  const info = selectedInfo(dubbed(), { video: '137', audio: ['251-1', '251-0'], subtitles: [english.key, spanish.key] });
  assert.deepEqual(info.formats!.map(({ format_id }) => format_id).sort(), ['137', '251-0', '251-1']);
  assert.deepEqual(Object.keys(info.subtitles!), ['s0', 's1']);
  assert.match(info.subtitles!['s0']![0]!.url, /lang=en&fmt=srt/);
  assert.match(info.subtitles!['s1']![0]!.url, /lang=es&fmt=srt/);
  assert.equal(info.subtitles!['s0']!.length, 1);
  assert.deepEqual(info.automatic_captions, {});
  assert.equal(info.id, 'dubbedVideo');
});
