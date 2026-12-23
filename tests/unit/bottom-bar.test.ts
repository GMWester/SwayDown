import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addSubscriptions, removeSubscriptions } from '../../packages/core/src/bottom-bar.ts';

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

test('they can be taken out, whoever put them there', () => {
  const bar = guide();
  addSubscriptions(bar, 'en');
  removeSubscriptions(bar);
  assert.deepEqual(names(bar), ['FEwhat_to_watch', 'FEshorts', 'FElibrary']);
  removeSubscriptions(bar);
  assert.deepEqual(names(bar), ['FEwhat_to_watch', 'FEshorts', 'FElibrary']);
});

test('the bar may also come along with a page', () => {
  const page = { contents: {}, guideResponse: guide() };
  addSubscriptions(page, 'en');
  assert.equal(names(page.guideResponse)[2], 'FEsubscriptions');
  removeSubscriptions(page);
  assert.deepEqual(names(page.guideResponse), names(guide()));
});

test('YouTube Music has a bar like it, which is left alone', () => {
  const music = guide();
  const [home, explore, library] = music.items[0].pivotBarRenderer.items;
  home!.pivotBarItemRenderer.pivotIdentifier = 'FEmusic_home';
  explore!.pivotBarItemRenderer.pivotIdentifier = 'FEmusic_explore';
  library!.pivotBarItemRenderer.pivotIdentifier = 'FEmusic_library_landing';
  const before = structuredClone(music);
  addSubscriptions(music, 'en');
  assert.deepEqual(music, before);
});

test('everything else stays as it is', () => {
  const others = [null, undefined, 7, 'items', [], {}, { items: 'none' }, { items: [null, 7, {}] }, { items: [{ pivotBarRenderer: null }, { pivotBarRenderer: {} }, { pivotBarRenderer: { items: [] } }] }, { guideResponse: null }, { items: [{ pivotBarRenderer: { items: [null, {}] } }] }];
  for (const other of others) {
    const before = structuredClone(other);
    addSubscriptions(other, 'en');
    removeSubscriptions(other);
    assert.deepEqual(other, before);
  }
});
