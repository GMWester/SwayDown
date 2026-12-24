// Pictures of YouTube's real phone pages in SwayDown's themes, and what in them stays as YouTube has it.
// YouTube shows a machine without an account not everything, but the pages people see most.
//
//   node tools/look/phone-themes.mjs <folder for the pictures>
//
// It needs Chrome: the one that is installed, or the one CHROMIUM names.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, devices } from 'playwright-core';
import { Appearance } from '../../packages/core/src/appearance.ts';

const out = process.argv[2] ?? 'build/phone-themes';
mkdirSync(out, { recursive: true });
const LOOKS = {
  youtube: { theme: 'youtube' },
  gray: { theme: 'gray' },
  black: { theme: 'black' },
  own: { theme: 'custom', colors: { background: '#fff4e0', boxes: '#ffe3b8', text: '#3b2500', accent: '#c2410c' } },
};
const PAGES = { home: '/', search: '/results?search_query=blender', channel: '/@BlenderOfficial', playlist: '/playlist?list=PLav47HAVZMjnTFVZL-aImCQIC0uLZtNCz', you: '/feed/library' };

/** Boxes in YouTube's own dark gray or white, which a theme should have changed. */
const LEFT = (own) => {
  const found = new Map();
  for (const one of document.querySelectorAll('*')) {
    const { width, height } = one.getBoundingClientRect();
    const [, r, g, b, a] = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(getComputedStyle(one).backgroundColor) ?? [];
    if (width < 60 || height < 20 || a === '0' || !one.checkVisibility() || one.closest('.html5-video-player')) continue;
    if (!own.includes([r, g, b].join()) && ['15,15,15', '33,33,33', '40,40,40', '255,255,255', '242,242,242'].includes([r, g, b].join())) found.set(`${one.localName}.${[...one.classList].slice(0, 2).join('.')} rgb(${r} ${g} ${b})`, true);
  }
  return [...found.keys()];
};

const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' }), ...(process.env.HTTPS_PROXY && { proxy: { server: process.env.HTTPS_PROXY } }) });
for (const [name, look] of Object.entries(LOOKS)) {
  const appearance = new Appearance({ known: {}, save() {}, look: () => look, fetch: async () => '' });
  const { palette } = appearance;
  const wear = appearance.forPage('https://www.youtube.com/');
  const context = await browser.newContext({ ...devices['Pixel 7'], colorScheme: wear?.dark ? 'dark' : 'light', userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0', locale: 'en-US', ignoreHTTPSErrors: Boolean(process.env.HTTPS_PROXY) });
  if (wear) {
    await context.addInitScript((css) => {
      new MutationObserver((_, me) => {
        if (!document.head) return;
        me.disconnect();
        document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
      }).observe(document, { childList: true, subtree: true });
    }, wear.css);
  }
  for (const [what, path] of Object.entries(PAGES)) {
    const page = await context.newPage();
    // Now and then the first try is lost on the way.
    for (let tries = 0; tries < 3; tries += 1) {
      if (await page.goto(`https://m.youtube.com${path}`, { waitUntil: 'domcontentloaded', timeout: 30_000 }).then(() => true, () => false)) break;
    }
    await page.waitForTimeout(5000);
    await page.screenshot({ path: join(out, `${name}-${what}.png`), scale: 'css' });
    const own = [palette?.background, palette?.boxes].filter(Boolean).map((color) => color.match(/[0-9a-f]{2}/g).map((part) => Number.parseInt(part, 16)).join());
    const left = wear ? await page.evaluate(LEFT, own) : [];
    console.log(`${name} ${what}${left.length ? `, left as they were: ${left.join('; ')}` : ''}`);
    await page.close();
  }
  await context.close();
}
await browser.close();
