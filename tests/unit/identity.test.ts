import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineUserAgent, fallbackUserAgent } from '../../apps/desktop/src/main/identity.ts';

test('names the engine and nothing else', () => {
  assert.equal(
    engineUserAgent(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SwayDown/0.1.0 Chrome/156.0.8078.159 Electron/45.8.2 Safari/537.36',
    ),
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
  );
});

test('the second sign-in attempt names a different browser on each system', () => {
  assert.match(fallbackUserAgent('win32'), /^Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64; rv:(\d+)\.0\) Gecko\/20100101 Firefox\/\1\.0$/);
  assert.match(fallbackUserAgent('darwin'), /Macintosh; Intel Mac OS X 10\.15/);
  assert.match(fallbackUserAgent('linux'), /X11; Linux x86_64/);
});
