import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pictureIn } from '../../packages/page/src/isolated/video-place.ts';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

test('the picture is the part of the player that shows something', () => {
  // As wide as the player, and as YouTube lays it out: the player has the picture's shape.
  assert.deepEqual(pictureIn(box(0, 0, 400, 225), 1920, 1080), box(0, 0, 400, 225));
  // A tall video in a player that is wider: black at both sides.
  assert.deepEqual(pictureIn(box(0, 0, 400, 400), 720, 1280), box(87.5, 0, 225, 400));
  // A cinema film: black above and below.
  assert.deepEqual(pictureIn(box(0, 10, 400, 225), 2400, 1000), box(0, 39.16666666666667, 400, 166.66666666666666));
});

test('before the picture has a size, it is the whole player', () => {
  assert.deepEqual(pictureIn(box(0, 0, 400, 225), 0, 0), box(0, 0, 400, 225));
});
