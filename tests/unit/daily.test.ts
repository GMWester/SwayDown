// The daily look at YouTube's page for computers, and what somebody has hidden: the phone's parts that remember.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

const kept: Record<string, unknown> = {};
const onPage = new Map<string, string>();
const asked: { address: string; account: string | undefined }[] = [];
let cookies: string[] = [];
let page: string | null = '';

/** What a script puts into a page. */
function rulesIn(code: string): string {
  let rules = '';
  const document = { getElementById: () => null, createElement: () => ({}), documentElement: { append: (style: { textContent: string }) => (rules = style.textContent) } };
  new Function('document', code)(document);
  return rules;
}
(globalThis as Record<string, unknown>)['browser'] = {
  storage: { local: { get: async (name: string) => ({ [name]: structuredClone(kept[name]) }), set: async (values: object) => void Object.assign(kept, structuredClone(values)) } },
  cookies: { getAll: async () => cookies.map((name) => ({ name })) },
  contentScripts: {
    register: async ({ js: [{ code }], matches: [where] }: { js: [{ code: string }]; matches: [string] }) => {
      const rules = rulesIn(code);
      onPage.set(where, rules);
      return { unregister: async () => void (onPage.get(where) === rules && onPage.delete(where)) };
    },
  },
  tabs: { query: async () => [] },
};
globalThis.fetch = (async (address: string, options: RequestInit) => {
  asked.push({ address, account: options.credentials });
  if (page === null) throw new TypeError('There is no internet');
  return new Response(page);
}) as typeof fetch;

const { Daily } = await import('../../apps/android/extension/daily.ts');
const { Hidden } = await import('../../apps/android/extension/hidden.ts');
type Look = Parameters<(typeof Daily)['open']>[0];
let learnt = 0;
const wearing = (theme: string) => ({ look: { theme }, learn: async () => void (learnt += 1) }) as unknown as Look;

beforeEach(() => {
  for (const key in kept) delete kept[key];
  onPage.clear();
  asked.length = learnt = 0;
  [cookies, page] = [[], ''];
});

const FEEDS = '{"uniqueId":"ATTRIBUTE_FILTER_TYPE_CUSTOM_FEED_CREATE_FEED"}';

test('it looks once a day with the account, and only for somebody who is signed in', async () => {
  let daily = await Daily.open(wearing('youtube'));
  assert.equal(await daily.look(true), false);
  assert.deepEqual([daily.feeds, asked.length], [false, 0], 'nobody is signed in');

  [cookies, page] = [['LOGIN_INFO'], FEEDS];
  assert.equal(await daily.look(true), true, 'signed in, it looks at once');
  assert.deepEqual([daily.feeds, asked], [true, [{ address: 'https://www.youtube.com/?app=desktop', account: 'include' }]]);
  assert.equal(await daily.look(true), false);
  daily = await Daily.open(wearing('youtube'));
  assert.equal(await daily.look(true), false);
  assert.deepEqual([daily.feeds, asked.length], [true, 1], 'not again the same day, not even after a new start');

  // A day later they are gone.
  (kept['looked'] as { at: number }).at -= 25 * 3600_000;
  page = '';
  daily = await Daily.open(wearing('youtube'));
  assert.equal(await daily.look(true), true);
  assert.equal(daily.feeds, false);
});

test('signed out, the way to them goes without asking anybody', async () => {
  [cookies, page] = [['LOGIN_INFO'], FEEDS];
  const daily = await Daily.open(wearing('youtube'));
  await daily.look(true);
  cookies = [];
  assert.equal(await daily.look(true), true);
  assert.deepEqual([daily.feeds, asked.length], [false, 1]);
});

test('switched off, no account is used, and without internet it tries again the next time', async () => {
  cookies = ['LOGIN_INFO'];
  let daily = await Daily.open(wearing('black'));
  page = null;
  assert.equal(await daily.look(false), false);
  page = FEEDS;
  assert.equal(await daily.look(false), false);
  assert.deepEqual([daily.feeds, learnt, asked.map(({ account }) => account)], [false, 1, ['omit', 'omit']], 'only for the theme');
  // Switched on again the same day.
  daily = await Daily.open(wearing('black'));
  assert.equal(await daily.look(true), true);
  assert.equal(daily.feeds, true);
});

test('what was hidden stays hidden, each site for itself, until it is wanted back', async () => {
  let hidden = await Hidden.open();
  await hidden.hide('m.youtube.com##.shelf');
  await hidden.hide('m.youtube.com##.shelf');
  await hidden.hide('m.youtube.com##ytm-chip:nth-child(2)');
  await hidden.hide('www.youtube.com##.promo');
  for (const wrong of ['accounts.google.com##form', '.shelf', 'm.youtube.com##', 'evil.com##m.youtube.com##.x']) await hidden.hide(wrong);
  assert.deepEqual(hidden.rules, ['m.youtube.com##.shelf', 'm.youtube.com##ytm-chip:nth-child(2)', 'www.youtube.com##.promo']);
  onPage.clear();

  hidden = await Hidden.open();
  await hidden.use();
  assert.deepEqual([...onPage], [
    ['https://m.youtube.com/*', '.shelf { display: none !important; }\nytm-chip:nth-child(2) { display: none !important; }'],
    ['https://www.youtube.com/*', '.promo { display: none !important; }'],
  ]);
  await hidden.show('www.youtube.com##.promo');
  await hidden.show('m.youtube.com##.shelf');
  assert.deepEqual([...onPage], [['https://m.youtube.com/*', 'ytm-chip:nth-child(2) { display: none !important; }']]);
});
