import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EXCLUDE_MATCHES, MATCHES } from '../../apps/android/extension/where.ts';
import { isSwayPage } from '../../apps/desktop/src/main/navigation.ts';

/** The browser's own way to read such a pattern. */
function covers(patterns: string[], address: string): boolean {
  const url = URL.parse(address);
  return patterns.some((pattern) => {
    const [, scheme, host] = /^(https):\/\/([^/]+)\/\*$/.exec(pattern)!;
    if (`${scheme}:` !== url?.protocol) return false;
    return host!.startsWith('*.') ? url.hostname === host!.slice(2) || url.hostname.endsWith(host!.slice(1)) : url.hostname === host;
  });
}

test('on the phone SwayDown\'s code runs on the same pages as on the computer', () => {
  const { navigation } = JSON.parse(readFileSync(new URL('../fixtures/addresses.json', import.meta.url), 'utf8')) as { navigation: { current: string; target: string }[] };
  const addresses = [
    ...navigation.flatMap(({ current, target }) => [current, target]),
    'https://m.youtube.com/watch?v=x',
    'https://youtube.com/',
    'https://accounts.youtube.com/accounts/SetSID',
    'http://www.youtube.com/',
  ];
  for (const address of addresses) {
    assert.equal(covers(MATCHES, address) && !covers(EXCLUDE_MATCHES, address), isSwayPage(address), address);
  }
});
