import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FILTER_LISTS, ListStore, looksLikeFilterList } from '../../apps/desktop/src/main/blocking/lists.ts';

const HOUR = 3600_000;
const rules = (name: string, count = 60) =>
  [`! Title: ${name}`, ...Array.from({ length: count }, (_, i) => `||ads-${name}-${i}.example^`)].join('\n');
const LOGIN_PAGE = `<!DOCTYPE html><html><head><title>Hotel Wi-Fi</title></head><body>${'<p>Please sign in</p>'.repeat(200)}</body></html>`;

type Web = Record<string, string | number>;

/** A store with one bundled copy per list, and an internet that answers as told. */
function make(web: Web = {}, folder = mkdtempSync(join(tmpdir(), 'sway-lists-'))) {
  const bundled = mkdtempSync(join(tmpdir(), 'sway-bundled-'));
  for (const { id } of FILTER_LISTS) writeFileSync(join(bundled, `${id}.txt`), rules(`bundled-${id}`));
  const asked: string[] = [];
  const clock = { now: Date.UTC(2026, 11, 22) };
  const store = new ListStore({
    folder,
    bundled,
    now: () => clock.now,
    fetch: async (url) => {
      asked.push(url);
      const answer = web[url];
      if (answer === undefined) throw new TypeError('fetch failed');
      return typeof answer === 'number' ? new Response('no', { status: answer }) : new Response(answer);
    },
  });
  return { store, asked, clock, folder };
}

const list = (id: string) => FILTER_LISTS.find((one) => one.id === id)!;

test('tells filter lists from everything else a network can answer with', () => {
  for (const text of [
    rules('x'),
    `[Adblock Plus 2.0]\n! Version: 1\n${rules('x')}`,
    `# Peter Lowe's list\n${Array.from({ length: 20 }, (_, i) => `127.0.0.1 ad${i}.example`).join('\n')}`,
  ]) {
    assert.equal(looksLikeFilterList(text), true, text.slice(0, 30));
  }
  for (const text of ['', '||ads.example^', LOGIN_PAGE, `\n\n  ${LOGIN_PAGE}`, '{"error":"rate limited"}', 'Not found\n'.repeat(50)]) {
    assert.equal(looksLikeFilterList(text), false, text.slice(0, 30));
  }
});

test('works before anything was ever fetched', async () => {
  assert.match(await make().store.load('ublock-filters'), /bundled-ublock-filters/);
});

test('fetches a newer copy and keeps it', async () => {
  const url = list('easylist').urls[0]!;
  const { store, folder } = make({ [url]: rules('new') });
  assert.deepEqual(await store.refresh(['easylist'], true), { updated: ['easylist'], failed: [] });
  assert.match(await store.load('easylist'), /ads-new-0/);
  assert.match(await make({}, folder).store.load('easylist'), /ads-new-0/, 'also after a restart');
  assert.notEqual(store.version('easylist'), make().store.version('easylist'));
});

test('tries the second address when the first is down', async () => {
  const [first, second] = list('easylist').urls;
  const { store, asked } = make({ [first!]: 503, [second!]: rules('mirror') });
  assert.deepEqual((await store.refresh(['easylist'], true)).updated, ['easylist']);
  assert.deepEqual(asked, [first, second]);
});

for (const [what, answer] of [
  ['a login page', LOGIN_PAGE],
  ['an error', 500],
  ['nothing at all', undefined],
  ['half a list', rules('cut', 12)],
] as const) {
  test(`keeps the good copy when the network answers with ${what}`, async () => {
    const urls = list('easylist').urls;
    const folder = mkdtempSync(join(tmpdir(), 'sway-lists-'));
    await make({ [urls[0]!]: rules('good') }, folder).store.refresh(['easylist'], true);
    const bad = make(Object.fromEntries(answer === undefined ? [] : urls.map((url) => [url, answer])), folder);
    assert.deepEqual(await bad.store.refresh(['easylist'], true), { updated: [], failed: ['easylist'] });
    assert.match(await bad.store.load('easylist'), /ads-good-0/);
  });
}

test('asks for each list only when it is due, and for the quick fixes most often', async () => {
  const urls = Object.fromEntries(FILTER_LISTS.map(({ id, urls }) => [urls[0]!, rules(id)]));
  const { store, asked, clock } = make(urls);
  const ids = ['ublock-quick-fixes', 'easylist'];
  await store.refresh(ids);
  assert.equal(asked.length, 2, 'the copies that came with the app may be old, so both are fetched first');
  await store.refresh(ids);
  assert.equal(asked.length, 2, 'nothing is due yet');
  clock.now += 7 * HOUR;
  await store.refresh(ids);
  assert.deepEqual(asked.slice(2), [list('ublock-quick-fixes').urls[0]]);
  clock.now += 18 * HOUR;
  await store.refresh(ids);
  assert.equal(asked.length, 5, 'after a day both are due again');
});

test('a saved copy that got damaged is replaced by the one that came with the app', async () => {
  const { store, folder } = make({ [list('easylist').urls[0]!]: rules('new') });
  await store.refresh(['easylist'], true);
  writeFileSync(join(folder, 'easylist.txt'), '');
  assert.match(await make({}, folder).store.load('easylist'), /bundled-easylist/);
});
