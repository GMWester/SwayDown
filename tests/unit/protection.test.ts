import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { isUnprotected, unprotectedText } from '../../apps/desktop/src/main/protection.ts';

const usual = { platform: 'linux' as NodeJS.Platform, packaged: true, user: 1000, withoutSandbox: true };

test('notices when pages are not locked into boxes of their own', () => {
  assert.equal(isUnprotected(usual), true);
  assert.equal(isUnprotected({ ...usual, withoutSandbox: false }), false);
  assert.equal(isUnprotected({ ...usual, packaged: false }), false, 'whoever runs it from source knows');
  assert.equal(isUnprotected({ ...usual, user: 0 }), false, 'the engine cannot do it for root, and nobody but a test machine runs it so');
  assert.equal(isUnprotected({ ...usual, platform: 'win32' }), false);
});

test('says what helps, for the version somebody has', () => {
  assert.match(unprotectedText('/home/ana/SwayDown/allow-protection.sh'), /sudo '\/home\/ana\/SwayDown\/allow-protection\.sh'/);
  assert.match(unprotectedText("/home/ana/Ana's/allow-protection.sh"), /sudo '\/home\/ana\/Ana'\\''s\/allow-protection\.sh'/, 'can be pasted as it is');
  assert.match(unprotectedText(null), /\.deb/);
});

test('the portable launcher gives up the protection only where the system forbids it', { skip: process.platform !== 'linux' }, () => {
  const folder = join(mkdtempSync(join(tmpdir(), 'sway-launcher-')), 'Sway Down');
  mkdirSync(join(folder, 'app'), { recursive: true });
  execFileSync(process.execPath, [resolve(import.meta.dirname, '../../tools/make-portable.mjs'), '--launcher', folder]);
  writeFileSync(join(folder, 'app', 'swaydown'), '#!/bin/sh\necho "$@"\n');
  chmodSync(join(folder, 'app', 'swaydown'), 0o755);
  /** Runs it with an `unshare` that behaves like the one on some system. */
  const start = (allowed: boolean, restricted: string) => {
    const bin = mkdtempSync(join(tmpdir(), 'sway-bin-'));
    writeFileSync(join(bin, 'unshare'), `#!/bin/sh\nexit ${allowed ? 0 : 1}\n`, { mode: 0o755 });
    const rule = join(bin, 'restricted');
    writeFileSync(rule, restricted);
    return spawnSync(join(folder, 'SwayDown'), ['--hello'], { env: { PATH: `${bin}:${process.env['PATH']}`, SWAYDOWN_RULE: rule, SWAYDOWN_PROFILE: join(bin, 'profile') }, encoding: 'utf8' }).stdout.trim();
  };
  assert.equal(start(true, '0'), '--hello');
  assert.equal(start(false, '0'), '--no-sandbox --hello');
  assert.equal(start(true, '1'), '--no-sandbox --hello', 'Ubuntu lets some programs do it, but not this one');
  const script = readFileSync(join(folder, 'allow-protection.sh'), 'utf8');
  assert.match(script, /profile swaydown-portable "\$here\/app\/swaydown" flags=\(unconfined\)/);
});
