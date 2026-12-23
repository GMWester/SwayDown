import assert from 'node:assert/strict';
import { html, pause, phoneTest, shell, until } from './harness.ts';
import type { Request } from '../stand-in/internet.ts';

const site = ({ url, headers }: Request) => {
  if (url.hostname === 'accounts.google.com') {
    return {
      ...html('<h1>Sign in</h1><button id="go" onclick="location = \'https://m.youtube.com/signed-in\'">Next</button>'),
      headers: { 'content-type': 'text/html', 'set-cookie': 'SID=mine; Domain=google.com; Path=/; Max-Age=9999999; Secure' },
    };
  }
  if (url.pathname === '/signed-in') {
    return { status: 302, headers: { location: '/', 'set-cookie': 'LOGIN_INFO=mine; Path=/; Max-Age=9999999; Secure; HttpOnly' } };
  }
  return html(`
    <h1>${url.hostname}</h1><p id="who">${headers.cookie ?? 'nobody'}</p>
    <a id="out" href="https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fexample.com%2Fa">A link below a video</a><br><br>
    <a id="out-new" target="_blank" href="https://example.com/b">Another</a><br><br>
    <a id="sign-in" href="https://accounts.google.com/v3/signin">Sign in</a><br><br>
    <a id="sign-in-new" target="_blank" href="https://accounts.google.com/v3/signin">Sign in, new window</a><br><br>
    <a id="other-app" href="intent://m.youtube.com/#Intent;package=com.google.android.youtube;end">Open app</a><br><br>
    <select id="quality"><option>Auto</option><option value="hd">1080p</option></select>`);
};

const heading = `document.querySelector('h1')?.textContent`;
/** What the app asked Android to open. Android notes the host only. */
const opened = async () => (await shell(`logcat -d | grep 'START u0.*act=android.intent.action.VIEW' || true`)).match(/(?<=dat=)\S+/g) ?? [];

phoneTest('other sites open in the browser, and the page stays', async (phone) => {
  await phone.page.tap('#out');
  await until(async () => (await opened()).length === 1, 'the browser to be asked for');
  assert.match((await opened())[0]!, /^https:\/\/example\.com\//);
  await phone.open();
  await phone.page.tap('#out-new');
  await until(async () => (await opened()).length === 2, 'the browser to be asked for again');
  await phone.open();
  // Into YouTube's own app is not where anybody here wants to go.
  await phone.page.tap('#other-app');
  await pause(1500);
  assert.equal((await opened()).length, 2);
  assert.equal(await phone.page.evaluate(heading), 'm.youtube.com');
}, { site });

phoneTest('signing in stays in the app and lasts', async (phone) => {
  assert.equal(await phone.page.evaluate(`document.querySelector('#who').textContent`), 'nobody');
  await phone.page.tap('#sign-in-new');
  await until(() => phone.page.evaluate(`${heading} === 'Sign in'`), 'the sign-in page');
  // Android gives passkeys to browsers it knows and to nobody else, so Google should not offer them.
  assert.equal(await phone.page.evaluate(`typeof PublicKeyCredential`), 'undefined');
  await phone.page.tap('#go');
  await until(() => phone.page.evaluate(`document.querySelector('#who')?.textContent === 'LOGIN_INFO=mine'`), 'YouTube, signed in');
  // The engine takes a moment to put a new sign-in on the disk.
  await pause(2000);
  await phone.restart();
  assert.equal(await phone.page.evaluate(`document.querySelector('#who').textContent`), 'LOGIN_INFO=mine');
  assert.equal((await opened()).length, 0);
}, { site });

phoneTest('lists to choose from open and take the choice', async (phone) => {
  await phone.page.tap('#quality');
  await phone.tapText('1080p');
  await until(() => phone.page.evaluate(`document.querySelector('#quality').value === 'hd'`), 'the choice');
}, { site });
