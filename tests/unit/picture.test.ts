import assert from 'node:assert/strict';
import { test } from 'node:test';
import { showsTestPage, strangeEdges, TEST_PAGE, type Picture } from '../packaging/picture.ts';

const picture = (color: (x: number, y: number) => readonly number[]): Picture => ({ width: 40, height: 30, at: (x, y) => [...color(x, y)] as [number, number, number] });

test('finds a line of something else at any edge of the screen', () => {
  assert.deepEqual(strangeEdges(picture(() => TEST_PAGE)), []);
  assert.match(strangeEdges(picture((x) => (x === 39 ? [15, 15, 15] : TEST_PAGE))).join(), /right, line 0: 30 of 30/);
  assert.match(strangeEdges(picture((_x, y) => (y < 2 ? [15, 15, 15] : TEST_PAGE))).join(), /top, line 0: 40 of 40.*top, line 1: 40 of 40/);
});

test('a screen that shows something else altogether is not taken for a full one', () => {
  assert.equal(showsTestPage(picture(() => TEST_PAGE)), true);
  assert.equal(showsTestPage(picture(() => [62, 154, 88])), true, 'the same on a screen with other colours');
  assert.equal(showsTestPage(picture(() => [0, 0, 0])), false);
  assert.equal(showsTestPage(picture(() => [255, 255, 255])), false);
});
