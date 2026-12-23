import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chapterFrom, chaptersIn } from '../../packages/core/src/chapters.ts';

/** The part of YouTube's data for a video's page that says where its chapters begin. */
const page = (markersMap: unknown) => ({
  contents: {},
  playerOverlays: { playerOverlayRenderer: { decoratedPlayerBarRenderer: { decoratedPlayerBarRenderer: { playerBar: { multiMarkersPlayerBarRenderer: { markersMap } } } } } },
});
const chapters = (...starts: number[]) => ({ chapters: starts.map((timeRangeStartMillis) => ({ chapterRenderer: { title: { simpleText: 'A chapter' }, timeRangeStartMillis } })) });

test('chapters are found, whoever made them, and the first begins at the start', () => {
  assert.deepEqual(chaptersIn(page([{ key: 'HEATSEEKER', value: { heatmap: {} } }, { key: 'DESCRIPTION_CHAPTERS', value: chapters(0, 61_500, 300_000) }])), [0, 61.5, 300]);
  assert.deepEqual(chaptersIn(page([{ key: 'AUTO_CHAPTERS', value: chapters(20_000) }])), [0, 20]);
});

test('they also come together with other answers', () => {
  const next = page([{ key: 'AUTO_CHAPTERS', value: chapters(0, 9000) }]);
  assert.deepEqual(chaptersIn([{ playerResponse: {} }, { watchNextResponse: next }]), [0, 9]);
  assert.deepEqual(chaptersIn({ watchNextResponse: next }), [0, 9]);
});

test('a video without chapters is told from data about something else', () => {
  assert.deepEqual(chaptersIn(page([])), []);
  assert.deepEqual(chaptersIn({ contents: {}, playerOverlays: {} }), []);
  for (const other of [null, 7, 'text', [], {}, { items: [] }, { contents: {} }]) assert.equal(chaptersIn(other), null);
});

test('next leads to the next one, back to the start of this one, and from there to the one before', () => {
  const starts = [0, 60, 300];
  assert.equal(chapterFrom(starts, 10, true), 60);
  assert.equal(chapterFrom(starts, 60, true), 300);
  assert.equal(chapterFrom(starts, 301, true), undefined);
  assert.equal(chapterFrom(starts, 90, false), 60);
  assert.equal(chapterFrom(starts, 61, false), 0);
  assert.equal(chapterFrom(starts, 1, false), 0);
  assert.equal(chapterFrom([], 90, true), undefined);
  assert.equal(chapterFrom([], 90, false), undefined);
});
