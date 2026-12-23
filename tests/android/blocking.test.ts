import assert from 'node:assert/strict';
import { html, pause, phoneTest, until, type Phone } from './harness.ts';
import type { Request } from '../stand-in/internet.ts';

/** A page that uses its ad data the way YouTube does: at once, in the first script on the page. */
function site({ url }: Request) {
  if (url.pathname === '/youtubei/v1/player') {
    return { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ videoDetails: { videoId: 'next' }, adPlacements: [1], adSlots: [3] }) };
  }
  if (url.hostname !== 'm.youtube.com') return { status: 204 };
  return html(
    `<h1>A video</h1>
    <img src="https://i.ytimg.com/vi/x/hqdefault.jpg"><img src="https://googleads.g.doubleclick.net/pagead/id">
    <script>fetch('/api/stats/ads?ver=2'); fetch('/api/stats/watchtime?ns=yt');</script>`,
    `<script>
      var ytInitialPlayerResponse = { videoDetails: { videoId: 'x' }, adPlacements: [1], playerAds: [2], adSlots: [3] };
      window.first = JSON.stringify(ytInitialPlayerResponse);
      // The site for phones reads the answers this way.
      window.next = () => fetch('/youtubei/v1/player', { method: 'POST', body: '{}' }).then((r) => r.text()).then(JSON.parse).then(JSON.stringify);
    </script>`,
  );
}

const asked = (phone: Phone, part: string) => phone.requests.some(({ url }) => (url.hostname + url.pathname).includes(part));

phoneTest('the very first page after installing is without ads', async (phone) => {
  await until(() => asked(phone, 'i.ytimg.com') && asked(phone, 'api/stats/watchtime'), 'the page to be complete');
  assert.ok(!asked(phone, 'doubleclick'));
  assert.ok(!asked(phone, 'api/stats/ads'));
  // uBlock Origin is late for the first page of a site, which is then loaded once more, before
  // anybody could have started a video.
  const first = await until(async () => {
    const first = await phone.page.evaluate<string>('window.first');
    return !/adPlacements|playerAds|adSlots/.test(first) && first;
  }, 'the page without ads', 5000);
  assert.match(first, /videoDetails/, 'the video itself is untouched');
  await pause(1500);
  assert.ok(phone.requests.filter(({ url }) => url.hostname === 'm.youtube.com' && url.pathname === '/').length <= 2, 'loaded again once at most');
  // The next video fetches its data instead of loading a page.
  const next = await phone.page.evaluate<string>('window.next()');
  assert.doesNotMatch(next, /adPlacements|adSlots/);
  assert.match(next, /"videoId":"next"/);
}, { site });

phoneTest('switched off, YouTube is as it comes, also after a restart', async (phone) => {
  await phone.flick('Block ads and trackers');
  assert.match(await phone.page.evaluate('window.first'), /adPlacements/);
  await until(() => asked(phone, 'doubleclick') && asked(phone, 'api/stats/ads'), 'the ads to be asked for');
  await phone.restart();
  assert.match(await phone.page.evaluate('window.first'), /adPlacements/);
  await phone.flick('Block ads and trackers');
  await until(async () => !/adPlacements/.test(await phone.page.evaluate<string>('window.first')), 'the ads to be gone again');
}, { site });
