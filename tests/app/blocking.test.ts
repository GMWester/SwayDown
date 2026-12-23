import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appTest, html, launchApp, temporaryFolder, until, type Request, type Running } from './harness.ts';

/** A watch page that uses its ad data the way YouTube does: at once, in the first script on the page. */
function watchPage(request: Request) {
  if (request.url.pathname === '/youtubei/v1/player') {
    return { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ videoDetails: { videoId: 'next' }, adPlacements: [1], playerAds: [2], adSlots: [3] }) };
  }
  if (request.url.hostname !== 'www.youtube.com') return html('');
  return html(
    '<main>video</main>',
    `<script>
      var ytInitialPlayerResponse = { videoDetails: { videoId: 'x' }, adPlacements: [1], playerAds: [2], adSlots: [3] };
      window.seen = JSON.stringify(ytInitialPlayerResponse);
      window.names = Object.getOwnPropertyNames(window).filter((name) => /safeSelf|scriptlet|sway/i.test(name));
      window.next = () => fetch('/youtubei/v1/player', { method: 'POST', body: '{}' }).then((r) => r.json()).then(JSON.stringify);
      window.ad = () => fetch('https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/', { mode: 'no-cors' }).then(() => 'answered', () => 'failed');
      window.track = () => fetch('/api/stats/ads?ver=2').then(() => 'answered', () => 'failed');
      window.history_ = () => fetch('/api/stats/watchtime?ns=yt').then(() => 'answered', () => 'failed');
    </script>`,
  );
}

interface Page {
  seen: string;
  names: string[];
  next(): Promise<string>;
  ad(): Promise<string>;
  track(): Promise<string>;
  history_(): Promise<string>;
}

const count = (it: Running) => it.bar.getByRole('button', { name: /blocked/i }).textContent();

appTest('ads are gone before the page can look at them', async () => {
  const it = await launchApp({ site: watchPage });
  try {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    const seen = await it.youtube.evaluate(() => (window as unknown as Page).seen);
    assert.doesNotMatch(seen, /adPlacements|playerAds|adSlots/);
    assert.match(seen, /videoDetails/, 'the video itself is untouched');
    assert.deepEqual(await it.youtube.evaluate(() => (window as unknown as Page).names), [], 'and nothing gives it away');

    // Moving to another video fetches its data instead of loading a page. uBlock removes the two
    // entries that make ads play and leaves the third, playerAds, on purpose.
    const next = await it.youtube.evaluate(() => (window as unknown as Page).next());
    assert.doesNotMatch(next, /adPlacements|adSlots/);
    assert.match(next, /"videoId":"next"/);
  } finally {
    await it.close();
  }
});

appTest('ad requests never leave the computer, and are counted', async () => {
  const it = await launchApp({ site: watchPage });
  try {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await it.youtube.evaluate(() => (window as unknown as Page).ad());
    await it.youtube.evaluate(() => (window as unknown as Page).track());
    assert.equal(await it.youtube.evaluate(() => (window as unknown as Page).history_()), 'answered', 'watch history still works');
    const reached = it.requests.map(({ url }) => url.hostname + url.pathname);
    assert.deepEqual(reached.filter((address) => /doubleclick|stats\/ads/.test(address)), []);
    assert.ok(reached.includes('www.youtube.com/api/stats/watchtime'));
    await until(async () => /[1-9]/.test((await count(it)) ?? ''), 'the count to show in the bar');
  } finally {
    await it.close();
  }
});

appTest('a script YouTube checks for ad blockers with is answered by a harmless stand-in', async () => {
  const real = { headers: { 'content-type': 'text/javascript' }, body: 'window.fromTheAdServer = true;' };
  const it = await launchApp({ site: (request) => (request.url.hostname === 'www.youtube.com' ? watchPage(request) : real) });
  try {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    const load = (src: string) =>
      it.youtube.evaluate(
        (src) =>
          new Promise((done) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = () => done('loaded');
            script.onerror = () => done('failed');
            document.head.append(script);
          }),
        src,
      );
    // The player loads this one, looks for what it leaves behind, and tells YouTube.
    assert.equal(await load('https://static.doubleclick.net/instream/ad_status.js'), 'loaded');
    const left = await it.youtube.evaluate(() => [(window as unknown as { google_ad_status?: number }).google_ad_status, 'fromTheAdServer' in window]);
    assert.deepEqual(left, [1, false]);
    assert.equal(await load('https://securepubads.g.doubleclick.net/tag/js/gpt.js'), 'loaded');
    const asked = await it.youtube.evaluate(() => fetch('https://static.doubleclick.net/instream/ad_status.js').then((answer) => answer.text(), (error) => `failed: ${error}`));
    assert.match(asked, /google_ad_status ?= ?1/, 'also when a script asks for it');
    assert.deepEqual(it.requests.filter(({ url }) => /doubleclick/.test(url.hostname)), []);
  } finally {
    await it.close();
  }
});

appTest('switched off, YouTube is as it comes', async () => {
  const data = temporaryFolder('data');
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ blocking: { enabled: false } }));
  const it = await launchApp({ site: watchPage, data });
  try {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    assert.match(await it.youtube.evaluate(() => (window as unknown as Page).seen), /adPlacements/);
    assert.equal(await it.youtube.evaluate(() => (window as unknown as Page).ad()), 'answered');
  } finally {
    await it.close();
  }
});

appTest('a person\'s own rules hide things from the first moment', async () => {
  const data = temporaryFolder('data');
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ blocking: { ownRules: 'www.youtube.com##main' } }));
  const it = await launchApp({ site: watchPage, data });
  try {
    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    assert.equal(await it.youtube.locator('main').isVisible(), false);
  } finally {
    await it.close();
  }
});
