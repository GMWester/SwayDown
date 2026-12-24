import assert from 'node:assert/strict';
import { isLarge } from './fingers.ts';
import { API, html, NO_TURNING, PACKAGE, pause, type Phone, phoneTest, shell, until } from './harness.ts';
import { player, playing } from './player.ts';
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

const ACTIVITY = `${PACKAGE}/io.github.gmwester.swaydown.MainActivity`;
/** A link that another app hands to Android. Naming SwayDown stands for the person's choice in Android's settings. */
const send = (link: string) => shell(`am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '${link}' -p ${PACKAGE}`);
const videos = (request: Request) => player(request) ?? html(`<h1>${request.url.pathname}</h1><script>addEventListener('navigate', ({ detail }) => { history.pushState(null, '', detail.href); document.querySelector('h1').textContent = location.pathname; })</script>`);
const at = (phone: Phone) => phone.video.evaluate<string>('location.pathname + location.search');

phoneTest('links to YouTube in other apps open where they belong, also those meant for YouTube\'s app', async (phone) => {
  await send('https://youtu.be/aqz-KE-bpKQ?t=9');
  await until(async () => (await at(phone)) === '/watch?v=aqz-KE-bpKQ&t=9' && !(await playing(phone)).paused, 'the video');
  await until(() => isLarge(phone), 'the video to be large');
  await send('vnd.youtube:dQw4w9WgXcQ');
  await until(async () => (await at(phone)) === '/watch?v=dQw4w9WgXcQ', 'the other video');
  await send('https://www.youtube.com/@name');
  await until(() => phone.page.evaluate(`document.querySelector('h1')?.textContent === '/@name'`), 'the channel');
  await until(async () => !(await isLarge(phone)), 'the video to make room');
  assert.equal((await playing(phone)).paused, false);
  // Shared with SwayDown, but nothing that could be downloaded.
  await shell(`am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'Look: https://youtube.com/@shared?si=tracker' -n ${ACTIVITY}`);
  await until(() => phone.page.evaluate(`document.querySelector('h1')?.textContent === '/@shared'`), 'the shared channel');
  // Also when a video fills the whole display.
  if (!NO_TURNING) {
    await send('vnd.youtube:dQw4w9WgXcQ');
    await until(() => isLarge(phone), 'the video to be large');
    await phone.video.tap('#full');
    await until(() => phone.video.evaluate('Boolean(document.fullscreenElement)'), 'full screen');
    await send('https://www.youtube.com/@another');
    await until(() => phone.page.evaluate(`document.querySelector('h1')?.textContent === '/@another' && !document.hidden`), 'the other channel');
    await until(() => phone.video.evaluate('!document.fullscreenElement'), 'the end of full screen');
  }

  // SwayDown was not running at all.
  await shell(`am force-stop ${PACKAGE}`);
  await send('https://m.youtube.com/watch?v=aqz-KE-bpKQ');
  await phone.find();
  await until(async () => (await at(phone)) === '/watch?v=aqz-KE-bpKQ' && (await playing(phone)).played > 0.5, 'the video', 30_000);
  await until(() => isLarge(phone), 'the video to be large');
  await shell(`am force-stop ${PACKAGE}`);
  await send('https://www.youtube.com/@name');
  await phone.find();
  await until(() => phone.page.evaluate(`document.querySelector('h1')?.textContent === '/@name'`), 'the channel', 30_000);

  // Taken from the list of recent apps, after the phone was started anew. That link has had its turn.
  await shell(`am force-stop ${PACKAGE}`);
  await shell(`am start -f 0x10100000 -a android.intent.action.VIEW -d 'https://m.youtube.com/watch?v=aqz-KE-bpKQ' -n ${ACTIVITY}`);
  await phone.find();
  await until(() => phone.page.evaluate(`document.querySelector('h1')?.textContent === '/'`), 'the start page', 30_000);
  assert.equal(await isLarge(phone), false);
}, { site: videos, minutes: 2.5 });

phoneTest('the way to Android\'s settings for links', async (phone) => {
  await shell(`am start -n ${PACKAGE}/io.github.gmwester.swaydown.DetailsActivity`);
  await phone.tapText('Let SwayDown open links');
  const page = API >= 31 ? 'APP_OPEN_BY_DEFAULT_SETTINGS' : 'APPLICATION_DETAILS_SETTINGS';
  await until(async () => new RegExp(`START u0.*act=android\\.settings\\.${page}`).test(await shell('logcat -d')), 'the settings');
}, { site, unless: !(await shell('pm list packages com.android.settings')) && 'this phone has no settings' });

/** The ways into its own app, as YouTube's page draws them from its settings. */
const pushy = () =>
  html(
    `<h1>Start</h1><div id="top"></div><div id="menu"></div>
    <script>
      const flags = ytcfg.data_.EXPERIMENT_FLAGS;
      document.querySelector('#top').innerHTML = (ytcfg.data_.SHOW_OPEN_APP_BUTTON ? '<button>Open App</button>' : '') + (flags.mweb_app_upsell_button ? '<button>Open App</button>' : '<button>Sign in</button>');
      document.querySelector('#menu').innerHTML = '<ytm-menu-item><a>Settings</a></ytm-menu-item><ytm-menu-item><button>Open App</button></ytm-menu-item>';
    </script>`,
    `<script>
      var ytcfg = { d() { return ytcfg.data_ || (ytcfg.data_ = {}); }, get(name) { return ytcfg.d()[name]; }, set(all) { Object.assign(ytcfg.d(), all); }, msgs: { OPEN_APP: 'Open App' } };
      ytcfg.set({ SHOW_OPEN_APP_BUTTON: true, LOGGED_IN: false, EXPERIMENT_FLAGS: { mweb_app_upsell_button: true, another: true } });
    </script>`,
  );

phoneTest('there is no way into YouTube\'s own app, unless that is wanted', async (phone) => {
  const seen = () => phone.page.evaluate<string[]>(`[...document.querySelectorAll('button, a')].filter((one) => one.checkVisibility()).map((one) => one.textContent)`);
  assert.deepEqual(await seen(), ['Sign in', 'Settings']);
  await phone.flick('No "Open App" buttons');
  assert.deepEqual(await seen(), ['Open App', 'Open App', 'Settings', 'Open App']);
}, { site: pushy });
