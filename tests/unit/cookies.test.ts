import assert from 'node:assert/strict';
import { test } from 'node:test';
import { netscapeCookies } from '../../packages/core/src/cookies.ts';

test('writes cookies the way the downloader reads them', () => {
  const text = netscapeCookies([
    { name: 'SID', value: 'abc', domain: '.youtube.com', path: '/', secure: false, httpOnly: false, expirationDate: 1790000000.7 },
    { name: '__Secure-1PSID', value: 'x=y', domain: '.youtube.com', path: '/', secure: true, httpOnly: true, expirationDate: 1790000000 },
    { name: 'YSC', value: 'only now', domain: 'www.youtube.com', hostOnly: true, path: '/', secure: true, httpOnly: false },
  ]);
  assert.deepEqual(text.split('\n'), [
    '# Netscape HTTP Cookie File',
    '.youtube.com\tTRUE\t/\tFALSE\t1790000000\tSID\tabc',
    '#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1790000000\t__Secure-1PSID\tx=y',
    'www.youtube.com\tFALSE\t/\tTRUE\t0\tYSC\tonly now',
    '',
  ]);
});

test('a cookie cannot smuggle in another line', () => {
  const text = netscapeCookies([{ name: 'a', value: 'b\n.evil.test\tTRUE', domain: '.youtube.com', path: '/', secure: true, httpOnly: false }]);
  assert.equal(text.split('\n').length, 2);
});
