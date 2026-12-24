// Does YouTube's own phone page still understand SwayDown? The page and its code come from YouTube, the
// data and the video from here. So nothing is watched, and YouTube has nobody to ask for a sign-in.
//
//   node apps/android/build.mjs && node tools/look/phone-player.mjs [folder for photos]
//
// It needs Chrome: the one that is installed, or the one CHROMIUM names. Firefox's engine is tried on phones.

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { own, START, startPage, videoPage } from '../../tests/stand-in/own-video.ts';

const root = resolve(import.meta.dirname, '../..');
const photos = process.argv[2];
const extension = join(root, 'apps/android/app/src/main/assets/extensions/swaydown');

// The page in a phone's Firefox, as the app has it.
const PHONE = {
  viewport: { width: 412, height: 800 },
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0',
};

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
  // What the scripts beside the page tell the extension.
  await context.addInitScript('window.told = {}; window.browser = { runtime: { sendMessage: async (sent) => void (told.sent = sent) } };');
  for (const name of scripts) await context.addInitScript(readFileSync(join(extension, `${name}.js`), 'utf8'));
  const styles = readFileSync(join(extension, 'layers-look.css'), 'utf8');
  await context.addInitScript(`{
    for (const what of ['open', 'about']) document.addEventListener('sway-' + what, ({ detail }) => { told[what] = JSON.parse(detail); });
    new MutationObserver((_, me) => {
      if (!document.head) return;
      me.disconnect();
      document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(styles)} }));
    }).observe(document, { childList: true, subtree: true });
  }`);
  const page = await context.newPage();
  const code = [];
  page.on('response', (response) => void (response.url().includes('/s/_/') && code.push(response.text().catch(() => ''))));
  await page.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (/(^|\.)youtube\.com$/.test(url.hostname) && url.pathname.startsWith('/s/')) return route.continue();
    const answer = own({ url, headers: request.headers(), body: request.postDataBuffer() });
    if (answer) return route.fulfill(answer);
    if (request.isNavigationRequest() && url.hostname === 'm.youtube.com') {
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
    /** All of YouTube's own scripts and styles so far. */
    code: async () => (await Promise.all(code)).join('\n'),
    photo: async (name) => void (photos && (await page.screenshot({ path: join(photos, `${name}.png`) }))),
  };
}

const home = await startPage();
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
    const { paused, at } = await state();
    check('a video that was opened starts by itself', !paused && at > 0.2, { paused, at });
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
    const whole = await state();
    await page.setViewportSize({ width: 800, height: 412 });
    await page.waitForTimeout(500);
    check('sideways it can fill every edge, and upright it stays whole', whole.fit === 'contain' && (await state()).fit === 'cover', [whole, await state()]);
    await page.setViewportSize({ width: 412, height: 800 });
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

  // SwayDown's buttons
  {
    const { page, photo } = await open(START, ['download-buttons']);
    const arrow = page.locator('sway-button');
    await arrow.waitFor({ timeout: 20_000 }).catch(() => {});
    await photo('arrow');
    await arrow.tap({ timeout: 3000 }).catch(() => {});
    const { sent } = await page.evaluate('told');
    check('the arrow to the downloads is beside the search', sent?.kind === 'downloads', sent ?? null);
  }
  {
    const { page, code } = await open(`${START}watch?v=first000001`, ['download-buttons']);
    await page.waitForSelector('#movie_player', { timeout: 20_000 });
    await page.waitForTimeout(1500);
    check('the row of buttons under a video goes by the same name', (await code()).includes('ytCompactifyVideoActionBarViewModelActionButtons'), null);
  }
} finally {
  await browser.close();
}
console.log(changed ? `\n${changed} things are not as they were` : '\nYouTube understands SwayDown as before');
process.exit(changed ? 1 : 0);
