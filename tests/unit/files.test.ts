import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { move, saveJson } from '../../apps/desktop/src/main/files.ts';

const temp = () => mkdtempSync(join(tmpdir(), 'sway-files-'));
/** What Windows says while a virus scanner looks at a file. */
const refused = () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });

test('saving still works when the system will not let a file be replaced for a moment', () => {
  const folder = temp();
  const file = join(folder, 'settings.json');
  saveJson(file, { one: 1 });
  saveJson(file, { two: 2 }, () => {
    throw refused();
  });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { two: 2 });
  assert.deepEqual(readdirSync(folder), ['settings.json'], 'and leaves nothing lying around');
});

test('a disk without room costs the change, never what was saved before', () => {
  const folder = temp();
  const file = join(folder, 'settings.json');
  saveJson(file, { one: 1 });
  // Nothing can be written beside the file, just as on a full disk.
  mkdirSync(`${file}.next`);
  assert.throws(() => saveJson(file, { two: 2 }));
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { one: 1 });
});

test('a finished file waits for a virus scanner to be done with it', async () => {
  const folder = temp();
  const [from, to] = [join(folder, 'film.mkv.part'), join(folder, 'film.mkv')];
  writeFileSync(from, 'film');
  let tries = 0;
  await move(from, to, {
    pause: 1,
    rename: async (one, other) => {
      tries += 1;
      if (tries < 4) throw refused();
      await rename(one, other);
    },
  });
  assert.equal(readFileSync(to, 'utf8'), 'film');
  assert.equal(existsSync(from), false);
});

test('it does not wait for ever, and not at all when waiting is no use', async () => {
  let tries = 0;
  const never = (error: Error) => ({ pause: 1, tries: 5, rename: async () => { tries += 1; throw error; } });
  await assert.rejects(move('a', 'b', never(refused())), /EPERM/);
  assert.equal(tries, 5);
  tries = 0;
  await assert.rejects(move('a', 'b', never(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }))), /ENOSPC/);
  assert.equal(tries, 1);
});
