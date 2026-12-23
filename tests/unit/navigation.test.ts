import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decideNavigation, externalTarget, isSwayPage } from '../../apps/desktop/src/main/navigation.ts';

/** The same cases are tried with the phone app. */
const cases = JSON.parse(readFileSync(new URL('../fixtures/addresses.json', import.meta.url), 'utf8')) as {
  navigation: { current: string; target: string; decision: string }[];
  external: { link: string; target: string }[];
};

for (const { current, target, decision } of cases.navigation) {
  test(`${current} -> ${target}: ${decision}`, () => assert.equal(decideNavigation(current, target), decision));
}

for (const { link, target } of cases.external) {
  test(`${link} opens ${target}`, () => assert.equal(externalTarget(link), target));
}

test('share buttons for other sites carry the plain link', () => {
  assert.equal(
    externalTarget('https://www.facebook.com/dialog/share?href=https%3A%2F%2Fyoutu.be%2Faqz-KE-bpKQ%3Fsi%3Dx'),
    'https://www.facebook.com/dialog/share?href=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Daqz-KE-bpKQ',
  );
});

test('SwayDown runs its code on YouTube and nowhere near a password', () => {
  for (const url of ['https://www.youtube.com/', 'https://m.youtube.com/watch?v=x', 'https://youtube.com/', 'https://music.youtube.com/']) {
    assert.equal(isSwayPage(url), true, url);
  }
  for (const url of [
    'https://accounts.google.com/v3/signin/identifier?service=youtube',
    'https://accounts.youtube.com/accounts/SetSID',
    'https://consent.youtube.com/m',
    'https://myaccount.google.com/',
    'https://www.google.com/sorry/index',
    'https://login.example-school.edu/saml',
    'https://www.youtube.com.evil.test/',
    'http://www.youtube.com/',
    'about:blank',
    '',
  ]) {
    assert.equal(isSwayPage(url), false, url);
  }
});
