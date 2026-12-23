// Installs, updates and removes SwayDown on a real Windows, and checks that the person's data
// and videos live through all of it.
//
//   SWAYDOWN_INSTALLER=<installer.exe>

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { SelfTestResult } from '../../apps/desktop/src/main/self-test.ts';

const installer = process.env['SWAYDOWN_INSTALLER'];

/**
 * The installer asks PowerShell whether SwayDown is running. GitHub's machines have hundreds of
 * extra PowerShell modules, and searching them took up to a minute each time. Nobody's own
 * computer has those, so PowerShell gets to see only what comes with Windows.
 */
const env = { ...process.env, PSModulePath: join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'Modules') };

/** What there is to see when an installer does not finish. */
function whatIsGoingOn(folder: string): string {
  const look = (command: string) => spawnSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8', timeout: 60_000 }).stdout;
  return [
    look(`Get-ChildItem -Recurse -File '${folder}' -ErrorAction SilentlyContinue | Measure-Object -Sum Length | Format-List Count, Sum`),
    look("Get-CimInstance Win32_Process | Sort-Object CreationDate -Descending | Select-Object -First 15 Name, ProcessId, ParentProcessId, CommandLine | Format-List"),
  ].join('\n');
}

test('data and videos survive an update and an uninstall', { skip: !installer || process.platform !== 'win32' }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'sway-install-'));
  const folder = join(work, 'SwayDown');
  // The folder has to come last and without quotes, even if it holds spaces.
  const install = () => {
    const started = Date.now();
    const { status } = spawnSync(installer!, ['/S', '/currentuser', `/D=${folder}`], { env, timeout: 180_000, windowsVerbatimArguments: true });
    console.log(`installing took ${Math.round((Date.now() - started) / 1000)} s`);
    if (status !== 0) console.log(whatIsGoingOn(folder));
    assert.equal(status, 0, 'the installer finishes');
  };
  const report = (name: string): SelfTestResult => {
    const file = join(work, name);
    spawnSync(join(folder, 'SwayDown.exe'), [], { env: { ...process.env, SWAYDOWN_SELF_TEST: file }, timeout: 90_000 });
    return JSON.parse(readFileSync(file, 'utf8')) as SelfTestResult;
  };

  install();
  const first = report('first.json');
  console.log(first);
  assert.equal(first.window, true);
  assert.equal(first.data.toLowerCase(), join(folder, 'data').toLowerCase(), 'data goes into the install folder');

  writeFileSync(join(folder, 'data', 'mine.txt'), 'kept');
  mkdirSync(join(folder, 'videos'));
  writeFileSync(join(folder, 'videos', 'holiday.mkv'), 'kept');

  install();
  assert.equal(readFileSync(join(folder, 'data', 'mine.txt'), 'utf8'), 'kept', 'data is there after an update');
  assert.equal(readFileSync(join(folder, 'videos', 'holiday.mkv'), 'utf8'), 'kept', 'so are videos saved in the folder');
  assert.equal(report('second.json').window, true, 'and the updated app works');

  spawnSync(join(folder, 'Uninstall SwayDown.exe'), ['/S'], { env, timeout: 60_000 });
  // The uninstaller carries on from a copy of itself after this one returns.
  const end = Date.now() + 60_000;
  while (existsSync(join(folder, 'resources')) && Date.now() < end) await new Promise((done) => setTimeout(done, 500));
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(existsSync(join(folder, 'SwayDown.exe')), false, 'the app is gone');
  assert.equal(existsSync(join(folder, 'resources')), false);
  assert.equal(readFileSync(join(folder, 'data', 'mine.txt'), 'utf8'), 'kept', 'a silent uninstall leaves the data');
  assert.equal(readFileSync(join(folder, 'videos', 'holiday.mkv'), 'utf8'), 'kept');
});
