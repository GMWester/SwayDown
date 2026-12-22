import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { unzip } from '../../apps/desktop/src/main/downloads/unzip.ts';

const fixture = (name: string) => join(import.meta.dirname, '../fixtures/unzip', name);
const temp = () => mkdtempSync(join(tmpdir(), 'sway-unzip-'));

test('unpacks folders, files, links and the permission to run', { skip: process.platform === 'win32' }, async () => {
  const folder = join(temp(), 'new');
  await unzip(fixture('tool.zip'), folder);
  assert.equal(readFileSync(join(folder, '_internal/data.txt'), 'utf8'), 'data\n');
  assert.equal(readFileSync(join(folder, '_internal/current'), 'utf8'), 'data\n');
  assert.equal(execFileSync(join(folder, 'tool'), { encoding: 'utf8' }), 'ran\n');
});

test('refuses an archive that reaches outside its folder', async () => {
  const base = temp();
  await assert.rejects(unzip(fixture('escape.zip'), join(base, 'in')));
  assert.equal(existsSync(join(base, 'escaped.txt')), false);
  await assert.rejects(unzip(fixture('escape-link.zip'), join(base, 'in')));
  assert.equal(existsSync(join(base, 'in/link')), false);
});

test('a half-downloaded archive is an error, not half a tool', async () => {
  const base = temp();
  const cut = join(base, 'cut.zip');
  copyFileSync(fixture('tool.zip'), cut);
  truncateSync(cut, 200);
  await assert.rejects(unzip(cut, join(base, 'in')));
});
