// The whole way from "Download" to a finished .mkv, with the real tools.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { defaultSettings } from '../../packages/core/src/settings.ts';
import { Downloader } from '../../packages/downloads/src/downloader.ts';
import { toWebVtt, writeMkv } from '../../packages/downloads/src/media-tool.ts';
import { DownloadQueue } from '../../packages/downloads/src/queue.ts';
import { host, lookInside, program, temp, until } from './helpers.ts';
import { startVideoServer } from './video-server.ts';

let server: Awaited<ReturnType<typeof startVideoServer>>;
before(async () => void (server = await startVideoServer()));
after(() => server.down());

async function make(folder = temp('queue'), save = temp('videos')) {
  const downloader = new Downloader({ host, program, cache: temp('cache'), retries: 1 });
  const queue = await DownloadQueue.open({
    folder,
    host,
    settings: () => ({ folder: save, atOnce: 2, prefer: 'smallest' }),
    tools: {
      describe: async () => server.video(),
      fetch: (job, progress, signal) => downloader.fetch(job, progress, signal),
      write: (inputs, about, chapters, output, work, signal) => writeMkv(host, inputs, about, chapters, output, work, signal),
      subtitle: (input, output) => toWebVtt(host, input, output),
      picture: async (url, file) => writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer())),
      cookies: async () => '',
    },
  });
  return { queue, folder, save };
}

const wishes = { ...defaultSettings().downloads.last, audioLanguages: ['original', 'en'], subtitleLanguages: ['en', 'es'], automaticSubtitles: true };

test('saves a dubbed video with subtitles, and all that is needed to watch it offline', { timeout: 30_000 }, async () => {
  const { queue, folder, save } = await make();
  const id = queue.add({ url: 'x', title: 'x', wishes });
  const item = () => queue.list().find((one) => one.id === id)!;
  await until(() => ['done', 'failed'].includes(item().state), 'it to finish', 25_000);
  assert.equal(item().problem, null);
  assert.deepEqual(readdirSync(save), ['Un vídeo doblado.mkv']);
  const { streams, chapters } = lookInside(item().file!);
  assert.deepEqual(streams.map(({ kind, language }) => `${kind} ${language ?? ''}`.trim()), ['video', 'audio spa', 'audio eng', 'subtitle eng', 'subtitle spa']);
  assert.equal(chapters.length, 2);
  assert.equal(item().label, '1080p, Spanish and English, 2 subtitles');
  assert.deepEqual(readFileSync(item().picture!), readFileSync('tests/fixtures/media/thumbnail.jpg'));
  assert.deepEqual(item().subtitles.map(({ label }) => label), ['English', 'Spanish (automatic)']);
  assert.match(readFileSync(item().subtitles[1]!.file, 'utf8'), /Hola/);
  assert.deepEqual(readdirSync(join(folder, 'work')), []);
});

test('goes on after SwayDown was closed in the middle', { timeout: 40_000 }, async () => {
  server.moods.set('sound-es.webm', 'slow');
  server.asked.length = 0;
  const first = await make();
  const id = first.queue.add({ url: 'x', title: 'x', wishes });
  const work = join(first.folder, 'work', id);
  const arrived = () => {
    try {
      const half = readdirSync(work).find((name) => name.startsWith('251-1') && name.endsWith('.part'));
      return half ? statSync(join(work, half)).size : 0;
    } catch {
      return 0;
    }
  };
  await until(() => server.asked.some(({ path }) => path === 'sound-es.webm'), 'the sound to begin', 15_000);
  // Long enough for a few kilobytes, far too short for all of it.
  await new Promise((done) => setTimeout(done, 900));
  await first.queue.stopAll();
  assert.deepEqual(readdirSync(first.save), [], 'no half film is left where films go');
  // The downloader keeps the last bit in memory and saves it when it is asked to stop. Windows has
  // no way to ask, so there that bit, up to 128 KB, is fetched again.
  const asksFirst = process.platform !== 'win32';
  if (asksFirst) assert.ok(arrived() > 1000, 'what had arrived is kept');

  server.moods.clear();
  server.asked.length = 0;
  const second = await make(first.folder, first.save);
  second.queue.retry(id);
  const item = () => second.queue.list().find((one) => one.id === id)!;
  await until(() => ['done', 'failed'].includes(item().state), 'it to finish', 20_000);
  assert.equal(item().state, 'done');
  assert.ok(!server.asked.some(({ path }) => path === 'picture.mp4'), 'what was complete is not fetched again');
  if (asksFirst) assert.ok(server.asked.some(({ path, range }) => path === 'sound-es.webm' && /^bytes=[1-9]/.test(range ?? '')));
  assert.equal(lookInside(item().file!).streams.length, 5);
});

test('goes on when a part was complete at the very moment SwayDown was closed', { timeout: 40_000 }, async () => {
  server.moods.set('sound-es.webm', 'crawl');
  server.asked.length = 0;
  const first = await make();
  const id = first.queue.add({ url: 'x', title: 'x', wishes });
  await until(() => server.asked.some(({ path }) => path === 'sound-es.webm'), 'the sound to begin', 15_000);
  await first.queue.stopAll();
  // All of it is there. Only its name still says otherwise.
  writeFileSync(join(first.folder, 'work', id, '251-1.webm.part'), readFileSync('tests/fixtures/media/sound-es.webm'));

  server.moods.clear();
  const second = await make(first.folder, first.save);
  second.queue.retry(id);
  const item = () => second.queue.list().find((one) => one.id === id)!;
  await until(() => ['done', 'failed'].includes(item().state), 'it to finish', 20_000);
  assert.deepEqual(item().problem, null);
  assert.equal(lookInside(item().file!).streams.length, 5);
});
