import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { nodeHost } from '../../apps/desktop/src/main/downloads/node-host.ts';
import { downloaderArchive } from '../../apps/desktop/src/main/downloads/processes.ts';
import { unzip } from '../../apps/desktop/src/main/downloads/unzip.ts';
import { DownloaderUpdates } from '../../packages/downloads/src/downloader-updates.ts';

const HOUR = 3600_000;
const temp = (name: string) => mkdtempSync(join(tmpdir(), `sway-${name}-`));
const skip = process.platform === 'win32';

/** A stand-in downloader: a script that says its version. */
const script = (version: string) => `#!/bin/sh\necho ${version}\n`;

/** Packs it the way a release does. */
function pack(content: string): Buffer {
  const folder = temp('pack');
  mkdirSync(join(folder, '_internal'));
  writeFileSync(join(folder, '_internal', 'data'), 'data');
  writeFileSync(join(folder, 'tool'), content);
  chmodSync(join(folder, 'tool'), 0o755);
  execFileSync('python3', ['-c', `
import os,sys,zipfile
os.chdir(sys.argv[1])
with zipfile.ZipFile('x.zip','w') as z:
    for name in ('tool','_internal/data'): z.write(name)
`, folder]);
  return readFileSync(join(folder, 'x.zip'));
}

interface Release {
  version: string;
  archive: Buffer;
  /** When the checksum should not be the archive's own. */
  digest?: string;
}

async function make(release: Release | null, folder = temp('updates'), bundledVersion = '2026.12.12') {
  const bundledFolder = temp('bundled');
  const bundled = { path: join(bundledFolder, 'tool'), version: bundledVersion };
  writeFileSync(bundled.path, script(bundledVersion), { mode: 0o755 });
  const asked: string[] = [];
  const clock = { now: Date.UTC(2026, 11, 22) };
  const host = nodeHost({
    root: folder,
    fetch: async (url) => {
      asked.push(url);
      if (!release) throw new TypeError('fetch failed');
      if (url.includes('api.github.com')) {
        return Response.json({
          tag_name: release.version,
          assets: [
            { name: 'other.zip', browser_download_url: 'https://github.com/other.zip', digest: 'sha256:0' },
            { name: 'tool.zip', browser_download_url: 'https://github.com/tool.zip', digest: `sha256:${release.digest ?? createHash('sha256').update(release.archive).digest('hex')}` },
          ],
        });
      }
      return new Response(new Uint8Array(release.archive));
    },
  });
  const updates = await DownloaderUpdates.open({ host, bundled, folder, packing: { archive: 'tool.zip', program: 'tool', unpack: unzip }, now: () => clock.now });
  return { updates, asked, clock, folder, bundled };
}

const runs = (path: string) => execFileSync(path, { encoding: 'utf8' }).trim();

test('knows which download belongs to which computer', () => {
  assert.deepEqual(
    [['win32', 'x64'], ['win32', 'arm64'], ['darwin', 'x64'], ['darwin', 'arm64'], ['linux', 'x64'], ['linux', 'arm64']].map(([platform, arch]) => downloaderArchive(platform as NodeJS.Platform, arch!)),
    ['yt-dlp_win.zip', 'yt-dlp_win_arm64.zip', 'yt-dlp_macos.zip', 'yt-dlp_macos.zip', 'yt-dlp_linux.zip', 'yt-dlp_linux_aarch64.zip'],
  );
});

test('starts with the one that came with the app', async () => {
  const { updates, bundled } = await make(null);
  assert.deepEqual(await updates.current(), bundled);
});

test('takes a newer one once it has proved to work, and keeps it', { skip }, async () => {
  const { updates, folder } = await make({ version: '2027.01.05', archive: pack(script('2027.01.05')) });
  assert.equal(await updates.check(), 'updated');
  assert.equal((await updates.current()).version, '2027.01.05');
  assert.equal(runs((await updates.current()).path), '2027.01.05');
  assert.equal((await (await make(null, folder)).updates.current()).version, '2027.01.05', 'also after a restart');
});

test('the old one stays until the next start, because a download may still be using it', { skip }, async () => {
  const first = await make({ version: '2027.01.05', archive: pack(script('2027.01.05')) });
  await first.updates.check();
  const inUse = (await first.updates.current()).path;
  const second = await make({ version: '2027.01.20', archive: pack(script('2027.01.20')) }, first.folder);
  second.clock.now += 48 * HOUR;
  await second.updates.check();
  assert.equal((await second.updates.current()).version, '2027.01.20');
  assert.equal(runs(inUse), '2027.01.05', 'still there');
  const later = await make(null, first.folder);
  await later.updates.tidy();
  assert.deepEqual(readdirSync(first.folder).filter((name) => /^\d/.test(name)), ['2027.01.20']);
  const newerApp = await make(null, first.folder, '2027.02.01');
  await newerApp.updates.tidy();
  assert.deepEqual(readdirSync(first.folder).filter((name) => /^\d/.test(name)), [], 'none is needed when the app brings a newer one');
});

test('fetches it again when somebody or something took the program out of its folder', { skip }, async () => {
  const release = { version: '2027.01.05', archive: pack(script('2027.01.05')) };
  const first = await make(release);
  await first.updates.check();
  // Virus scanners do this to programs they have never seen.
  rmSync((await first.updates.current()).path);
  const again = await make(release, first.folder);
  assert.deepEqual(await again.updates.current(), again.bundled);
  again.clock.now += 48 * HOUR;
  assert.equal(await again.updates.check(), 'updated');
  assert.equal(runs((await again.updates.current()).path), '2027.01.05');
});

test('clears away what a crash left behind', { skip }, async () => {
  const { updates, folder } = await make({ version: '2027.01.05', archive: pack(script('2027.01.05')) });
  await updates.check();
  mkdirSync(join(folder, '2026.12.30.new', '_internal'), { recursive: true });
  writeFileSync(join(folder, '2026.12.30.zip'), 'half of it');
  await updates.tidy();
  assert.deepEqual(readdirSync(folder).sort(), ['2027.01.05', 'checked.json']);
});

test('leaves things alone when there is nothing newer', { skip }, async () => {
  const same = await make({ version: '2026.12.12', archive: pack(script('x')) });
  assert.equal(await same.updates.check(), 'current');
  assert.equal(same.asked.length, 1, 'and downloads nothing');
  assert.equal(await (await make({ version: '2026.9.30', archive: pack(script('x')) })).updates.check(), 'current', 'September is before December');
});

const bad: [what: string, release: () => Release | null][] = [
  ['was changed on the way', () => ({ version: '2027.01.05', archive: pack(script('2027.01.05')), digest: 'f'.repeat(64) })],
  ['was cut off', () => ({ version: '2027.01.05', archive: pack(script('2027.01.05')).subarray(0, 120) })],
  ['does not start', () => ({ version: '2027.01.05', archive: pack('#!/bin/sh\nexit 1\n') })],
  ['is not what it says', () => ({ version: '2027.01.05', archive: pack(script('1999.01.01')) })],
  ['cannot be reached', () => null],
];
for (const [what, release] of bad) {
  test(`keeps the good one when the new one ${what}`, { skip }, async () => {
    const { updates, bundled, folder } = await make(release());
    assert.equal(await updates.check(), 'failed');
    assert.deepEqual(await updates.current(), bundled);
    assert.deepEqual(readdirSync(folder).filter((name) => name !== 'checked.json'), [], 'and leaves nothing lying around');
  });
}

test('a newer SwayDown brings a newer one than was fetched before', { skip }, async () => {
  const { updates, folder } = await make({ version: '2027.01.05', archive: pack(script('2027.01.05')) });
  await updates.check();
  const later = await make(null, folder, '2027.02.01');
  assert.deepEqual(await later.updates.current(), later.bundled);
});

test('looks once a day by itself, and sooner when something is wrong, but not all the time', { skip }, async () => {
  const { updates, asked, clock } = await make({ version: '2026.12.12', archive: pack(script('x')) });
  await updates.check();
  await updates.check();
  assert.equal(asked.length, 1);
  assert.equal(await updates.check(true), 'current');
  assert.equal(asked.length, 1, 'a second ago is soon enough');
  clock.now += 0.5 * HOUR;
  await updates.check(true);
  assert.equal(asked.length, 2);
  clock.now += 25 * HOUR;
  await updates.check();
  assert.equal(asked.length, 3);
});

test('two that ask at the same time share one update', { skip }, async () => {
  const { updates, asked } = await make({ version: '2027.01.05', archive: pack(script('2027.01.05')) });
  assert.deepEqual(await Promise.all([updates.check(true), updates.check(true)]), ['updated', 'updated']);
  assert.equal(asked.length, 2);
});
