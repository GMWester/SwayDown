import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { byteRange, findAgain, remember, serveFile } from '../../apps/desktop/src/main/downloads/media-files.ts';

test('understands which part of a file the player asks for', () => {
  const cases: [string | null, number, ReturnType<typeof byteRange>][] = [
    [null, 1000, 'all'],
    ['', 1000, 'all'],
    ['bytes=0-', 1000, { start: 0, end: 999 }],
    ['bytes=100-199', 1000, { start: 100, end: 199 }],
    ['bytes=100-5000', 1000, { start: 100, end: 999 }],
    ['bytes=-500', 1000, { start: 500, end: 999 }],
    ['bytes=-5000', 1000, { start: 0, end: 999 }],
    ['bytes=1000-', 1000, 'invalid'],
    ['bytes=200-100', 1000, 'invalid'],
    ['bytes=-0', 1000, 'invalid'],
    ['bytes=-', 1000, 'invalid'],
    ['bytes=0-10,20-30', 1000, 'all'],
    ['pages=1-2', 1000, 'all'],
    ['bytes=0-', 0, 'invalid'],
  ];
  for (const [header, size, wanted] of cases) assert.deepEqual(byteRange(header, size), wanted, String(header));
});

const temp = () => mkdtempSync(join(tmpdir(), 'sway-media-'));
const ask = (range?: string) => new Request('sway://ui/media/x/video', range ? { headers: { range } } : {});

test('hands out a file whole or in parts', async () => {
  const file = join(temp(), 'film.mkv');
  writeFileSync(file, Buffer.from(Array.from({ length: 300 }, (_, i) => i % 256)));
  const whole = await serveFile(file, 'video/x-matroska', ask());
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal((await whole.arrayBuffer()).byteLength, 300);

  const part = await serveFile(file, 'video/x-matroska', ask('bytes=10-13'));
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 10-13/300');
  assert.equal(part.headers.get('content-length'), '4');
  assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], [10, 11, 12, 13]);

  const beyond = await serveFile(file, 'video/x-matroska', ask('bytes=900-'));
  assert.equal(beyond.status, 416);
  assert.equal(beyond.headers.get('content-range'), 'bytes */300');
  assert.equal((await serveFile(join(temp(), 'gone.mkv'), 'video/x-matroska', ask())).status, 404);
});

test('finds a file again after the portable folder moved, or the drive got another name', () => {
  const drive = temp();
  const root = join(drive, 'SwayDown');
  for (const folder of ['downloads', '../Videos']) mkdirSync(join(root, folder), { recursive: true });
  const inside = join(root, 'downloads', 'a.mkv');
  const beside = join(drive, 'Videos', 'b.mkv');
  for (const file of [inside, beside]) writeFileSync(file, 'x');
  const kept = [inside, beside].map((file) => remember(root, file));

  assert.deepEqual(kept.map((one) => findAgain(root, one)), [inside, beside]);
  const renamed = `${drive}-renamed`;
  renameSync(drive, renamed);
  const moved = join(renamed, 'SwayDown');
  assert.deepEqual(kept.map((one) => findAgain(moved, one)), [join(moved, 'downloads', 'a.mkv'), join(renamed, 'Videos', 'b.mkv')]);
});

test('still finds videos kept elsewhere when only the app moved', () => {
  const home = temp();
  const videos = join(home, 'Videos');
  const root = join(home, 'apps', 'SwayDown');
  for (const folder of [videos, root]) mkdirSync(folder, { recursive: true });
  const file = join(videos, 'a.mkv');
  writeFileSync(file, 'x');
  const kept = remember(root, file);
  const moved = join(home, 'SwayDown');
  renameSync(root, moved);
  assert.equal(findAgain(moved, kept), file);
});

test('a file that is gone keeps the name it had, so it can be named', () => {
  const root = temp();
  const kept = remember(root, join(root, 'downloads', 'gone.mkv'));
  assert.equal(findAgain(root, kept), join(root, 'downloads', 'gone.mkv'));
  assert.equal(findAgain(root, '/an/older/list/wrote/this.mkv'), '/an/older/list/wrote/this.mkv');
  assert.equal(findAgain(root, null), null);
});
