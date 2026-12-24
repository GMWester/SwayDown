// The way to YouTube's custom feeds, which YouTube has only on its page for computers.

import assert from 'node:assert/strict';
import { tapAt } from './glass.ts';
import { html, pause, phoneTest, until, type Phone } from './harness.ts';
import { player } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

/** Every page tells whether uBlock Origin's fixes were there before anything of its own. */
const VIEW = '<meta name="viewport" content="width=device-width"><script>fetch(`/told?${window.early}&${location.host}${location.pathname}`)</script>';
/** YouTube's two home pages as far as SwayDown goes by them. */
const site = (feeds: boolean) => (request: Request) => {
  const { url, headers } = request;
  if (url.hostname === 'www.youtube.com' && url.searchParams.get('app') === 'desktop') {
    // Only somebody who is signed in has any.
    const own = feeds && /LOGIN_INFO=/.test(headers.cookie ?? '');
    return html(
      `<ytd-masthead><div id="container" class="ytd-masthead">YouTube's bar</div></ytd-masthead><div style="height: 80px"></div>
      <h1>Desktop</h1><p><a id="video" href="/watch?v=fed&loop" style="display: block; height: 60px">A video</a></p><p><a id="channel" href="/@channel" style="display: block; height: 60px">A channel</a></p>`,
      `${VIEW}<script>var ytInitialData = ${JSON.stringify({ chip: own ? 'ATTRIBUTE_FILTER_TYPE_CUSTOM_FEED_CREATE_FEED' : 'Music' })}</script>`,
    );
  }
  const page = player(request);
  if (page) return page;
  const home = html(
    `<ytm-feed-filter-chip-bar-renderer><div class="chip-bar-contents"><ytm-chip-cloud-chip-renderer><span class="chip-text">All</span></ytm-chip-cloud-chip-renderer> <ytm-chip-cloud-chip-renderer>Music</ytm-chip-cloud-chip-renderer></div></ytm-feed-filter-chip-bar-renderer><h1>Phone ${url.pathname}</h1>`,
    VIEW,
  );
  return { ...home, headers: { ...home.headers, 'set-cookie': 'LOGIN_INFO=the-sign-in; Domain=.youtube.com; Path=/; Secure; HttpOnly' } };
};

const has = (phone: Phone, what: string) => phone.page.evaluate<boolean>(`Boolean(document.querySelector('${what}'))`);
async function tap(phone: Phone, what: string): Promise<void> {
  await until(() => has(phone, what), `${what} on the page`);
  const place = await phone.page.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector('${what}').getBoundingClientRect(); return { x: (mozInnerScreenX + box.x + box.width / 2) * devicePixelRatio, y: (mozInnerScreenY + box.y + box.height / 2) * devicePixelRatio }; })()`);
  await tapAt(place);
}

phoneTest('whoever has custom feeds finds them beside "All", and what is opened there opens as always', async (phone) => {
  assert.equal(await has(phone, 'sway-button'), false, 'nobody knows of them yet');
  // SwayDown has looked in the meantime. From the next page on the button is there.
  await until(async () => {
    await phone.page.open('/');
    await pause(1500);
    return has(phone, 'ytm-chip-cloud-chip-renderer + sway-button');
  }, 'the button', 40_000);
  await phone.keep('feeds-button');
  // uBlock Origin gets to know that page beforehand, so that it need not be loaded twice.
  await until(() => phone.requests.some(({ url }) => url.href === 'https://www.youtube.com/robots.txt'), 'uBlock Origin to meet the other page');
  await pause(1000);
  await tap(phone, 'sway-button');
  await until(() => phone.page.evaluate(`location.hostname === 'www.youtube.com' && Boolean(document.querySelector('sway-feeds'))`), 'the custom feeds');
  await phone.keep('feeds-page');
  await pause(1500);
  assert.equal(phone.requests.filter(({ url }) => url.searchParams.get('app') === 'desktop').length, 2, 'looked at once, and opened once');

  await tap(phone, '#video');
  await until(() => phone.video.evaluate(`location.pathname + location.search === '/watch?v=fed&loop'`), 'the video above it');
  await phone.key('BACK');
  await pause(800);
  await tap(phone, '#channel');
  await until(() => phone.page.evaluate(`location.href === 'https://m.youtube.com/@channel'`), "the channel on the phone's page");
  await phone.key('BACK');
  await until(() => has(phone, 'sway-feeds'), 'the custom feeds again');
  await tap(phone, 'sway-feeds button');
  await until(() => phone.page.evaluate(`location.href === 'https://m.youtube.com/'`), "YouTube's home page");

  // But for the tiny files that uBlock Origin meets both sites on.
  const told = phone.requests.filter(({ url }) => url.pathname === '/told' && !url.search.endsWith('robots.txt')).map(({ url }) => url.search);
  assert.deepEqual(told.filter((one) => !one.startsWith('?true')), [], 'every page had the fixes before anything of its own');
  assert.equal(phone.requests.filter(({ url }) => url.pathname === '/@channel').length, 1, 'and none was loaded twice');
}, { site: site(true), minutes: 2.5 });

phoneTest('without custom feeds there is no button', async (phone) => {
  const asked = () => phone.requests.some(({ url }) => url.hostname === 'www.youtube.com');
  await until(asked, 'SwayDown to look', 30_000);
  await pause(1000);
  await phone.page.open('/');
  await pause(1500);
  assert.equal(await has(phone, 'sway-button'), false);
}, { site: site(false) });
