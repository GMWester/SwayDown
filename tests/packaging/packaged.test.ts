// Runs finished versions of SwayDown and checks what they report about themselves.
//
//   SWAYDOWN_APP=<program>       a packaged or installed app
//   SWAYDOWN_PORTABLE=<archive>  a portable version, still packed
//   SWAYDOWN_RESTRICTED=1        this system only lets installed programs lock web pages into boxes

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { SelfTestResult } from '../../apps/desktop/src/main/self-test.ts';

const { SWAYDOWN_APP: program, SWAYDOWN_PORTABLE: archive, SWAYDOWN_RESTRICTED: restricted } = process.env;
const work = realpathSync(mkdtempSync(join(tmpdir(), 'sway-packaged-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 10 }));

function run(command: string, environment: Record<string, string>): SelfTestResult {
  const report = join(work, `report-${Math.random().toString(36).slice(2)}.json`);
  const flags = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
  const { status, signal, stderr } = spawnSync(command, flags, {
    env: { ...process.env, ...environment, SWAYDOWN_SELF_TEST: report },
    encoding: 'utf8',
    timeout: 90_000,
  });
  assert.ok(existsSync(report), `no report; it ended with ${status ?? signal}: ${stderr?.slice(-1500)}`);
  return JSON.parse(readFileSync(report, 'utf8')) as SelfTestResult;
}

function check(result: SelfTestResult): void {
  console.log(result);
  assert.equal(result.version, (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version);
  assert.equal(result.window, true, 'its own interface comes up');
  if (process.getuid?.() !== 0) assert.equal(result.protected, true, 'web pages are locked into boxes of their own');
  assert.equal(result.media, '8.0.1');
  assert.match(result.downloader, /^\d{4}\.\d{2}\.\d{2}/);
  assert.match(result.engine, /^\d+\.\d+\.\d+$/, 'the downloader can use the engine');
  assert.equal(result.blocking, 'ready');
}

/** macOS offers to open an app from outside its store only while its seal is whole. Any other it calls damaged. */
function checkSeal(command: string): void {
  if (process.platform !== 'darwin') return;
  const app = command.replace(/\/Contents\/MacOS\/[^/]+$/, '');
  const { status, stderr } = spawnSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { encoding: 'utf8' });
  console.log(stderr);
  assert.equal(status, 0, stderr);
  // What a Mac makes of it when it comes from the internet, for the log.
  spawnSync('xattr', ['-w', 'com.apple.quarantine', '0081;00000000;Safari;', app]);
  console.log(spawnSync('spctl', ['--assess', '--type', 'execute', '-vv', app], { encoding: 'utf8' }).stderr);
  spawnSync('xattr', ['-d', 'com.apple.quarantine', app]);
}

test('where the system forbids the protection, the portable version starts, says so, and can be allowed it', { skip: !archive || !restricted }, () => {
  const place = join(work, 'restricted');
  execFileSync(process.execPath, ['-e', 'fs.mkdirSync(process.argv[1])', place]);
  execFileSync('tar', ['-xzf', archive!, '-C', place]);
  const folder = join(place, 'SwayDown');
  const before = run(join(folder, 'SwayDown'), {});
  assert.equal(before.window, true, 'it starts all the same');
  assert.equal(before.protected, false, 'and knows what is missing');
  execFileSync('sudo', [join(folder, 'allow-protection.sh')], { stdio: 'inherit' });
  assert.equal(run(join(folder, 'SwayDown'), {}).protected, true, 'one command puts it right');
});

test('the packaged app is complete', { skip: !program }, () => {
  checkSeal(program!);
  check(run(program!, { SWAYDOWN_DATA: join(work, 'chosen') }));
});

test('the portable version is complete and keeps everything in its folder', { skip: !archive }, () => {
  const place = join(work, 'portable');
  execFileSync(process.execPath, ['-e', 'fs.mkdirSync(process.argv[1])', place]);
  if (archive!.endsWith('.tar.gz')) execFileSync('tar', ['-xzf', archive!, '-C', place]);
  else if (process.platform === 'win32') execFileSync(join(process.env['SystemRoot']!, 'System32/tar.exe'), ['-xf', archive!, '-C', place]);
  else execFileSync('ditto', ['-x', '-k', archive!, place]);

  const folder = join(place, 'SwayDown');
  const command = {
    win32: join(folder, 'SwayDown.exe'),
    darwin: join(folder, 'SwayDown.app/Contents/MacOS/SwayDown'),
  }[process.platform as 'win32' | 'darwin'] ?? join(folder, 'SwayDown');
  checkSeal(command);

  const home = join(work, 'home');
  const temporary = join(work, 'temporary');
  for (const path of [home, temporary]) execFileSync(process.execPath, ['-e', 'fs.mkdirSync(process.argv[1])', path]);
  // Windows and macOS do not let a program be given another home, so there only the data folder is checked.
  const linux = process.platform === 'linux';
  const result = run(command, linux ? { HOME: home, TMPDIR: temporary, XDG_CONFIG_HOME: '', XDG_CACHE_HOME: '', XDG_DATA_HOME: '' } : {});
  check(result);
  assert.equal(realpathSync(result.data), join(realpathSync(folder), 'data'));
  assert.ok(existsSync(join(folder, 'data/browser')), 'the browser part of the data is there too');

  if (linux) {
    const strays = [home, temporary].flatMap((path) =>
      readdirSync(path, { recursive: true, encoding: 'utf8' }).filter((name) => statSync(join(path, name)).isFile()),
    );
    assert.deepEqual(strays.filter((name) => !/pki\/nssdb|fontconfig/.test(name)), [], 'only what Linux keeps for all programs together');
  }
  assert.ok(dirname(result.data).startsWith(work));
});
