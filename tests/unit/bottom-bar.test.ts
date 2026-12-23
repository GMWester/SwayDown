import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addSubscriptions } from '../../packages/core/src/bottom-bar.ts';

interface Entry {
  pivotBarItemRenderer: { pivotIdentifier: string; title: { runs: { text: string }[] }; navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: string } } } };
}

/** What YouTube sent a phone without an account on 2026-12-23. */
const guide = () => JSON.parse(readFileSync(new URL('../fixtures/phone-guide.json', import.meta.url), 'utf8')) as { items: [{ pivotBarRenderer: { items: Entry[] } }] };
const names = ({ items: [bar] }: ReturnType<typeof guide>) => bar.pivotBarRenderer.items.map(({ pivotBarItemRenderer }) => pivotBarItemRenderer.pivotIdentifier);
const added = (language: string) => {
  const with_ = guide();
  addSubscriptions(with_, language);
  return with_.items[0].pivotBarRenderer.items[2]!.pivotBarItemRenderer;
};

test('the subscriptions stand before the person\'s own page, as in YouTube\'s app', () => {
  const bar = guide();
  addSubscriptions(bar, 'en');
  assert.deepEqual(names(bar), ['FEwhat_to_watch', 'FEshorts', 'FEsubscriptions', 'FElibrary']);
  assert.equal(added('en').navigationEndpoint.commandMetadata.webCommandMetadata.url, '/feed/subscriptions');
});

test('the entry is made like the ones beside it', () => {
  const shape = (one: unknown): unknown =>
    one && typeof one === 'object' ? (Array.isArray(one) ? one.map(shape) : Object.fromEntries(Object.entries(one).sort().map(([name, value]) => [name, shape(value)]))) : typeof one;
  const [, , library] = guide().items[0].pivotBarRenderer.items;
  assert.deepEqual(shape(added('en')), shape(library!.pivotBarItemRenderer));
});

test('the word is YouTube\'s own in the language of the page', () => {
  const word = (language: string) => added(language).title.runs[0]!.text;
  assert.equal(word('en'), 'Subscriptions');
  assert.equal(word('de'), 'Abos');
  assert.equal(word('pt'), 'Inscrições');
  assert.equal(word('pt-PT'), 'Subscrições');
  assert.equal(word('fr-CH'), 'Abonnements');
  assert.equal(word('tlh'), 'Subscriptions');
  assert.equal(word('constructor'), 'Subscriptions');
});

test('when YouTube has them itself, they are there once', () => {
  const bar = guide();
  addSubscriptions(bar, 'en');
  addSubscriptions(bar, 'en');
  assert.deepEqual(names(bar), ['FEwhat_to_watch', 'FEshorts', 'FEsubscriptions', 'FElibrary']);
});

test('the bar may also come along with a page', () => {
  const page = { contents: {}, guideResponse: guide() };
  addSubscriptions(page, 'en');
  assert.equal(names(page.guideResponse)[2], 'FEsubscriptions');
});

test('everything else stays as it is', () => {
  const others = [null, undefined, 7, 'items', [], {}, { items: 'none' }, { items: [null, 7, {}] }, { items: [{ pivotBarRenderer: null }, { pivotBarRenderer: {} }, { pivotBarRenderer: { items: [] } }] }, { guideResponse: null }, { items: [{ pivotBarRenderer: { items: [null, {}] } }] }];
  for (const other of others.slice(0, -1)) {
    const before = structuredClone(other);
    addSubscriptions(other, 'en');
    assert.deepEqual(other, before);
  }
  assert.doesNotThrow(() => addSubscriptions(others.at(-1), 'en'));
});
