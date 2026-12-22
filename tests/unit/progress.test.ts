import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseProgress } from '../../packages/core/src/progress.ts';

test('reads how far a part has got', () => {
  assert.deepEqual(parseProgress('SWAY|399|downloading|1048576|4194304|NA|524288.5|6'), {
    formatId: '399', done: 1048576, total: 4194304, speed: 524288.5, eta: 6, finished: false,
  });
  assert.deepEqual(parseProgress('SWAY|251-1|finished|4194304|4194304|NA|NA|NA'), {
    formatId: '251-1', done: 4194304, total: 4194304, speed: null, eta: null, finished: true,
  });
});

test('uses the estimate when the size is not known', () => {
  assert.equal(parseProgress('SWAY|95|downloading|1000|NA|50000.4|NA|NA')?.total, 50000);
  assert.equal(parseProgress('SWAY|95|downloading|1000|NA|NA|NA|NA')?.total, null);
});

test('ignores every other line', () => {
  for (const line of ['', '[youtube] x: Downloading webpage', 'SWAY|NA|downloading|1|2|NA|NA|NA', 'SWAY|399', '100% of 4MiB']) {
    assert.equal(parseProgress(line), null, line);
  }
});
