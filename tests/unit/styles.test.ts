// Style rules on the phone's pages, in a browser that takes its time.

import assert from 'node:assert/strict';
import { test } from 'node:test';

const registered: string[] = [];
const onPage: string[] = [];
const moment = () => new Promise((done) => setTimeout(done, Math.random() * 8));
const take = (list: string[], one: string) => void (list.includes(one) && list.splice(list.indexOf(one), 1));

(globalThis as Record<string, unknown>)['browser'] = {
  contentScripts: {
    async register({ css: [rules] }: { css: [{ code: string }] }) {
      await moment();
      registered.push(rules.code);
      return { unregister: async () => (await moment(), take(registered, rules.code)) };
    },
  },
  tabs: {
    query: async () => (await moment(), [{ id: 1, url: 'https://m.youtube.com/' }, { id: 2, url: 'https://accounts.youtube.com/' }]),
    insertCSS: async (id: number, { code }: { code: string }) => (await moment(), onPage.push(`${id} ${code}`)),
    removeCSS: async (id: number, { code }: { code: string }) => (await moment(), take(onPage, `${id} ${code}`)),
  },
};
const { Styles } = await import('../../apps/android/extension/styles.ts');

test('of many colours after one another only the last one stays, however slow the browser is', async () => {
  const styles = new Styles(['https://m.youtube.com/*']);
  await styles.set('first');
  assert.deepEqual([registered, onPage], [['first'], ['1 first']]);
  const all: Promise<void>[] = [];
  for (let step = 0; step < 20; step += 1) {
    all.push(styles.set(`colour ${step}`));
    await new Promise((done) => setTimeout(done, 3));
  }
  await Promise.all(all);
  assert.deepEqual([registered, onPage], [['colour 19'], ['1 colour 19']]);
  // On, off and on again before the first of it is done.
  void styles.set(null);
  void styles.set('again');
  await styles.set(null);
  assert.deepEqual([registered, onPage], [[], []]);
});
