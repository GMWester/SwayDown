import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ago, bytes, duration } from '../../packages/core/src/format.ts';

const MB = 1024 * 1024;

test('sizes, short enough to compare at a glance', () => {
  assert.deepEqual(
    [0, 900, 900 * 1024, 4.13 * MB, 9.96 * MB, 139.34 * MB, 1023.7 * MB, 1.37 * 1024 * MB, 25 * 1024 * MB].map(bytes),
    ['0 KB', '1 KB', '900 KB', '4.1 MB', '10 MB', '139 MB', '1 GB', '1.4 GB', '25 GB'],
  );
});

test('lengths the way YouTube writes them', () => {
  assert.deepEqual([5, 65, 635, 3600, 3723.6].map(duration), ['0:05', '1:05', '10:35', '1:00:00', '1:02:04']);
});

test('how long ago', () => {
  const now = Date.UTC(2026, 11, 22, 12);
  const since = (minutes: number) => ago(now - minutes * 60_000, now);
  assert.deepEqual([0, 0.5, 1, 45, 60, 200, 60 * 24, 60 * 24 * 9].map(since), [
    'just now', 'just now', '1 minute ago', '45 minutes ago', '1 hour ago', '3 hours ago', '1 day ago', '9 days ago',
  ]);
});
