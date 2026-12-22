import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Downloader, DownloadProblem } from '../../apps/desktop/src/main/downloads/downloader.ts';
import { toWebVtt, writeMkv } from '../../apps/desktop/src/main/downloads/media-tool.ts';
import { readFileSync } from 'node:fs';
import { readOptions } from '../../packages/core/src/video-options.ts';
import { lookInside, temp, tools, until } from './helpers.ts';
import { startVideoServer } from './video-server.ts';

let server: Awaited<ReturnType<typeof startVideoServer>>;
before(async () => void (server = await startVideoServer()));
after(() => server.down());

const make = (retries = 3) => new Downloader({ tools: () => tools, cache: temp('cache'), retries });

/** Whether any program still works in a folder. */
const busy = (folder: string) => {
  try {
    return execFileSync('pgrep', ['-f', folder], { encoding: 'utf8' }).trim() !== '';
  } catch {
    return false;
  }
};

const isOffline = (error: unknown) => {
  assert.ok(error instanceof DownloadProblem, String(error));
  assert.equal(error.problem.kind, 'offline', error.problem.detail);
  return true;
};

const everything = (info = server.video()) => {
  const options = readOptions(info, 'smallest');
  return { info, options, choice: { video: '137', audio: ['251-1', '140-0'], subtitles: options.subtitles.map(({ key }) => key) } };
};

test('fetches every chosen part and writes them into one mkv', { timeout: 30_000 }, async () => {
  const work = temp('work');
  const { info, options, choice } = everything();
  const seen: { done: number; total: number | null }[] = [];
  const { inputs, missing } = await make().fetch({ info, options, choice, work }, (progress) => seen.push(progress), AbortSignal.timeout(25_000));

  assert.deepEqual(missing, []);
  assert.deepEqual(inputs.map(({ kind, language, label }) => ({ kind, language, label })), [
    { kind: 'video', language: undefined, label: undefined },
    { kind: 'audio', language: 'es-419', label: 'Spanish (Latin America) (original)' },
    { kind: 'audio', language: 'en-US', label: 'English (United States)' },
    { kind: 'subtitle', language: 'en', label: 'English' },
    { kind: 'subtitle', language: 'es', label: 'Spanish (automatic)' },
  ]);
  const total = info.formats!.reduce((sum, { filesize }) => sum + filesize!, 0);
  assert.equal(seen.at(-1)!.done, total);
  assert.equal(seen.at(-1)!.total, total);
  assert.ok(seen.every(({ done }, index) => index === 0 || done >= seen[index - 1]!.done), 'it never seems to go backwards');

  const output = join(temp('out'), 'film.mkv');
  await writeMkv(tools.media, inputs, { title: options.title, channel: options.channel, date: '20261222', url: options.url }, options.chapters, output, work);
  const inside = lookInside(output);
  assert.deepEqual(inside.streams, [
    { kind: 'video', codec: 'h264', language: null, title: null, isDefault: true },
    { kind: 'audio', codec: 'opus', language: 'spa', title: 'Spanish (Latin America) (original)', isDefault: true },
    { kind: 'audio', codec: 'aac', language: 'eng', title: 'English (United States)', isDefault: false },
    { kind: 'subtitle', codec: 'subrip', language: 'eng', title: 'English', isDefault: false },
    { kind: 'subtitle', codec: 'subrip', language: 'spa', title: 'Spanish (automatic)', isDefault: false },
  ], inside.raw);
  assert.deepEqual(inside.chapters, [{ start: 0, end: 3, title: 'Inicio' }, { start: 3, end: 6, title: 'Fin' }]);
  assert.equal(inside.title, 'Un vídeo doblado');
  assert.ok(Math.abs(inside.seconds - 6) < 0.2, `${inside.seconds} seconds long`);
});

test('downloads nothing through an account unless told to', { timeout: 30_000 }, async () => {
  server.asked.length = 0;
  const { info, options, choice } = everything();
  await make().fetch({ info, options, choice: { ...choice, subtitles: [] }, work: temp('work') }, () => {}, AbortSignal.timeout(25_000));
  assert.deepEqual([...new Set(server.asked.map(({ cookie }) => cookie))], [null]);
});

test('an old video in one piece keeps its sound', { timeout: 30_000 }, async () => {
  const info = server.combined();
  const options = readOptions(info, 'smallest');
  const { inputs } = await make().fetch({ info, options, choice: { video: '18', audio: [], subtitles: [] }, work: temp('work') }, () => {}, AbortSignal.timeout(25_000));
  assert.deepEqual(inputs.map(({ kind }) => kind), ['both']);
  const output = join(temp('out'), 'old.mkv');
  await writeMkv(tools.media, inputs, { title: 'Old', channel: null, date: null, url: 'x' }, [], output, temp('work'));
  assert.deepEqual(lookInside(output).streams.map(({ kind }) => kind), ['video', 'audio']);
});

test('sound alone becomes an mkv too', { timeout: 30_000 }, async () => {
  const { info, options } = everything();
  const { inputs } = await make().fetch({ info, options, choice: { video: null, audio: ['251-1'], subtitles: [] }, work: temp('work') }, () => {}, AbortSignal.timeout(25_000));
  const output = join(temp('out'), 'sound.mkv');
  await writeMkv(tools.media, inputs, { title: 'Sound', channel: null, date: null, url: 'x' }, [], output, temp('work'));
  assert.deepEqual(lookInside(output).streams.map(({ kind }) => kind), ['audio']);
});

test('a connection that breaks halfway is picked up where it stopped', { timeout: 30_000 }, async () => {
  server.moods.set('sound-es.webm', 'drop-once');
  server.asked.length = 0;
  const { info, options } = everything();
  const { inputs } = await make().fetch({ info, options, choice: { video: null, audio: ['251-1'], subtitles: [] }, work: temp('work') }, () => {}, AbortSignal.timeout(25_000));
  server.moods.clear();
  const ranges = server.asked.filter(({ path }) => path === 'sound-es.webm').map(({ range }) => range);
  assert.ok(ranges.some((range) => /^bytes=[1-9]/.test(range ?? '')), `asked for ${ranges.join(', ')}`);
  assert.deepEqual(readFileSync(inputs[0]!.path), readFileSync('tests/fixtures/media/sound-es.webm'), 'and nothing is missing or doubled');
});

test('subtitles that cannot be had do not cost the video', { timeout: 30_000 }, async () => {
  server.moods.set('es.srt', 'forbidden');
  const { info, options, choice } = everything();
  const { inputs, missing } = await make(0).fetch({ info, options, choice, work: temp('work') }, () => {}, AbortSignal.timeout(25_000));
  server.moods.clear();
  assert.deepEqual(missing, ['Spanish (automatic)']);
  assert.deepEqual(inputs.map(({ label }) => label).filter(Boolean), ['Spanish (Latin America) (original)', 'English (United States)', 'English']);
});

test('stopping leaves no program running', { timeout: 30_000, skip: process.platform === 'win32' }, async () => {
  server.moods.set('picture.mp4', 'slow');
  const work = temp('work');
  const { info, options, choice } = everything();
  const stop = new AbortController();
  const fetching = make().fetch({ info, options, choice: { ...choice, subtitles: [] }, work }, () => {}, stop.signal);
  const outcome = fetching.then(() => 'finished', (error: unknown) => error);
  await until(() => readdirSync(work).some((name) => name.endsWith('.part')), 'the download to begin');
  assert.equal(busy(work), true);
  const started = performance.now();
  stop.abort();
  assert.ok((await outcome) instanceof DOMException);
  assert.ok(performance.now() - started < 2500);
  assert.equal(busy(work), false);
  server.moods.clear();
});

test('says what is wrong when the server cannot be reached', { timeout: 30_000 }, async () => {
  const { info, options } = everything();
  await server.down();
  try {
    await assert.rejects(
      make(0).fetch({ info, options, choice: { video: null, audio: ['251-1'], subtitles: [] }, work: temp('work') }, () => {}, AbortSignal.timeout(25_000)),
      isOffline,
    );
  } finally {
    await server.up();
  }
});

test('describes a video it is given the address of, and explains when it cannot', { timeout: 30_000 }, async () => {
  const downloader = make(0);
  const address = server.video().formats!.find(({ format_id }) => format_id === '137')!.url!;
  const info = await downloader.describe(address);
  assert.equal(info.id, 'picture');
  assert.equal(info.title, 'picture');
  await assert.rejects(downloader.describe('https://127.0.0.1:1/nothing'), isOffline);
});

test('makes subtitles the built-in player can show', { timeout: 10_000 }, async () => {
  const output = join(temp('vtt'), 'en.vtt');
  await toWebVtt(tools.media, 'tests/fixtures/media/en.srt', output);
  assert.match(readFileSync(output, 'utf8').replaceAll('\r', ''), /^WEBVTT\n\n00:00\.500 --> 00:02\.000\nHello there\n/);
  assert.equal(existsSync(output), true);
});
