// Style rules on the phone's pages, in a browser that takes its time.

import assert from 'node:assert/strict';
import { test } from 'node:test';

const moment = () => new Promise((done) => setTimeout(done, Math.random() * 8));

/** A page, as far as a script that puts rules into it can see. */
class Page {
  readonly styles: { id: string; textContent: string; remove(): void }[] = [];
  run(code: string): void {
    const { styles } = this;
    const document = {
      getElementById: (id: string) => styles.find((one) => one.id === id) ?? null,
      createElement: () => {
        const style = { id: '', textContent: '', remove: () => void styles.splice(styles.indexOf(style), 1) };
        return style;
      },
      documentElement: { append: (style: Page['styles'][number]) => void styles.push(style) },
    };
    new Function('document', code)(document);
  }
  get rules(): string[] {
    return this.styles.map(({ textContent }) => textContent);
  }
}

const registered: string[] = [];
let youtube = new Page();
const google = new Page();
/** What a page is like that opens now. */
const opened = () => {
  const page = new Page();
  for (const code of registered) page.run(code);
  return page;
};

(globalThis as Record<string, unknown>)['browser'] = {
  contentScripts: {
    async register({ js: [script] }: { js: [{ code: string }] }) {
      await moment();
      registered.push(script.code);
      return { unregister: async () => (await moment(), void registered.splice(registered.indexOf(script.code), 1)) };
    },
  },
  tabs: {
    query: async () => (await moment(), [{ id: 1, url: 'https://m.youtube.com/' }, { id: 2, url: 'https://accounts.youtube.com/' }]),
    executeScript: async (id: number, { code }: { code: string }) => (await moment(), (id === 1 ? youtube : google).run(code)),
  },
};
const { Styles } = await import('../../apps/android/extension/styles.ts');
const MATCHES = ['https://m.youtube.com/*'];

test('of many colours after one another only the last one stays, however slow the browser is', async () => {
  const styles = new Styles('theme', MATCHES);
  await styles.set('first');
  assert.deepEqual([opened().rules, youtube.rules], [['first'], ['first']]);
  const all: Promise<void>[] = [];
  for (let step = 0; step < 20; step += 1) {
    all.push(styles.set(`colour ${step}`));
    await new Promise((done) => setTimeout(done, 3));
  }
  await Promise.all(all);
  assert.deepEqual([registered.length, opened().rules, youtube.rules], [1, ['colour 19'], ['colour 19']]);
  // On, off and on again before the first of it is done.
  void styles.set(null);
  void styles.set('again');
  await styles.set(null);
  assert.deepEqual([registered, youtube.rules, google.rules], [[], [], []]);
});

test('what was there from the beginning of a page goes, too', async () => {
  await new Styles('theme', MATCHES).set('of the first start');
  youtube = opened();
  registered.length = 0;
  // The app starts anew, and with it the part that knows about the rules. A page may outlive that.
  const styles = new Styles('theme', MATCHES);
  await styles.set('of the first start');
  assert.deepEqual(youtube.rules, ['of the first start']);
  await styles.set(null);
  assert.deepEqual([registered, youtube.rules], [[], []]);
});

test('rules of two kinds do not disturb each other, and come back on a page that was away', async () => {
  const [theme, hidden] = [new Styles('theme', MATCHES), new Styles('hidden', MATCHES)];
  await Promise.all([theme.set('html { "quoted": `${so}` }'), hidden.set('#shelf { display: none }')]);
  assert.deepEqual(youtube.rules.toSorted(), ['#shelf { display: none }', 'html { "quoted": `${so}` }']);
  // The engine had kept a page for going back to, from before all this.
  youtube = new Page();
  await Promise.all([theme.again(), hidden.again()]);
  assert.equal(youtube.rules.length, 2);
  await hidden.set(null);
  assert.deepEqual(youtube.rules, ['html { "quoted": `${so}` }']);
  await theme.set(null);
  youtube = new Page();
  await theme.again();
  assert.deepEqual(youtube.rules, []);
});
