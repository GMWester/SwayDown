import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideNavigation, externalTarget, isSwayPage } from '../../apps/desktop/src/main/navigation.ts';

const YT = 'https://www.youtube.com/';
const SIGN_IN = 'https://accounts.google.com/v3/signin/identifier?service=youtube';

const cases: [from: string, to: string, decision: string][] = [
  [YT, 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'stay'],
  [YT, 'https://studio.youtube.com/', 'stay'],
  [YT, 'https://music.youtube.com/', 'stay'],
  [YT, 'https://consent.youtube.com/m?continue=x', 'stay'],
  [YT, 'https://youtu.be/aqz-KE-bpKQ', 'stay'],
  [YT, SIGN_IN, 'stay'],
  [YT, 'https://accounts.google.co.uk/accounts/SetSID', 'stay'],
  [YT, 'https://myaccount.google.com/', 'stay'],
  // the robot check has to be answered in the same window to count
  [YT, 'https://www.google.com/sorry/index?continue=https://www.youtube.com/', 'stay'],
  [YT, 'https://www.google.com/search?q=x', 'browser'],
  [YT, 'https://example.com/', 'browser'],
  [YT, 'https://youtube.com.example.com/', 'browser'],
  [YT, 'https://accounts.google.com.example.com/', 'browser'],
  [YT, 'https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fexample.com%2F', 'browser'],
  [YT, 'mailto:?body=x', 'browser'],
  // a work or school account signs in on its own organisation's page
  [SIGN_IN, 'https://login.example-school.edu/saml', 'stay'],
  ['https://login.example-school.edu/saml', 'https://accounts.google.com/samlrp/acs', 'stay'],
  [SIGN_IN, 'http://login.example-school.edu/', 'refuse'],
  [YT, 'javascript:alert(1)', 'refuse'],
  [YT, 'file:///etc/passwd', 'refuse'],
  [YT, 'vnd.youtube:aqz-KE-bpKQ', 'refuse'],
  [YT, 'nonsense', 'refuse'],
];

for (const [from, to, decision] of cases) {
  test(`${new URL(from).hostname} -> ${to}: ${decision}`, () => assert.equal(decideNavigation(from, to), decision));
}

test('links that leave YouTube go straight to where they point, without YouTube\'s counter', () => {
  assert.equal(
    externalTarget('https://www.youtube.com/redirect?event=video_description&redir_token=abc&q=https%3A%2F%2Fexample.com%2Fa%3Fb%3D1&v=x'),
    'https://example.com/a?b=1',
  );
  assert.equal(externalTarget('https://example.com/a'), 'https://example.com/a');
});

test('a redirect that hides something other than a web page is not followed', () => {
  const link = 'https://www.youtube.com/redirect?q=javascript%3Aalert(1)';
  assert.equal(externalTarget(link), link);
});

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
    SIGN_IN,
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
