import assert from 'node:assert/strict';
import { API, html, phoneTest, shell, until, type Phone } from './harness.ts';
import { player, playing, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

const PLAIN = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const site = (request: Request) =>
  player(request) ??
  html(`
    <button id="share" onclick="navigator.share({ title: 'Big Buck Bunny', url: 'https://youtu.be/aqz-KE-bpKQ?si=tracker' })">Share</button><br><br>
    <button id="copy" onclick="navigator.clipboard.writeText('https://youtu.be/aqz-KE-bpKQ?si=tracker')">Copy link</button><br><br>
    <a id="other" target="_blank" href="https://example.com/share?url=https%3A%2F%2Fyoutu.be%2Faqz-KE-bpKQ%3Fsi%3Dtracker">Another site</a><br><br>
    <input id="field">`);

/** Copies the way a person does, and pastes it to see what was copied. */
async function copied(phone: Phone): Promise<string> {
  await phone.page.tap('#copy');
  await phone.page.tap('#field');
  await phone.page.paste();
  return until(() => phone.page.evaluate<string>(`document.querySelector('#field').value`), 'the pasted link');
}

phoneTest('Copy and Share hand over the plain link', async (phone) => {
  assert.equal(await copied(phone), PLAIN);
  await phone.page.tap('#share');
  // Android shows what is about to be shared, since version 10. The slim phone with version 17 has only
  // one app to share with, and goes there without asking.
  if (API >= 29 && API < 37) await until(async () => (await phone.screen()).includes(PLAIN), 'the link in the share window', 30_000);
  else await until(async () => /START u0 \{act=android\.intent\.action\.CHOOSER/.test(await shell('logcat -d')), 'the share window');
}, { site });

phoneTest('a button for another site takes the plain link there', async (phone) => {
  await phone.page.tap('#other');
  await until(async () => /START u0.*dat=https:\/\/example\.com/.test(await shell('logcat -d')), 'the browser to be asked for');
  // Android notes no more than the site, but the link in the page shows what was opened.
  assert.equal(await phone.page.evaluate(`new URL(document.querySelector('#other').href).searchParams.get('url')`), PLAIN);
}, { site });

phoneTest('with plain links switched off the link stays as YouTube made it', async (phone) => {
  await phone.flick('Plain links');
  assert.match(await copied(phone), /si=tracker$/);
}, { site });

phoneTest('nothing of SwayDown is on the pages where people sign in', async (phone) => {
  for (const address of ['https://accounts.google.com/v3/signin', 'https://accounts.youtube.com/accounts/SetSID', 'https://consent.youtube.com/m']) {
    await phone.page.open(address);
    assert.match(await copied(phone), /si=tracker$/, address);
  }
}, { site });

phoneTest('while a video plays, YouTube hears that somebody is there and does not ask', async (phone) => {
  await watch(phone, '/watch?v=first&loop&asks=5');
  await until(async () => (await playing(phone)).played > 6, 'the video to play on', 30_000);
  assert.deepEqual((await playing(phone)).seen, []);
  // Once a minute is enough.
  assert.equal(await phone.video.evaluate('signs'), 1);
}, { site });
