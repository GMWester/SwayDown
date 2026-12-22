import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { distinctName, safeFileName } from '../../packages/core/src/file-names.ts';

const cases: [title: string, name: string][] = [
  ['Big Buck Bunny', 'Big Buck Bunny'],
  ['AC/DC: "Live"?', "AC-DC - 'Live'"],
  ['a<b>c|d*e\\f', 'abc-de-f'],
  ['  spaced \t\n out  ', 'spaced out'],
  ['ends with dots...', 'ends with dots'],
  ['.hidden', 'hidden'],
  ['...', 'theId'],
  ['', 'theId'],
  ['///', 'theId'],
  ['CON', 'CON_'],
  ['nul.txt', 'nul_.txt'],
  ['com1', 'com1_'],
  ['console', 'console'],
  ['Ünïcödé 日本語 🎉', 'Ünïcödé 日本語 🎉'],
  // characters that make a name read backwards, or that nobody can see
  ['safe\u202Evkm.exe\u200B', 'safevkm.exe'],
];

for (const [title, name] of cases) {
  test(`${JSON.stringify(title)} becomes ${JSON.stringify(name)}`, () => assert.equal(safeFileName(title, 'theId'), name));
}

test('long titles are cut to what every system accepts, never through a character', () => {
  assert.equal(safeFileName('x'.repeat(300), 'id'), 'x'.repeat(200));
  const family = '👨‍👩‍👧‍👦';
  const cut = safeFileName(family.repeat(30), 'id');
  assert.ok(Buffer.byteLength(cut) <= 200);
  assert.equal(cut, family.repeat(cut.length / family.length), 'only whole families');
  assert.equal(safeFileName(`${'y'.repeat(199)} z`, 'id'), 'y'.repeat(199), 'and no space left at the end');
});

test('every name can really be used for a file here', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sway-names-'));
  const titles = [...cases.map(([title]) => title), 'x'.repeat(300), '👨‍👩‍👧‍👦'.repeat(30)];
  for (const title of titles) writeFileSync(join(folder, `${safeFileName(title, 'theId')}.mkv`), '');
  assert.equal(readdirSync(folder).length, new Set(titles.map((title) => safeFileName(title, 'theId'))).size);
});

test('a second video with the same title gets a name of its own', () => {
  const taken = new Set(['Title.mkv', 'Title (2).mkv']);
  const exists = (name: string) => taken.has(name);
  assert.equal(distinctName('Other', '.mkv', exists), 'Other.mkv');
  assert.equal(distinctName('Title', '.mkv', exists), 'Title (3).mkv');
});
