import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { appTest, html, launchApp, pageAt, until, type LaunchOptions, type Running, type Site } from './harness.ts';

/** YouTube's page as far as colour goes. The names are the real ones, or new ones after an update of YouTube's. */
const sheet = ([page, box, text, soft, link]: string[]) => `
  [light],html{${page}:#fff;${box}:#fff;${text}:#0f0f0f;${soft}:#606060;${link}:#065fd4;--on-video:#fff}
  [dark],html[dark]{${page}:#0f0f0f;${box}:#212121;${text}:#f1f1f1;${soft}:#aaa;${link}:#3ea6ff;--on-video:#fff}
  body{background:var(${page});color:var(${text})} #box{background:var(${box})} #soft{color:var(${soft})} a{color:var(${link})} #over{color:var(--on-video)}`;
const TODAY = ['--t3e41d7b17b187f69', '--t518e925f61bdcb91', '--tffc2fd3a644f6275', '--t4a6da19e16bf221a', '--t2d807bb79e75606d'];
const TOMORROW = ['--n1', '--n2', '--n3', '--n4', '--n5'];
const BODY = '<div id="box">box</div><p id="soft">soft</p><a href="/watch?v=x">link</a><b id="over">over a video</b><iframe id="chat" src="https://www.youtube.com/live_chat"></iframe>';
const FIRST = `<script>window.first = { page: getComputedStyle(document.documentElement).getPropertyValue('${TODAY[0]}').trim(), dark: document.documentElement.hasAttribute('dark') }</script>`;

const youtube = (names = TODAY, dark = false): Site => ({ url }) => {
  if (url.pathname.endsWith('.css')) return { headers: { 'content-type': 'text/css' }, body: sheet(names) };
  const page = html(url.pathname === '/live_chat' ? '<p id="soft">chat</p>' : BODY, `${FIRST}<link rel="stylesheet" href="/s/_/ss/${names[0]}.css">`);
  return dark ? { ...page, body: String(page.body).replace('<html>', '<html dark>') } : page;
};

async function themed(look: object | null, run: (it: Running) => Promise<void>, options: LaunchOptions = {}) {
  const it = await launchApp({ site: youtube(), settings: look ? { look } : {}, ...options });
  try {
    await run(it);
  } finally {
    await it.close();
  }
}

const colors = (page: Pick<Page, 'evaluate'>) =>
  page.evaluate(() => {
    const of = (selector: string, what: 'color' | 'backgroundColor') => getComputedStyle(document.querySelector(selector)!)[what];
    return { page: of('body', 'backgroundColor'), text: of('body', 'color'), box: of('#box', 'backgroundColor'), link: of('a', 'color'), over: of('#over', 'color'), dark: document.documentElement.hasAttribute('dark') };
  });
const looks = (it: Running, wanted: Partial<Awaited<ReturnType<typeof colors>>>, what: string) =>
  until(async () => {
    const now = await colors(it.youtube);
    const wrong = Object.entries(wanted).filter(([key, value]) => now[key as keyof typeof now] !== value);
    if (wrong.length) throw new Error(JSON.stringify(now));
    return true;
  }, what);
const windowColor = (it: Running) => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBackgroundColor().toLowerCase());
const background = (page: Page, selector: string) => page.evaluate((one) => getComputedStyle(document.querySelector(one)!).backgroundColor, selector);

const UNTOUCHED = { page: 'rgb(255, 255, 255)', text: 'rgb(15, 15, 15)', box: 'rgb(255, 255, 255)', link: 'rgb(6, 95, 212)', dark: false };
const OVER = 'rgb(255, 255, 255)';

appTest('by default YouTube looks the way YouTube wants', () =>
  themed(null, async (it) => {
    await looks(it, UNTOUCHED, 'the page to be left alone');
  }));

appTest('black covers the page, the bar, the panel and the window, from the very first moment', () =>
  themed({ theme: 'black' }, async (it) => {
    assert.deepEqual(await it.youtube.evaluate(() => (window as unknown as { first: object }).first), { page: '#000000', dark: true }, 'before the first script');
    await looks(it, { page: 'rgb(0, 0, 0)', text: 'rgb(241, 241, 241)', box: 'rgb(18, 18, 18)', over: OVER, dark: true }, 'the page');
    assert.equal(await windowColor(it), '#000000');
    assert.equal(await background(it.bar, 'body'), 'rgb(0, 0, 0)');
    const panel = await it.panel('Settings');
    assert.equal(await background(panel, '.panel'), 'rgb(18, 18, 18)');
    const chat = await until(() => it.youtube.frames().find((frame) => frame.url().includes('live_chat')), 'the chat');
    assert.equal(await chat.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(0, 0, 0)', 'the live chat is a page of its own');
  }));

appTest('a theme shows at once when picked, and going back leaves nothing behind', () =>
  themed(null, async (it) => {
    const panel = await it.panel('Settings');
    const pick = (name: string) => panel.getByRole('radio', { name }).check();
    await pick('Dark gray');
    await looks(it, { page: 'rgb(33, 33, 33)', box: 'rgb(46, 46, 46)', dark: true }, 'gray');
    await until(async () => (await background(panel, '.panel')) === 'rgb(46, 46, 46)', 'the panel to follow');
    await pick('Black');
    await looks(it, { page: 'rgb(0, 0, 0)' }, 'black');
    await pick('Same as YouTube');
    await looks(it, UNTOUCHED, 'YouTube to be itself again');
    await until(async () => (await background(panel, '.panel')) === 'rgb(13, 59, 54)', 'the panel to be green again');
    await until(async () => (await windowColor(it)) === '#ffffff', 'the window to follow');
  }));

appTest('own colours: pick them, see them, keep them', () =>
  themed(null, async (it) => {
    const panel = await it.panel('Settings');
    await panel.getByRole('radio', { name: 'Your own colours' }).check();
    await looks(it, { page: 'rgb(33, 33, 33)', dark: true }, 'it to begin as dark gray');
    const well = (name: string) => panel.getByLabel(name, { exact: true });
    await well('Background').fill('#102030');
    await well('Boxes and menus').fill('#203040');
    await well('Text').fill('#ffeedd');
    await well('Buttons and links').fill('#ff8800');
    await looks(it, { page: 'rgb(16, 32, 48)', box: 'rgb(32, 48, 64)', text: 'rgb(255, 238, 221)', link: 'rgb(255, 136, 0)', over: OVER }, 'the four colours');
    await until(() => {
      const saved = JSON.parse(readFileSync(join(it.data, 'settings.json'), 'utf8')) as { look: unknown };
      assert.deepEqual(saved.look, { theme: 'custom', colors: { background: '#102030', boxes: '#203040', text: '#ffeedd', accent: '#ff8800' } });
      return true;
    }, 'them to be saved');

    assert.equal(await panel.getByText(/hard to read/).count(), 0);
    await well('Text').fill('#152535');
    await panel.getByText(/hard to read/).waitFor();
    const readable = await panel.evaluate(() => getComputedStyle(document.querySelector('.panel')!).color);
    assert.notEqual(readable, 'rgb(21, 37, 53)', 'the panel itself can still be read');
    await panel.getByRole('button', { name: 'Start over' }).click();
    await looks(it, { page: 'rgb(33, 33, 33)', text: 'rgb(241, 241, 241)' }, 'the first colours again');

    await well('Background').fill('#fff8e7');
    await looks(it, { page: 'rgb(255, 248, 231)', dark: false }, 'a light background to make a light page');
  }));

appTest('YouTube renaming its colours does not break a theme', () =>
  themed({ theme: 'black' }, async (it) => {
    await looks(it, { page: 'rgb(0, 0, 0)', box: 'rgb(18, 18, 18)', over: OVER }, 'the new names to be learnt');
    await it.youtube.goto('https://www.youtube.com/feed/subscriptions');
    const first = await it.youtube.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), TOMORROW[0]!);
    assert.equal(first, '#000000', 'and known from then on');
    assert.equal(JSON.parse(readFileSync(join(it.data, 'youtube-colors.json'), 'utf8'))['www.youtube.com'].names['--n1'], '#0f0f0f');
  }, { site: youtube(TOMORROW) }));

appTest('YouTube switching to light by itself does not undo a dark theme', () =>
  themed({ theme: 'gray' }, async (it) => {
    await looks(it, { dark: true }, 'gray');
    await it.youtube.evaluate(() => document.documentElement.removeAttribute('dark'));
    await looks(it, { dark: true, page: 'rgb(33, 33, 33)' }, 'it to be dark again');
    const panel = await it.panel('Settings');
    await panel.getByRole('radio', { name: 'Same as YouTube' }).check();
    await looks(it, UNTOUCHED, 'what YouTube wanted in the meantime');
  }, { site: youtube(TODAY, true) }));

appTest('Google\'s sign-in keeps its own colours', () =>
  themed({ theme: 'black' }, async (it) => {
    await it.youtube.goto('https://accounts.google.com/v3/signin/identifier');
    const seen = await it.youtube.evaluate(() => ({ dark: document.documentElement.hasAttribute('dark'), page: getComputedStyle(document.body).backgroundColor, ours: getComputedStyle(document.documentElement).getPropertyValue('--sway-ground') }));
    assert.deepEqual(seen, { dark: false, page: 'rgba(0, 0, 0, 0)', ours: '' });
  }, { site: (request) => (request.url.hostname === 'accounts.google.com' ? html('<h1>Sign in</h1>') : youtube()(request)) }));

appTest('a pop-up of YouTube\'s has the theme too', () =>
  themed({ theme: 'black' }, async (it) => {
    await it.youtube.evaluate(() => void window.open('https://www.youtube.com/live_chat?is_popout=1', 'chat', 'width=400,height=600'));
    const popup = await pageAt(it.app, (url) => url.includes('is_popout'));
    await until(async () => (await popup.evaluate(() => getComputedStyle(document.body).backgroundColor)) === 'rgb(0, 0, 0)', 'the pop-up to be black');
  }));
