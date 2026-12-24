// The downloads as the phone runs them: every question goes over a line to the app and comes back later.
// Here Node stands in for the app, with the same programs a computer has.

import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { Port } from '../../apps/android/extension/browser.ts';
import { appHost, type AppHost } from '../../apps/android/extension/host.ts';
import { nodeHost } from '../../apps/desktop/src/main/downloads/node-host.ts';
import { defaultSettings } from '../../packages/core/src/settings.ts';
import { Downloader } from '../../packages/downloads/src/downloader.ts';
import { toWebVtt, writeMkv } from '../../packages/downloads/src/media-tool.ts';
import { DownloadQueue } from '../../packages/downloads/src/queue.ts';
import { lookInside, program, temp, tools, until } from './helpers.ts';
import { startVideoServer } from './video-server.ts';

let server: Awaited<ReturnType<typeof startVideoServer>>;
before(async () => void (server = await startVideoServer()));
after(() => server.down());

type Question = Record<string, any> & { id: number; what: string };

/** Answers as the app does (`Host.kt`), and says what was asked. */
function app(movies: string, own: string) {
  const node = nodeHost({ root: '/', tools });
  const { files, shelf } = node;
  const running = new Map<number, AbortController>();
  const wishes = new Map<string, { folder: string; subfolder: string | null; name: string }>();
  const asked: string[] = [];
  let listener: (answer: any) => void = () => {};

  const tell = async (question: Question): Promise<unknown> => {
    const { what, path } = question;
    switch (what) {
      case 'read': return files.read(path);
      case 'save': return files.save(path, question['text']);
      case 'names': return files.names(path);
      case 'makeFolder': return files.makeFolder(path);
      case 'remove': return files.remove(path);
      case 'move': return files.move(question['from'], question['to']);
      case 'size': return files.size(path);
      case 'fetch': return node.fetch(question['address'], path);
      case 'reserve': {
        const unfinished = join(own, 'unfinished', `${question.id}.mkv`);
        mkdirSync(join(own, 'unfinished'), { recursive: true });
        wishes.set(unfinished, { folder: movies, subfolder: question['subfolder'] ?? null, name: question['name'] });
        return unfinished;
      }
      case 'finish': {
        const { folder, subfolder, name } = wishes.get(question['unfinished'])!;
        const place = await shelf.reserve({ folder, subfolder, name: name.replace(/\.mkv$/, ''), ending: '.mkv' });
        writeFileSync(place.unfinished, readFileSync(question['unfinished']));
        await files.remove(question['unfinished']);
        const { file, bytes } = await shelf.finish(place);
        return { file, bytes };
      }
      case 'release': return files.remove(question['unfinished']);
      case 'tooSmall': return question['bytes'] > 1e12 ? 'far too large' : null;
      case 'exists': return shelf.exists(path);
      default: throw new Error(`Nobody knows what "${what}" means`);
    }
  };

  const line: Port<object, any> = {
    name: 'downloads',
    onDisconnect: { addListener() {} },
    onMessage: { addListener: (hear) => void (listener = hear) },
    postMessage(message) {
      // What goes over the line is only text.
      const question = JSON.parse(JSON.stringify(message)) as Question;
      const { id, what } = question;
      asked.push(what);
      const answer = (more: object) => setTimeout(() => listener(JSON.parse(JSON.stringify({ id, ...more }))), 1);
      if (what === 'stop') return void running.get(question['which'])?.abort();
      if (what === 'downloader' || what === 'media') {
        const stop = new AbortController();
        running.set(id, stop);
        const options = { signal: stop.signal, ...(question['folder'] ? { folder: question['folder'] } : {}), ...(question['lines'] ? { onLine: (line: string) => void answer({ line }) } : {}) };
        const end = what === 'media' ? node.media(question['words'], options) : node.downloader(question['program'], question['words'], options);
        return void end.then((value) => answer({ value }));
      }
      tell(question).then((value) => answer({ value: value ?? null }), (error: unknown) => answer({ error: String(error) }));
    },
  };
  return { line, asked };
}

async function make(own = temp('phone'), movies = temp('movies')) {
  const { line, asked } = app(movies, own);
  const host: AppHost = appHost(line);
  const downloader = new Downloader({ host, program, cache: own, retries: 1 });
  const queue = await DownloadQueue.open({
    host,
    folder: join(own, 'downloads'),
    settings: () => ({ folder: 'Movies/SwayDown', atOnce: 2, prefer: 'smallest' }),
    tools: {
      describe: async () => server.video(),
      fetch: (job, progress, signal) => downloader.fetch(job, progress, signal),
      write: (inputs, about, chapters, output, work, signal) => writeMkv(host, inputs, about, chapters, output, work, signal),
      subtitle: (input, output) => toWebVtt(host, input, output),
      picture: (url, file) => host.fetch(url, file),
      cookies: async () => '',
    },
  });
  const item = (id: string) => queue.list().find((one) => one.id === id)!;
  return { host, queue, item, own, movies, asked };
}

const wishes = { ...defaultSettings().downloads.last, audioLanguages: ['original', 'en'], subtitleLanguages: ['en', 'es'], automaticSubtitles: true };

test('saves a dubbed video with subtitles over the line to the app', { timeout: 30_000 }, async () => {
  const { queue, item, own, movies } = await make();
  let furthest = 0;
  queue.onChange(() => (furthest = Math.max(furthest, queue.list()[0]?.done ?? 0)));
  const id = queue.add({ url: 'x', title: 'x', wishes, playlist: 'A list', subfolder: 'A list', number: { place: 2, of: 12 } });
  await until(() => ['done', 'failed'].includes(item(id).state), 'it to finish', 25_000);
  assert.equal(item(id).problem, null);
  assert.deepEqual(readdirSync(join(movies, 'A list')), ['02 - Un vídeo doblado.mkv']);
  const { streams, chapters } = lookInside(item(id).file!);
  assert.deepEqual(streams.map(({ kind, language }) => `${kind} ${language ?? ''}`.trim()), ['video', 'audio spa', 'audio eng', 'subtitle eng', 'subtitle spa']);
  assert.equal(chapters.length, 2);
  assert.ok(furthest > 0, 'the progress comes over the line, too');
  assert.deepEqual(readdirSync(join(own, 'unfinished')), []);
  assert.deepEqual(readdirSync(join(own, 'downloads', 'work')), []);
});

test('stopped in the middle it tells the programs, and goes on with what it has', { timeout: 40_000 }, async () => {
  server.moods.set('sound-es.webm', 'slow');
  const first = await make();
  const id = first.queue.add({ url: 'x', title: 'x', wishes });
  await until(() => first.item(id).done > 0, 'something to arrive', 20_000);
  await first.queue.stopAll();
  assert.ok(first.asked.includes('stop'));
  server.moods.clear();

  const again = await make(first.own, first.movies);
  assert.equal(again.queue.heldUp, 1);
  again.queue.goOn();
  await until(() => ['done', 'failed'].includes(again.item(id).state), 'it to finish', 25_000);
  assert.equal(again.item(id).problem, null);
  assert.deepEqual(readdirSync(first.movies), ['Un vídeo doblado.mkv']);
});

test('what goes wrong in the app is explained like everything else', async () => {
  const { host } = await make();
  await assert.rejects(host.nameOf('x'), /Nobody knows/);
});
