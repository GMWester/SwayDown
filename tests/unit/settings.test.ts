import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { saveJson, SettingsStore } from '../../apps/desktop/src/main/settings-store.ts';
import { defaultSettings, repairSettings } from '../../packages/core/src/settings.ts';

const temp = () => mkdtempSync(join(tmpdir(), 'sway-settings-'));

test('anything unreadable becomes the defaults', () => {
  for (const raw of [null, undefined, 'x', 7, [], {}]) assert.deepEqual(repairSettings(raw), defaultSettings());
});

test('keeps good values, replaces bad ones, drops unknown ones', () => {
  const repaired = repairSettings({
    page: { cleanLinks: false, downloadButtons: 'yes' },
    downloads: { atOnce: 99, prefer: 'compatible', folder: 12, last: { maxHeight: 720, subtitleLanguages: ['en', 5] } },
    blocking: { lists: { privacy: false, broken: 'x' }, ownRules: '||example.com^' },
    surprise: true,
  });
  assert.equal(repaired.page.cleanLinks, false);
  assert.equal(repaired.page.downloadButtons, true);
  assert.equal(repaired.downloads.atOnce, 2);
  assert.equal(repaired.downloads.prefer, 'compatible');
  assert.equal(repaired.downloads.folder, null);
  assert.equal(repaired.downloads.last.maxHeight, 720);
  assert.deepEqual(repaired.downloads.last.subtitleLanguages, ['en']);
  assert.deepEqual(repaired.blocking.lists, { privacy: false });
  assert.equal(repaired.blocking.ownRules, '||example.com^');
  assert.equal('surprise' in repaired, false);
});

test('a change is saved, announced, and there after a restart', () => {
  const folder = temp();
  const store = new SettingsStore(folder);
  const heard: boolean[] = [];
  store.onChange((settings) => heard.push(settings.page.cleanLinks));
  store.update({ page: { cleanLinks: false } });
  assert.deepEqual(heard, [false]);
  assert.equal(store.get().page.downloadButtons, true, 'the neighbours of a change stay as they were');
  assert.equal(new SettingsStore(folder).get().page.cleanLinks, false);
});

test('a damaged file is set aside, not lost, and the app still starts', () => {
  const folder = temp();
  writeFileSync(join(folder, 'settings.json'), '{"page": {"cleanLi');
  assert.deepEqual(new SettingsStore(folder).get(), defaultSettings());
  const kept = readdirSync(folder).find((name) => name.startsWith('settings.damaged'));
  assert.ok(kept);
  assert.equal(readFileSync(join(folder, kept), 'utf8'), '{"page": {"cleanLi');
});

test('saving still works when the system will not let a file be replaced for a moment', () => {
  const folder = temp();
  const file = join(folder, 'settings.json');
  saveJson(file, { one: 1 });
  // What Windows says while a virus scanner looks at the old file.
  saveJson(file, { two: 2 }, () => {
    throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
  });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { two: 2 });
  assert.deepEqual(readdirSync(folder), ['settings.json'], 'and leaves nothing lying around');
});
