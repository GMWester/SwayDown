// Does YouTube's own phone page still understand SwayDown? The page and its code come from YouTube, the
// data and the video from here. So nothing is watched, and YouTube has nobody to ask for a sign-in.
//
//   node apps/android/build.mjs && node tools/look/phone-player.mjs [folder for photos]
//
// It needs Chrome: the one that is installed, or the one CHROMIUM names. Firefox's engine is tried on phones.

import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const root = resolve(import.meta.dirname, '../..');
const photos = process.argv[2];
const extension = join(root, 'apps/android/app/src/main/assets/extensions/swaydown');
const film = readFileSync(join(root, 'tests/fixtures/media/wide.webm'));
const bar = readFileSync(join(root, 'tests/fixtures/phone-guide.json'), 'utf8');
const LENGTH = 12;

// The page in a phone's Firefox, as the app has it.
const PHONE = {
  viewport: { width: 412, height: 800 },
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0',
};
const START = 'https://m.youtube.com/';

const words = (text) => ({ runs: [{ text }] });
const toVideo = (id) => ({ watchEndpoint: { videoId: id }, commandMetadata: { webCommandMetadata: { url: `/watch?v=${id}`, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } } });
const toChannel = { browseEndpoint: { browseId: 'UCours', canonicalBaseUrl: '/@ours' }, commandMetadata: { webCommandMetadata: { url: '/@ours', webPageType: 'WEB_PAGE_TYPE_CHANNEL', rootVe: 3611 } } };

const player = (id) => ({
  responseContext: {},
  playabilityStatus: { status: 'OK', playableInEmbed: true },
  videoDetails: { videoId: id, title: `Video ${id}`, lengthSeconds: String(LENGTH), channelId: 'UCours', shortDescription: 'Ours', thumbnail: { thumbnails: [] }, allowRatings: true, viewCount: '1', author: 'A channel', isPrivate: false, isLiveContent: false },
  streamingData: {
    expiresInSeconds: '21540',
    formats: [{ itag: 43, url: `${START}film.webm`, mimeType: 'video/webm; codecs="vp9, opus"', bitrate: 250000, width: 320, height: 180, lastModified: '1', contentLength: String(film.length), quality: 'medium', fps: 30, qualityLabel: '360p', projectionType: 'RECTANGULAR', averageBitrate: 250000, audioQuality: 'AUDIO_QUALITY_LOW', approxDurationMs: String(LENGTH * 1000), audioSampleRate: '48000', audioChannels: 1 }],
  },
});

const beside = (id) => ({
  responseContext: {},
  currentVideoEndpoint: toVideo(id),
  contents: {
    singleColumnWatchNextResults: {
      results: {
        results: {
          contents: [
            { slimVideoMetadataSectionRenderer: { videoId: id, contents: [{ slimVideoInformationRenderer: { title: words(`Video ${id}`), expandedSubtitle: words('1 view') } }, { slimOwnerRenderer: { title: words('A channel'), navigationEndpoint: toChannel, thumbnail: { thumbnails: [] } } }] } },
            { itemSectionRenderer: { sectionIdentifier: 'related-items', contents: Array.from({ length: 8 }, (_, at) => ({ videoWithContextRenderer: { videoId: `related000${at}`, headline: words(`Related ${at}`), lengthText: words('5:00'), navigationEndpoint: toVideo(`related000${at}`), thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/none.jpg', width: 320, height: 180 }] }, shortBylineText: words('A channel') } })) } },
          ],
        },
      },
    },
  },
  playerOverlays: { playerOverlayRenderer: { decoratedPlayerBarRenderer: { decoratedPlayerBarRenderer: { playerBar: { multiMarkersPlayerBarRenderer: { markersMap: [{ key: 'DESCRIPTION_CHAPTERS', value: { chapters: [0, 5, 9].map((start) => ({ chapterRenderer: { title: { simpleText: `At ${start}` }, timeRangeStartMillis: start * 1000 } })) } }] } } } } } },
});

/** The start page turned into the page of a video. */
function videoPage(home, id) {
  const change = (what, from, to) => {
    if (!from.test(page)) throw new Error(`YouTube's page is built differently now: ${what} was not found`);
    page = page.replace(from, () => to);
  };
  let page = home;
  change('its data', /var ytInitialData = '.*?';/s, `var ytInitialData = ${JSON.stringify(JSON.stringify(beside(id))).replaceAll('<', '\\u003c')};`);
  change('its video', /var ytInitialPlayerResponse = null;/, `var ytInitialPlayerResponse = ${JSON.stringify(player(id))};`);
  change('its kind', /window\['ytPageType'\] = "browse";/, 'window["ytPageType"] = "watch";');
  change('its command', /window\['ytCommand'\] = \{.*?\};window/s, `window['ytCommand'] = ${JSON.stringify(toVideo(id))};window`);
  change('its address', /window\['ytUrl'\] = [^;]*;/, `window['ytUrl'] = ${JSON.stringify(`/watch?v=${id}`)};`);
  // As phones with Firefox are told.
  return page.replace('ytcfg.set({', 'ytcfg.set({"MWEB_CUSTOM_CONTROL":true,');
}

const browser = await chromium.launch({
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' }),
  ...(process.env.HTTPS_PROXY && { proxy: { server: process.env.HTTPS_PROXY } }),
  args: ['--autoplay-policy=no-user-gesture-required'],
});

let changed = 0;
function check(what, fine, seen) {
  if (!fine) changed += 1;
  console.log(`${fine ? 'as before' : 'CHANGED  '}  ${what}${fine ? '' : `: ${JSON.stringify(seen)}`}`);
}

/** Opens YouTube's page with SwayDown's scripts and styles in it. */
async function open(address, scripts) {
  const context = await browser.newContext(PHONE);
  for (const name of scripts) await context.addInitScript(readFileSync(join(extension, `${name}.js`), 'utf8'));
  const styles = readdirSync(extension).filter((name) => name === 'layers-look.css').map((name) => readFileSync(join(extension, name), 'utf8')).join('');
  await context.addInitScript(`{
    window.told = {};
    for (const what of ['open', 'about']) document.addEventListener('sway-' + what, ({ detail }) => { told[what] = JSON.parse(detail); });
    new MutationObserver((_, me) => {
      if (!document.head) return;
      me.disconnect();
      document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(styles)} }));
    }).observe(document, { childList: true, subtree: true });
  }`);
  const page = await context.newPage();
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const youTube = /(^|\.)youtube\.com$/.test(url.hostname);
    if (youTube && url.pathname.startsWith('/s/')) return route.continue();
    if (youTube && url.pathname === '/film.webm') {
      const [, from = '0', to] = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '') ?? [];
      const end = to ? Number(to) : film.length - 1;
      return route.fulfill({ status: 206, headers: { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', 'content-range': `bytes ${from}-${end}/${film.length}` }, body: film.subarray(Number(from), end + 1) });
    }
    if (youTube && url.pathname.startsWith('/youtubei/')) {
      const raw = route.request().postDataBuffer();
      const asked = raw ? JSON.parse(raw[0] === 0x1f ? gunzipSync(raw) : raw) : {};
      if (url.pathname.endsWith('/guide')) return route.fulfill({ contentType: 'application/json', body: bar });
      if (url.pathname.endsWith('/player')) return route.fulfill({ json: player(asked.videoId) });
      if (url.pathname.endsWith('/next')) return route.fulfill({ json: beside(asked.videoId) });
      return route.fulfill({ json: { responseContext: {} } });
    }
    if (route.request().isNavigationRequest() && url.hostname === 'm.youtube.com') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: url.pathname === '/watch' ? videoPage(home, url.searchParams.get('v')) : home });
    }
    return route.abort();
  });
  await page.goto(address, { waitUntil: 'domcontentloaded' });
  const glass = await context.newCDPSession(page);
  const touch = (type, spots) => glass.send('Input.dispatchTouchEvent', { type, touchPoints: spots.map(([x, y], id) => ({ x, y, id })) });
  return {
    page,
    /** One finger along a line, or held in one place. */
    async finger(from, to = from, time = 160) {
      await touch('touchStart', [from]);
      for (let step = 1; step <= 10; step += 1) {
        await page.waitForTimeout(time / 10);
        if (to !== from) await touch('touchMove', [[0, 1].map((axis) => from[axis] + ((to[axis] - from[axis]) * step) / 10)]);
      }
      await touch('touchEnd', []);
    },
    order: (what, detail) => page.evaluate(([name, text]) => void document.dispatchEvent(new CustomEvent(`sway-${name}`, { detail: text })), [what, JSON.stringify(detail)]),
    photo: async (name) => void (photos && (await page.screenshot({ path: join(photos, `${name}.png`) }))),
  };
}

const home = await (await fetch(START, { headers: { 'user-agent': PHONE.userAgent, 'accept-language': 'en' } })).text();
try {
  // The page of a video
  {
    const { page, finger, order, photo } = await open(`${START}watch?v=first000001`, ['layers', 'media', 'no-open-app']);
    await page.waitForSelector('#movie_player', { timeout: 20_000 });
    await page.waitForTimeout(1500);
    const state = () =>
      page.evaluate(() => {
        const video = document.querySelector('#movie_player video');
        const { x, y, width, height } = video.getBoundingClientRect();
        return { at: video.currentTime, paused: video.paused, speed: video.playbackRate, full: document.fullscreenElement?.id ?? null, place: [x, y, width, height].map(Math.round), fit: getComputedStyle(video).objectFit };
      });
    const play = async (at = 1) => {
      await page.evaluate((time) => {
        const own = document.querySelector('#movie_player');
        own.unMute();
        own.seekTo(time);
        own.playVideo();
        dispatchEvent(new CustomEvent('updateui'));
      }, at);
      await page.waitForTimeout(700);
    };
    await play();
    await photo('video');
    const first = await state();
    check('a video plays, at the very top of its page', !first.paused && first.place[1] === 0 && first.place[2] === 412, first);
    const { about } = await page.evaluate('told');
    check('the page says what plays', about?.title === 'Video first000001' && about.channel === 'A channel' && about.picture?.startsWith('https://'), about);

    await order('order', { what: 'pause' });
    await page.waitForTimeout(700);
    const stopped = await state();
    await order('order', { what: 'seek', to: 8 });
    await page.waitForTimeout(700);
    const moved = await state();
    await order('order', { what: 'play' });
    await page.waitForTimeout(700);
    check('it can be paused, moved and played from outside', stopped.paused && Math.abs(moved.at - 8) < 0.3 && !(await state()).paused, [stopped, moved, await state()]);

    await play();
    await order('chapter', true);
    await page.waitForTimeout(400);
    check('the chapters are where they were in its data', Math.abs((await state()).at - 5.3) < 0.6, await state());

    // YouTube's own movements, which SwayDown leaves to it
    await play(0);
    await finger([340, 130], [340, 130], 20);
    await page.waitForTimeout(60);
    await finger([340, 130], [340, 130], 20);
    await page.waitForTimeout(500);
    check('a double tap jumps ten seconds', (await state()).at > 9.5, await state());
    await play();
    const held = finger([340, 130], [340, 130], 1500);
    await page.waitForTimeout(1200);
    const fast = await state();
    await held;
    check('holding plays at double speed', fast.speed === 2, fast);
    await play();
    await finger([206, 200], [206, 40]);
    await page.waitForTimeout(900);
    const up = await state();
    await finger([206, 250], [206, 560]);
    await page.waitForTimeout(900);
    check('a swipe up fills the display, and a swipe down leaves it', up.full === 'player-container-id' && (await state()).full === null, [up, await state()]);

    await play();
    await order('full', true);
    await page.waitForTimeout(900);
    await photo('upright');
    const full = await state();
    check('upright full screen gives the picture the whole height', full.place.join() === '0,0,412,800' && full.fit === 'contain', full);
    await order('fill', true);
    await page.waitForTimeout(300);
    check('it can fill every edge', (await state()).fit === 'cover', await state());
    await order('fill', false);
    await order('full', false);
    await page.waitForTimeout(700);

    await page.evaluate(() => void [...document.querySelectorAll('a')].find((one) => one.getAttribute('href') === '/@ours')?.click());
    await page.waitForTimeout(500);
    const { open: channel } = await page.evaluate('told');
    check('a channel is handed to the page below', channel?.address === '/@ours' && page.url().includes('/watch'), [channel, page.url()]);
    await page.evaluate(() => void [...document.querySelectorAll('a')].find((one) => one.getAttribute('href')?.includes('related0001'))?.click());
    await page.waitForTimeout(500);
    check('a related video opens in its place', page.url().includes('related0001'), page.url());
  }

  // The same page with YouTube's bar above it, as the other pages have it
  {
    const { page, photo } = await open(`${START}watch?v=first000001`, ['no-open-app']);
    await page.waitForSelector('ytm-mobile-topbar-renderer button', { timeout: 20_000 });
    await page.waitForTimeout(1500);
    await page.click('[aria-label="More options"]', { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(700);
    await photo('menu');
    const seen = await page.evaluate(() => ({
      app: [...document.querySelectorAll('button, a')].filter((one) => /\bapp\b/i.test(one.textContent + (one.ariaLabel ?? '')) && one.checkVisibility()).map((one) => one.textContent || one.ariaLabel),
      menu: [...document.querySelectorAll('ytm-menu-item')].filter((one) => one.checkVisibility()).map((one) => one.textContent),
    }));
    check("nothing leads into YouTube's own app", !seen.app.length, seen.app);
    check('its menu has everything else', seen.menu.length > 2, seen.menu);
  }

  // The start page
  {
    const { page, photo } = await open(START, ['layers', 'no-open-app', 'subscriptions-in-bar']);
    await page.waitForSelector('ytm-pivot-bar-item-renderer', { timeout: 20_000 });
    await page.waitForTimeout(1500);
    await photo('start');
    const tabs = await page.evaluate(() => [...document.querySelectorAll('.pivot-bar-item-tab')].map((one) => one.className.match(/pivot-(?!bar)[\w-]+/)?.[0] ?? one.innerText.trim()));
    check('the subscriptions are in the bar at the bottom', tabs.includes('pivot-subs') && tabs.length >= 4, tabs);
    await page.evaluate((detail) => void dispatchEvent(new CustomEvent('navigate', { detail })), { href: '/watch?v=first000001' });
    await page.waitForTimeout(500);
    const { open: video } = await page.evaluate('told');
    check('a video is handed to the page above', video?.address === '/watch?v=first000001' && new URL(page.url()).pathname === '/', [video, page.url()]);
  }
} finally {
  await browser.close();
}
console.log(changed ? `\n${changed} things are not as they were` : '\nYouTube understands SwayDown as before');
process.exit(changed ? 1 : 0);
