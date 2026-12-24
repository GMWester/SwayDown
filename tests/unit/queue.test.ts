import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nodeHost } from '../../apps/desktop/src/main/downloads/node-host.ts';
import type { MkvInput } from '../../packages/core/src/mkv.ts';
import { explainProblem } from '../../packages/core/src/problems.ts';
import { defaultSettings } from '../../packages/core/src/settings.ts';
import type { RawInfo } from '../../packages/core/src/video-options.ts';
import { DownloadProblem, type FetchJob, type FetchProgress } from '../../packages/downloads/src/downloader.ts';
import { DownloadQueue, type DownloadRequest, type QueueTools } from '../../packages/downloads/src/queue.ts';
import { copyProtected, dubbed, fourK, live, nothing } from '../fixtures/info.ts';

const temp = (name: string) => mkdtempSync(join(tmpdir(), `sway-${name}-`));
const wishes = defaultSettings().downloads.last;
const offline = () => new DownloadProblem(explainProblem('getaddrinfo failed'));

async function until<T>(check: () => T, what: string): Promise<NonNullable<T>> {
  for (let i = 0; i < 400; i += 1) {
    const value = check();
    if (value) return value as NonNullable<T>;
    await new Promise((done) => setTimeout(done, 5));
  }
  throw new Error(`Gave up waiting for ${what}`);
}

/** A downloader whose fetching goes on until the test says how it ends. */
async function make(options: { folder?: string; save?: string; atOnce?: number; tools?: Partial<QueueTools>; free?: number; updates?: () => Promise<boolean>; pace?: { free: number; pause: number }; root?: string } = {}) {
  const folder = options.folder ?? temp('queue');
  const save = options.save ?? temp('videos');
  const running: { job: FetchJob; progress: (progress: FetchProgress) => void; finish(inputs?: MkvInput[]): void; fail(error: Error): void; cookiesSeen: string | null }[] = [];
  const asked: string[] = [];
  const tools: QueueTools = {
    describe: async (url) => {
      asked.push(url);
      return { ...fourK(), webpage_url: url, title: /v=(\w+)/.exec(url)?.[1] ?? 'Title' };
    },
    fetch: (job, progress, signal) =>
      new Promise((done, failed) => {
        mkdirSync(job.work, { recursive: true });
        writeFileSync(join(job.work, '399.mp4'), 'part');
        const cookiesSeen = job.cookies ? readFileSync(job.cookies, 'utf8') : null;
        if (job.cookies && process.platform !== 'win32') assert.equal(statSync(job.cookies).mode & 0o077, 0, 'nobody else can read the sign-in');
        signal.addEventListener('abort', () => failed(signal.reason as Error));
        running.push({ job, progress, cookiesSeen, fail: failed, finish: (inputs = [{ path: join(job.work, '399.mp4'), kind: 'video' }]) => done({ inputs, missing: [] }) });
      }),
    write: async (_inputs, _about, _chapters, output) => writeFileSync(output, 'finished film'),
    subtitle: async (_input, output) => writeFileSync(output, 'WEBVTT'),
    picture: async (_url, file) => writeFileSync(file, 'jpg'),
    cookies: async () => 'the sign-in',
    ...options.tools,
  };
  const queue = await DownloadQueue.open({
    folder,
    host: nodeHost({ root: options.root ?? folder, free: async () => options.free ?? Infinity }),
    tools,
    settings: () => ({ folder: save, atOnce: options.atOnce ?? 2, prefer: 'smallest' }),
    ...(options.updates ? { update: options.updates } : {}),
    ...(options.pace ? { pace: options.pace } : {}),
  });
  const add = (id: string, more: Partial<DownloadRequest> = {}) => queue.add({ url: `https://www.youtube.com/watch?v=${id}`, title: id, wishes, ...more });
  const item = (id: string) => queue.list().find((one) => one.id === id)!;
  return { queue, add, item, running, asked, folder, save, tools };
}

test('saves a video and remembers all it needs to show it later', async () => {
  const { queue, add, item, running, folder, save } = await make();
  const id = add('first');
  const job = await until(() => running[0], 'the download to start');
  job.progress({ done: 25, total: 100, speed: 10 });
  assert.deepEqual({ state: item(id).state, done: item(id).done, total: item(id).total, speed: item(id).speed }, { state: 'downloading', done: 25, total: 100, speed: 10 });
  job.finish();
  await until(() => item(id).state === 'done', 'it to finish');
  const { file, bytes, title, channel, seconds, picture, label } = item(id);
  assert.equal(file, join(save, 'first.mkv'));
  assert.equal(readFileSync(file!, 'utf8'), 'finished film');
  assert.deepEqual({ bytes, title, channel, seconds, label }, { bytes: 13, title: 'first', channel: 'Blender', seconds: 635, label: '1080p60' });
  assert.equal(readFileSync(picture!, 'utf8'), 'jpg');
  assert.deepEqual(readdirSync(save), ['first.mkv'], 'nothing else is left in the folder');
  assert.equal(existsSync(join(folder, 'work', id)), false);
  await queue.stopAll();
});

test('runs as many at once as allowed, in the order they were added', async () => {
  const { add, item, running, queue } = await make({ atOnce: 2 });
  const ids = ['a', 'b', 'c', 'd'].map((id) => add(id));
  await until(() => running.length === 2, 'two to start');
  await new Promise((done) => setTimeout(done, 30));
  assert.deepEqual(ids.map((id) => item(id).state), ['downloading', 'downloading', 'waiting', 'waiting']);
  running[0]!.finish();
  await until(() => running.length === 3, 'the third to start');
  assert.match(running[2]!.job.info.webpage_url!, /v=c$/);
  await queue.stopAll();
});

test('two videos with the same title do not overwrite each other, even at the same time', async () => {
  const { add, item, running, save, queue } = await make({ tools: { describe: async () => ({ ...fourK(), title: 'Same: title?' }) } });
  writeFileSync(join(save, 'Same - title.mkv'), 'an older file');
  const ids = [add('a'), add('b')];
  await until(() => running.length === 2, 'both to start');
  running.forEach((job) => job.finish());
  await until(() => ids.every((id) => item(id).state === 'done'), 'both to finish');
  assert.deepEqual(readdirSync(save).sort(), ['Same - title (2).mkv', 'Same - title (3).mkv', 'Same - title.mkv']);
  assert.equal(readFileSync(join(save, 'Same - title.mkv'), 'utf8'), 'an older file');
  await queue.stopAll();
});

test('uses the exact choice when the video still has it, and the wishes behind it otherwise', async () => {
  const { add, running, queue } = await make({ atOnce: 3 });
  add('exact', { choice: { video: '136', audio: ['140'], subtitles: [] } });
  add('gone', { choice: { video: '9999', audio: ['140'], subtitles: [] }, wishes: { ...wishes, maxHeight: 480 } });
  add('wishes', { wishes: { ...wishes, maxHeight: 'audio' } });
  await until(() => running.length === 3, 'all to start');
  const picked = Object.fromEntries(running.map(({ job }) => [/v=(\w+)/.exec(job.info.webpage_url!)![1], job.choice.video]));
  assert.deepEqual(picked, { exact: '136', gone: '397', wishes: null });
  await queue.stopAll();
});

test('a playlist goes into its own folder, numbered', async () => {
  const { add, item, running, save, queue } = await make();
  const id = add('song', { subfolder: 'My: list', number: { place: 7, of: 120 } });
  (await until(() => running[0], 'it to start')).finish();
  await until(() => item(id).state === 'done', 'it to finish');
  assert.equal(item(id).file, join(save, 'My - list', '007 - song.mkv'));
  await queue.stopAll();
});

test('cancelling removes every trace, and it can be tried again', async () => {
  const { add, item, running, folder, save, queue } = await make();
  const id = add('film');
  await until(() => running[0], 'it to start');
  queue.cancel(id);
  await until(() => item(id).state === 'cancelled', 'it to stop');
  assert.deepEqual(readdirSync(save), []);
  assert.equal(existsSync(join(folder, 'work', id)), false);
  queue.retry(id);
  (await until(() => running[1], 'it to start again')).finish();
  await until(() => item(id).state === 'done', 'it to finish');
  await queue.stopAll();
});

test('something waiting can be cancelled before it starts', async () => {
  const { add, item, running, queue } = await make({ atOnce: 1 });
  add('a');
  const id = add('b');
  await until(() => running.length === 1, 'the first to start');
  queue.cancel(id);
  assert.equal(item(id).state, 'cancelled');
  running[0]!.finish();
  await new Promise((done) => setTimeout(done, 40));
  assert.equal(running.length, 1);
  await queue.stopAll();
});

test('after a lost connection the parts are kept, and trying again goes on from there', async () => {
  const { add, item, running, folder, save, queue } = await make();
  const id = add('film');
  (await until(() => running[0], 'it to start')).fail(offline());
  await until(() => item(id).state === 'failed', 'it to fail');
  assert.equal(item(id).problem?.kind, 'offline');
  assert.deepEqual(readdirSync(save), []);
  assert.equal(existsSync(join(folder, 'work', id, '399.mp4')), true);
  queue.retry(id);
  const again = await until(() => running[1], 'it to start again');
  assert.equal(again.job.work, running[0]!.job.work);
  assert.equal(item(id).problem, null);
  await queue.stopAll();
});

test('the list survives a restart, and what was cut off can go on', async () => {
  const first = await make();
  const done = first.add('done');
  (await until(() => first.running[0], 'it to start')).finish();
  await until(() => first.item(done).state === 'done', 'it to finish');
  const cut = first.add('cut');
  const waiting = first.add('waiting');
  await until(() => first.running.length === 3, 'the others to start');
  await first.queue.stopAll();

  const second = await make({ folder: first.folder, save: first.save });
  assert.deepEqual(second.queue.list().map(({ id, state }) => [id, state]), [[waiting, 'cancelled'], [cut, 'cancelled'], [done, 'done']]);
  assert.equal(second.item(cut).interrupted, true);
  assert.equal(second.running.length, 0, 'nothing starts by itself');
  assert.equal(existsSync(join(first.folder, 'work', cut)), true);
  second.queue.retry(cut);
  (await until(() => second.running[0], 'it to go on')).finish();
  await until(() => second.item(cut).state === 'done', 'it to finish');
  await second.queue.stopAll();
});

test('a list that got damaged does not stop the app', async () => {
  const folder = temp('queue');
  writeFileSync(join(folder, 'downloads.json'), '[{"id": 1');
  assert.deepEqual((await make({ folder })).queue.list(), []);
});

test('removing takes it off the list, with its picture, and leaves the video', async () => {
  const { add, item, running, queue } = await make();
  const id = add('film');
  (await until(() => running[0], 'it to start')).finish();
  await until(() => item(id).state === 'done', 'it to finish');
  const { file, picture } = item(id);
  await queue.remove(id);
  assert.deepEqual(queue.list(), []);
  assert.equal(existsSync(file!), true);
  assert.equal(existsSync(picture!), false);
});

test('the sign-in is used only when somebody said so, and never stays behind', async () => {
  let given = 0;
  const { add, item, running, folder, queue } = await make({ tools: { cookies: async () => `sign-in ${(given += 1)}` } });
  add('open');
  await until(() => running[0], 'it to start');
  assert.equal(running[0]!.cookiesSeen, null);
  assert.equal(given, 0);
  const id = add('private', { useAccount: true });
  (await until(() => running[1], 'the private one to start')).finish();
  assert.equal(running[1]!.cookiesSeen, 'sign-in 1');
  await until(() => item(id).state === 'done', 'it to finish');
  assert.deepEqual(readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => /cookie/i.test(name)), []);
  await queue.stopAll();
});

test('a video that needs an account says so, and can be tried again with it', async () => {
  const { add, item, running, queue } = await make({
    tools: {
      describe: async (_url, { cookies } = {}) => {
        if (!cookies) throw new DownloadProblem(explainProblem('Private video'));
        return fourK();
      },
    },
  });
  const id = add('private');
  await until(() => item(id).state === 'failed', 'it to fail');
  assert.equal(item(id).problem?.kind, 'needs-account');
  queue.retry(id, { useAccount: true });
  await until(() => running[0], 'it to start');
  assert.equal(running[0]!.cookiesSeen, 'the sign-in');
  await queue.stopAll();
});

const refused: [what: string, info: RawInfo, kind: string][] = [
  ['a live stream', live(), 'upcoming'],
  ['a copy-protected film', copyProtected(), 'copy-protected'],
  ['a video with nothing to save', nothing(), 'unavailable'],
];
for (const [what, info, kind] of refused) {
  test(`explains why ${what} cannot be saved`, async () => {
    const { add, item, running } = await make({ tools: { describe: async () => info } });
    const id = add('x');
    await until(() => item(id).state === 'failed', 'it to fail');
    assert.equal(item(id).problem?.kind, kind);
    assert.equal(running.length, 0);
  });
}

test('says at once when there is no room, instead of after an hour', async () => {
  const { add, item, running } = await make({ free: 1000 });
  const id = add('big');
  await until(() => item(id).state === 'failed', 'it to fail');
  assert.equal(item(id).problem?.kind, 'disk-full');
  assert.equal(running.length, 0);
});

test('makes the folder again when it is gone, and explains when it cannot', async () => {
  const base = temp('videos');
  const gone = await make({ save: join(base, 'deleted', 'videos') });
  const id = gone.add('a');
  (await until(() => gone.running[0], 'it to start')).finish();
  await until(() => gone.item(id).state === 'done', 'it to finish');

  writeFileSync(join(base, 'a file'), '');
  const wrong = await make({ save: join(base, 'a file', 'videos') });
  const other = wrong.add('b');
  await until(() => wrong.item(other).state === 'failed', 'it to fail');
  assert.equal(wrong.item(other).problem?.kind, 'folder');
});

test('when YouTube changed something, it looks for an update once and tries again', async () => {
  let updates = 0;
  const { add, item, running, queue } = await make({ updates: async () => (updates += 1) > 0 });
  const id = add('film');
  const outdated = () => new DownloadProblem(explainProblem('HTTP Error 403: Forbidden'));
  (await until(() => running[0], 'it to start')).fail(outdated());
  (await until(() => running[1], 'the second try')).fail(outdated());
  await until(() => item(id).state === 'failed', 'it to give up');
  assert.equal(updates, 1);
  assert.equal(running.length, 2);
  await queue.stopAll();
});

test('mentions subtitles it could not get', async () => {
  const { add, item, queue } = await make({
    tools: {
      describe: async () => dubbed(),
      fetch: async ({ work }) => {
        mkdirSync(work, { recursive: true });
        writeFileSync(join(work, 'sub.s0.srt'), 'x');
        return { inputs: [{ path: join(work, 'sub.s0.srt'), kind: 'subtitle', language: 'en', label: 'English' }], missing: ['French (automatic translation)'] };
      },
    },
  });
  const id = add('film');
  await until(() => item(id).state === 'done', 'it to finish');
  assert.match(item(id).note!, /French \(automatic translation\)/);
  assert.deepEqual(item(id).subtitles.map(({ label, language }) => ({ label, language })), [{ label: 'English', language: 'en' }]);
  assert.equal(readFileSync(item(id).subtitles[0]!.file, 'utf8'), 'WEBVTT');
  await queue.stopAll();
});

test('tells about every change', async () => {
  const { add, item, running, queue } = await make();
  const heard: string[] = [];
  queue.onChange(() => heard.push(queue.list()[0]?.state ?? 'none'));
  const id = add('film');
  (await until(() => running[0], 'it to start')).finish();
  await until(() => item(id).state === 'done', 'it to finish');
  assert.deepEqual([...new Set(heard)], ['waiting', 'preparing', 'downloading', 'saving', 'done']);
  await queue.stopAll();
});

test('when YouTube holds back, the rest waits instead of failing one after another', async () => {
  const { add, item, running, queue } = await make({ atOnce: 1 });
  const ids = ['a', 'b', 'c'].map((id) => add(id));
  (await until(() => running[0], 'it to start')).fail(new DownloadProblem(explainProblem("Sign in to confirm you're not a bot")));
  await until(() => queue.paused, 'the queue to pause');
  await new Promise((done) => setTimeout(done, 30));
  assert.deepEqual(ids.map((id) => item(id).state), ['failed', 'waiting', 'waiting']);
  assert.equal(queue.paused?.kind, 'robot-check');
  queue.goOn();
  assert.equal(queue.paused, null);
  await until(() => running.length === 2, 'the next to start');
  assert.deepEqual(ids.map((id) => item(id).state).sort(), ['downloading', 'waiting', 'waiting'], 'the one that failed gets another turn too');
  await queue.stopAll();
});

test('a single download that fails holds nothing up', async () => {
  const { add, item, running, queue } = await make();
  const id = add('a');
  (await until(() => running[0], 'it to start')).fail(offline());
  await until(() => item(id).state === 'failed', 'it to fail');
  assert.equal(queue.paused, null);
  add('b');
  await until(() => running[1], 'the next to start');
  await queue.stopAll();
});

test('adds a whole playlist in one go, in order', async () => {
  const { queue } = await make({ atOnce: 1 });
  let changes = 0;
  queue.onChange(() => (changes += 1));
  queue.addAll(Array.from({ length: 500 }, (_, i) => ({ url: `https://www.youtube.com/watch?v=v${i}`, title: `Video ${i}`, wishes })));
  assert.equal(queue.list().length, 500);
  assert.ok(changes < 5, `${changes} changes`);
  assert.equal(queue.list().at(-1)!.title, 'Video 0', 'the first one is the oldest, so it goes first');
});

test('stopping everything at once also takes back what still waits', async () => {
  const { queue, item, running } = await make({ atOnce: 1 });
  queue.addAll(['a', 'b', 'c'].map((id) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: id, wishes })));
  await until(() => running[0], 'the first to start');
  assert.match(running[0]!.job.info.webpage_url!, /v=a$/);
  let changes = 0;
  queue.onChange(() => (changes += 1));
  queue.cancelAll();
  await until(() => queue.active === 0, 'all to stop');
  assert.deepEqual(queue.list().map(({ id, state, interrupted }) => [item(id).title, state, interrupted]), [['c', 'cancelled', false], ['b', 'cancelled', false], ['a', 'cancelled', false]]);
  assert.ok(changes < 4, `${changes} changes`);
});

test('after a good number of videos it takes its time, because YouTube only hands out so many an hour', async () => {
  const pause = 400;
  const began = Date.now();
  /** When YouTube was asked about each video. Preparing the rest can take a slow machine much longer. */
  const asked: number[] = [];
  const describe = async (url: string) => {
    asked.push(Date.now() - began);
    return { ...fourK(), webpage_url: url };
  };
  const { queue } = await make({ atOnce: 3, pace: { free: 2, pause }, tools: { describe } });
  queue.addAll(['a', 'b', 'c', 'd'].map((id) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: id, wishes })));
  await until(() => asked.length === 3, 'the third to start after a pause');
  assert.ok(asked[1]! < pause, `the first two go at once, not after ${asked[1]} ms`);
  assert.ok(asked[2]! >= pause, `the third waits although there is room for it, and not just ${asked[2]} ms`);
  await queue.stopAll();
  await new Promise((done) => setTimeout(done, pause + 50));
  assert.equal(asked.length, 3, 'nothing starts after closing');
});

test('a long list is written to the disk once for many changes, and always before closing', async () => {
  const { queue, folder } = await make({ atOnce: 1 });
  const file = join(folder, 'downloads.json');
  queue.addAll(Array.from({ length: 300 }, (_, i) => ({ url: `https://www.youtube.com/watch?v=v${i}`, title: `Video ${i}`, wishes })));
  await until(() => existsSync(file), 'the list to be saved');
  assert.equal((JSON.parse(readFileSync(file, 'utf8')) as unknown[]).length, 300);
  queue.cancelAll();
  await queue.stopAll();
  assert.ok((JSON.parse(readFileSync(file, 'utf8')) as { state: string }[]).every(({ state }) => state === 'cancelled'));
});

test('knows what a saved video sounds like, which playlist it came from, and where it was left', async () => {
  const folder = temp('queue');
  const save = temp('videos');
  const { queue, item, running } = await make({
    folder,
    save,
    tools: { describe: async (url) => ({ ...dubbed(), webpage_url: url }) },
  });
  const [id] = queue.addAll([{ url: 'https://www.youtube.com/watch?v=x', title: 'x', wishes, playlist: 'Road songs', number: { place: 3, of: 12 } }]);
  const { job } = await until(() => running[0], 'it to start');
  running[0]!.finish([
    { path: join(job.work, '399.mp4'), kind: 'video' },
    { path: 'es', kind: 'audio', language: 'es-419', label: 'Spanish (original)' },
    { path: 'en', kind: 'audio', language: 'en-US', label: 'English', codec: 'Dolby' },
  ]);
  await until(() => item(id!).state === 'done', 'it to finish');
  assert.deepEqual(item(id!).sounds, [
    { label: 'Spanish (original)', language: 'es-419', playable: true },
    { label: 'English', language: 'en-US', playable: false },
  ]);
  assert.deepEqual({ playlist: item(id!).playlist, place: item(id!).place }, { playlist: 'Road songs', place: 3 });
  queue.setPosition(id!, 42.5);
  await queue.stopAll();
  assert.equal((await make({ folder, save })).queue.list()[0]!.position, 42.5);
});

test('says when a saved video is gone, and when it is back', async () => {
  const { queue, add, item, running } = await make();
  const id = add('film');
  (await until(() => running[0], 'it to start')).finish();
  await until(() => item(id).state === 'done', 'it to finish');
  const { file } = item(id);
  await queue.checkFiles();
  assert.equal(item(id).missing, false);
  renameSync(file!, `${file}.elsewhere`);
  await queue.checkFiles();
  assert.equal(item(id).missing, true);
  renameSync(`${file}.elsewhere`, file!);
  await queue.checkFiles();
  assert.equal(item(id).missing, false);
  await queue.stopAll();
});

test('the whole list still works after the portable folder moved', async () => {
  const drive = temp('drive');
  const here = join(drive, 'SwayDown');
  const { queue, add, item, running } = await make({ folder: join(here, 'data', 'downloads'), save: join(here, 'downloads'), root: here });
  const id = add('film');
  (await until(() => running[0], 'it to start')).finish();
  await until(() => item(id).state === 'done', 'it to finish');
  await queue.stopAll();

  const there = `${drive}-moved`;
  renameSync(drive, there);
  const root = join(there, 'SwayDown');
  const again = (await make({ folder: join(root, 'data', 'downloads'), save: join(root, 'downloads'), root })).queue.list()[0]!;
  assert.equal(again.file, join(root, 'downloads', 'film.mkv'));
  assert.equal(readFileSync(again.file!, 'utf8'), 'finished film');
  assert.equal(readFileSync(again.picture!, 'utf8'), 'jpg');
});

test('everything stopped by closing goes on together, in the order it had', async () => {
  const folder = temp('queue');
  const save = temp('videos');
  const first = await make({ folder, save, atOnce: 1 });
  first.queue.addAll(['a', 'b', 'c', 'd'].map((id) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: id, wishes })));
  await until(() => first.running[0], 'the first to start');
  const byHand = first.queue.list().find(({ title }) => title === 'c')!.id;
  first.queue.cancel(byHand);
  await first.queue.stopAll();

  const { queue, asked, running } = await make({ folder, save, atOnce: 1 });
  assert.equal(queue.heldUp, 3, 'not the one stopped by hand');
  queue.goOn();
  assert.equal(queue.heldUp, 0);
  for (const id of ['a', 'b', 'd']) {
    const next = await until(() => running.find(({ job }) => job.info.webpage_url!.endsWith(`v=${id}`)), `${id} to start`);
    next.finish();
  }
  await until(() => queue.active === 0, 'all to finish');
  assert.deepEqual(asked.map((url) => url.slice(-1)), ['a', 'b', 'd']);
  assert.equal(queue.list().find(({ id }) => id === byHand)!.state, 'cancelled');
});

test('after a rest what was cut off goes on by itself, but not what somebody stopped', async () => {
  const { queue, running, asked } = await make({ atOnce: 1 });
  queue.addAll(['a', 'b', 'c'].map((id) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: id, wishes })));
  await until(() => running[0], 'the first to start');
  queue.cancel(queue.list().find(({ title }) => title === 'b')!.id);
  await queue.rest();
  assert.equal(queue.active, 0);
  assert.equal(queue.heldUp, 2);
  queue.resume();
  assert.equal(queue.active, 2);
  for (const id of ['a', 'c']) (await until(() => running.slice(1).find(({ job }) => job.info.webpage_url!.endsWith(`v=${id}`)), `${id} to start`)).finish();
  await until(() => queue.active === 0, 'both to finish');
  assert.deepEqual(asked.map((url) => url.slice(-1)), ['a', 'a', 'c']);
  queue.resume();
  assert.equal(queue.active, 0, 'nothing is left to go on with');
});

test('needs room for the parts and the finished file when both are on the same disk', async () => {
  // This video takes about 146 MB. The parts and the finished file exist side by side for a moment.
  const { add, item, queue } = await make({ free: 200_000_000 });
  const id = add('film');
  await until(() => item(id).state === 'failed', 'it to fail');
  assert.equal(item(id).problem?.kind, 'disk-full');
  await queue.stopAll();
  const roomy = await make({ free: 400_000_000 });
  roomy.add('film');
  await until(() => roomy.running[0], 'it to start');
  await roomy.queue.stopAll();
});

test('going on needs only the room that is still missing', async () => {
  const first = await make();
  first.add('film');
  const { job } = await until(() => first.running[0], 'it to start');
  // 130 of its 146 MB had arrived when SwayDown was closed.
  writeFileSync(join(job.work, '399.mp4.part'), '');
  truncateSync(join(job.work, '399.mp4.part'), 130_000_000);
  await first.queue.stopAll();
  const again = await make({ folder: first.folder, save: first.save, free: 170_000_000 });
  again.queue.goOn();
  await until(() => again.running[0] ?? (again.queue.list()[0]!.state === 'failed' && again.queue.list()[0]), 'it to go on or fail');
  assert.equal(again.queue.list()[0]!.state, 'downloading');
  await again.queue.stopAll();
});
