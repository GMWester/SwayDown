// The two pages of the app: YouTube, and above it one that only ever shows a video.

import assert from 'node:assert/strict';
import { html, pause, phoneTest, until, type Phone } from './harness.ts';
import { player, playing, watch } from './player.ts';
import type { Request } from '../stand-in/internet.ts';

/** A start page with videos to tap. It follows its links in place, as YouTube's does. */
const feed = ({ url, headers }: Request) =>
  html(
    `<h1>${url.pathname}</h1><p id="who">${headers.cookie ?? 'nobody'}</p>
    ${['one', 'two', 'three'].map((id) => `<p><a id="${id}" href="/watch?v=${id}&loop"><img src="https://i.ytimg.com/vi/${id}/mqdefault.jpg" width="160" height="90"> Video ${id}</a></p>`).join('')}
    <p><a id="channel" href="/@below">A channel</a></p>
    <div style="height: 200vh"></div>
    <script>
      const follow = (address) => { history.pushState(null, '', address); document.querySelector('h1').textContent = location.pathname; };
      addEventListener('click', (event) => {
        const link = event.target.closest('a[href]');
        if (!link) return;
        event.preventDefault();
        dispatchEvent(new CustomEvent('navigate', { detail: { href: link.getAttribute('href'), element: link } }));
      });
      addEventListener('navigate', ({ detail }) => follow(detail.href));
      addEventListener('popstate', () => { document.querySelector('h1').textContent = location.pathname; });
    </script>`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
  );

const site = (request: Request) => player(request) ?? feed(request);

const plays = (phone: Phone, video: string) =>
  until(async () => {
    const now = await playing(phone);
    return now.video === video && !now.paused && now.at > 0.3;
  }, `the video ${video} to play`, 20_000);

/** Requests for whole pages with a video. */
const loaded = (phone: Phone) => phone.requests.filter(({ url }) => url.pathname === '/watch').length;

phoneTest('a video opens above YouTube and leaves the page below as it was', async (phone) => {
  await phone.page.evaluate('(window.mark = 1, scrollTo(0, 120))');
  await phone.page.touch('#two');
  await plays(phone, 'two');
  assert.deepEqual(await phone.page.evaluate('[window.mark, scrollY, location.pathname]'), [1, 120, '/']);
  // YouTube stops its previews when nobody can see them.
  await until(() => phone.page.evaluate('document.hidden'), 'the page below to know that it is covered');
  assert.equal(await phone.video.evaluate('document.hidden'), false);

  // Back puts the video away, and it plays on.
  await phone.key('BACK');
  await until(() => phone.page.evaluate('!document.hidden'), 'the page below to be there again');
  // A touch only counts on what has been drawn.
  await pause(600);
  const before = (await playing(phone)).played;
  await phone.page.touch('#channel');
  await until(() => phone.page.evaluate(`document.querySelector('h1').textContent === '/@below'`), 'a link below to work');
  await until(async () => (await playing(phone)).played > before + 1, 'the video to go on');
  await phone.key('BACK');
  await until(() => phone.page.evaluate(`document.querySelector('h1').textContent === '/'`), 'the first page');
  assert.equal(await phone.page.evaluate('window.mark'), 1);
}, { site });

phoneTest('another video takes the place of the first without loading a page', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await phone.video.evaluate('window.mark = 1');
  const pages = loaded(phone);
  await phone.video.tap('#related');
  await plays(phone, 'related');
  await phone.key('BACK');
  // Two taps in a row: the last one counts.
  await phone.page.evaluate(`(document.querySelector('#two').click(), document.querySelector('#three').click())`);
  await plays(phone, 'three');
  await pause(1500);
  assert.equal((await playing(phone)).video, 'three');
  assert.equal(await phone.video.evaluate('window.mark'), 1);
  assert.equal(loaded(phone), pages);
}, { site });

phoneTest('what is no video opens below, and the video goes on', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await phone.video.tap('#channel');
  await until(() => phone.page.evaluate(`document.querySelector('h1').textContent === '/@channel' && !document.hidden`), 'the channel below');
  const { played, video } = await playing(phone);
  assert.equal(video, 'one');
  await until(async () => (await playing(phone)).played > played + 1, 'the video to go on');
}, { site });

phoneTest('without internet the message covers the video only', async (phone) => {
  phone.internet.stop();
  await phone.page.evaluate(`document.querySelector('#one').click()`);
  await until(async () => (await phone.screen()).includes("YouTube can't be reached"), 'the message', 20_000);
  await phone.key('BACK');
  await until(async () => !(await phone.screen()).includes("can't be reached"), 'the page below');
  await phone.internet.start();
  await phone.page.touch('#two');
  await plays(phone, 'two');
  assert.doesNotMatch(await phone.screen(), /can't be reached/);
}, { site });

phoneTest('switched off, everything happens in one page', async (phone) => {
  await phone.flick('Small player');
  await phone.page.touch('#one');
  // The stand-in only changes its address, as YouTube's page would before it shows the video itself.
  await until(() => phone.page.evaluate(`location.pathname === '/watch'`), 'the video in the same page');
  await pause(1000);
  await assert.rejects(playing(phone), /no page with a video/);
}, { site });

phoneTest('signing in below a video is known to both pages, and leads back to the video', async (phone) => {
  await watch(phone, '/watch?v=one&loop');
  await phone.video.evaluate(`void setTimeout(() => (location.href = 'https://accounts.google.com/ServiceLogin?service=youtube'))`);
  await until(() => phone.video.evaluate(`document.querySelector('h1')?.textContent === 'Sign in'`), 'the sign-in page above');
  await phone.video.tap('#go');
  await plays(phone, 'one');
  await phone.key('BACK');
  await until(() => phone.page.evaluate(`document.querySelector('#who').textContent === 'LOGIN_INFO=mine'`), 'the page below to know who it is');
}, {
  site: (request) => {
    const { url } = request;
    // Google leads on to YouTube, and YouTube to where it began.
    if (url.pathname === '/finish') return { status: 302, headers: { location: 'https://m.youtube.com/signin?action_handle_signin=true&next=%2Fwatch%3Fv%3Done%26loop' } };
    if (url.hostname === 'accounts.google.com') return html(`<h1>Sign in</h1><button id="go" onclick="location = '/finish'">Next</button>`);
    if (url.pathname === '/signin') return { status: 302, headers: { location: url.searchParams.get('next')!, 'set-cookie': 'LOGIN_INFO=mine; Path=/; Max-Age=9999999; Secure; HttpOnly' } };
    return site(request);
  },
});
