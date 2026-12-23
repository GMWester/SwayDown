import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { appTest, html, launchApp, until, type LaunchOptions, type Running } from './harness.ts';

/** The parts of YouTube's pages that matter here, with the names YouTube gives them. */
const ROW = `
  <ytd-watch-metadata><div id="actions"><div id="menu"><ytd-menu-renderer>
    <div id="top-level-buttons-computed"><yt-button-view-model><button aria-label="Share">Share</button></yt-button-view-model></div>
    <div id="flexible-item-buttons"><ytd-download-button-renderer><button aria-label="Download" onclick="window.upsell = true">Download</button></ytd-download-button-renderer></div>
  </ytd-menu-renderer></div></div></ytd-watch-metadata>`;
const SHELF = `
  <div id="shelf" style="display: flex; gap: 20px; margin: 20px">
    <a id="thumb" href="/watch?v=dubbedVideo&pp=tracker"><img alt="" width="320" height="180" style="background: #456"></a>
    <a id="list-thumb" href="/playlist?list=PL3"><img alt="" width="320" height="180" style="background: #465"></a>
    <a id="words" href="/watch?v=dubbedVideo">a link in words</a>
    <a id="outside" href="https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fexample.com%2Fx">another site</a>
  </div>
  <p id="text">some words</p><textarea id="comment">typed</textarea>`;
const MENU = '<ytd-menu-service-item-download-renderer><div id="menu-item" onclick="window.upsell = true">Download</div></ytd-menu-service-item-download-renderer>';

const page = (body: string) => html(`${body}
  <script>
    // Moving to another video without loading a page, the way YouTube does it.
    window.go = (id) => { history.pushState({}, '', '/watch?v=' + id); document.querySelector('ytd-watch-metadata')?.remove(); document.body.insertAdjacentHTML('afterbegin', window.row); };
    window.row = ${JSON.stringify(ROW)};
  </script>`);

async function on(address: string, body: string, run: (it: Running) => Promise<void>, options: LaunchOptions = {}) {
  const it = await launchApp({ site: () => page(body), settings: {}, ...options });
  try {
    await it.youtube.goto(`https://www.youtube.com${address}`);
    await run(it);
  } finally {
    await it.close();
  }
}

const own = (it: Running) => it.youtube.getByRole('button', { name: 'Download with SwayDown' });
const panelShows = async (it: Running, title: string | RegExp) => {
  const panel = await until(() => it.app.windows().find((one) => one.url().startsWith('sway://ui/panel.html')), 'the panel');
  await panel.getByRole('heading', { name: title }).waitFor();
  return panel;
};
const upsold = (it: Running) => it.youtube.evaluate(() => (window as unknown as { upsell?: boolean }).upsell ?? false);

appTest('one Download button under every video, in place of YouTube\'s own', () =>
  on('/watch?v=aqz-KE-bpKQ', ROW, async (it) => {
    await own(it).waitFor();
    assert.equal(await own(it).count(), 1);
    assert.equal(await it.youtube.locator('ytd-download-button-renderer').isVisible(), false);
    // YouTube's styles often arrive after its buttons.
    await it.youtube.addStyleTag({ content: '#actions { display: flex; align-items: center } #actions button { height: 43px } #menu { height: 36px }' });
    await until(async () => {
      const [ours, theirs] = await Promise.all([own(it), it.youtube.getByRole('button', { name: 'Share' })].map((one) => one.boundingBox()));
      return ours!.height === 43 && theirs!.height === 43 && ours!.y === theirs!.y;
    }, 'it to be as tall as its neighbours, and level with them');
    await own(it).click();
    await panelShows(it, /Big Buck Bunny/);

    for (const id of ['dubbedVideo', 'jNQXAC9IVRw']) await it.youtube.evaluate((next) => (window as unknown as { go(id: string): void }).go(next), id);
    await own(it).waitFor();
    assert.equal(await own(it).count(), 1, 'still one after moving on without loading a page');
    await panelShows(it, 'Me at the zoo');
    assert.equal(await upsold(it), false);
  }));

appTest('YouTube\'s Download in its menus opens SwayDown instead of asking for Premium', () =>
  on('/watch?v=aqz-KE-bpKQ', MENU, async (it) => {
    await it.youtube.click('#menu-item');
    await panelShows(it, /Big Buck Bunny/);
    assert.equal(await upsold(it), false);
  }));

appTest('a thumbnail offers a download while the mouse is on it', () =>
  on('/', SHELF, async (it) => {
    assert.equal(await own(it).count(), 0);
    await it.youtube.hover('#words');
    assert.equal(await own(it).count(), 0, 'links in words are left alone');
    await it.youtube.hover('#thumb');
    await own(it).waitFor();
    const [button, thumb] = await Promise.all([own(it).boundingBox(), it.youtube.locator('#thumb img').boundingBox()]);
    assert.ok(button!.x >= thumb!.x && button!.y >= thumb!.y && button!.x + button!.width < thumb!.x + thumb!.width / 2, 'in its corner');
    await own(it).click();
    await panelShows(it, 'Un vídeo doblado');
    assert.equal(it.youtube.url(), 'https://www.youtube.com/', 'without opening the video');
    await it.youtube.hover('#comment');
    await until(async () => (await own(it).count()) === 0, 'the button to go when the mouse leaves');
  }));

appTest('right-clicking offers what fits the thing under the mouse', () =>
  on('/', SHELF, async (it) => {
    await it.app.evaluate(({ Menu }) => {
      Menu.prototype.popup = function () {
        Object.assign(globalThis, { menu: this });
      };
    });
    const menu = async (selector: string) => {
      await it.app.evaluate(() => Object.assign(globalThis, { menu: null }));
      await it.youtube.click(selector, { button: 'right' });
      return until(() => it.app.evaluate(() => (globalThis as unknown as { menu: Electron.Menu | null }).menu?.items.filter(({ type }) => type !== 'separator').map(({ label }) => label)), 'the menu');
    };
    const choose = (label: string) =>
      it.app.evaluate((_, wanted) => {
        const item = (globalThis as unknown as { menu: Electron.Menu }).menu.items.find((one) => one.label === wanted)!;
        (item.click as () => void)();
      }, label);

    assert.deepEqual((await menu('#thumb')).slice(0, 2), ['Download this video', 'Copy link']);
    await choose('Copy link');
    assert.equal(await it.app.evaluate(({ clipboard }) => clipboard.readText()), 'https://www.youtube.com/watch?v=dubbedVideo');
    await choose('Download this video');
    await panelShows(it, 'Un vídeo doblado');

    assert.equal((await menu('#list-thumb'))[0], 'Download this playlist');
    const outside = await menu('#outside');
    assert.ok(outside.includes('Open in your browser') && !outside.some((label) => /Download/.test(label)), outside.join());
    await choose('Open in your browser');
    assert.deepEqual(await it.opened(), ['https://example.com/x'], 'the site itself, not the way there past YouTube');
    const typing = await menu('#comment');
    assert.ok(['Cut', 'Copy', 'Paste'].every((label) => typing.includes(label)), typing.join());
  }));

const downloadAll = (panel: Page) => panel.getByRole('button', { name: /^Download \d+ videos/ });

appTest('a whole playlist is saved at once, numbered, in a folder of its own', () =>
  on('/playlist?list=PL4', '<h1>list</h1>', async (it) => {
    const panel = await it.panel('This playlist');
    await panel.getByRole('heading', { name: 'Songs for the road' }).waitFor();
    await panel.getByText('1 video is private or gone and will be skipped').waitFor();
    await panel.getByRole('combobox', { name: /Picture/ }).selectOption({ label: '720p' });
    await downloadAll(panel).click();
    const folder = join(it.videos, 'Songs for the road');
    await until(() => {
      try {
        return readdirSync(folder).filter((name) => name.endsWith('.mkv')).length === 3;
      } catch {
        return false;
      }
    }, 'all three to be saved', 11_000);
    assert.deepEqual(readdirSync(folder).sort(), ['1 - Video listed1.mkv', '3 - Video listed3.mkv', '4 - Video listed4.mkv']);
    const fetched = it.asked().filter(({ args }) => args.includes('--progress-template')).map(({ args }) => args[args.indexOf('-f') + 1]);
    assert.deepEqual(fetched, ['398,251', '398,251', '398,251'], '720p for each');
  }));

appTest('without playlist folders they go straight into the chosen folder, and some can be left out', () =>
  on('/playlist?list=PL3', '<h1>list</h1>', async (it) => {
    const panel = await it.panel('This playlist');
    await panel.getByRole('checkbox', { name: /Song 1/ }).uncheck();
    await panel.getByRole('button', { name: 'Download 1 video', exact: true }).click();
    await until(() => readdirSync(it.videos).some((name) => name.endsWith('.mkv')), 'it to be saved');
    assert.deepEqual(readdirSync(it.videos), ['3 - Video listed3.mkv']);
  }, { settings: { downloads: { playlistFolders: false } } }));

appTest('a playlist of 500 does not slow the panel down', () =>
  on('/playlist?list=PL500', '<h1>list</h1>', async (it) => {
    const panel = await it.panel('This playlist');
    await downloadAll(panel).click();
    await panel.getByText(/4\d\d on their way/).waitFor();
    for (const name of ['Settings', 'Blocking', 'Downloads']) {
      const started = performance.now();
      await panel.getByRole('tab', { name, exact: true }).click();
      await panel.getByRole('tab', { name, exact: true, selected: true }).waitFor();
      assert.ok(performance.now() - started < 700, `${name} took ${Math.round(performance.now() - started)} ms`);
    }
    await panel.getByRole('button', { name: 'Stop all' }).click();
    await panel.getByText(/on their way/).waitFor({ state: 'detached' });
  }));

appTest('a video inside a playlist leads to the whole playlist', () =>
  on('/watch?v=aqz-KE-bpKQ&list=PL4', ROW, async (it) => {
    const panel = await it.panel('This video');
    await panel.getByRole('heading', { name: /Big Buck Bunny/ }).waitFor();
    await panel.getByRole('button', { name: 'Get the whole playlist' }).click();
    await panel.getByRole('heading', { name: 'Songs for the road' }).waitFor();
  }));

appTest('each button can be switched off', () =>
  on('/watch?v=aqz-KE-bpKQ', ROW + SHELF, async (it) => {
    await it.youtube.hover('#thumb');
    await new Promise((done) => setTimeout(done, 400));
    assert.equal(await own(it).count(), 0);
    assert.equal(await it.youtube.locator('ytd-download-button-renderer').isVisible(), true, 'then YouTube keeps its own');
  }, { settings: { page: { downloadButtons: false, thumbnailButtons: false } } }));

appTest('when YouTube looks completely different, everything else still leads to a download', () =>
  on('/watch?v=aqz-KE-bpKQ', `<new-layout><section class="unknown">nothing we know</section></new-layout>${SHELF}`, async (it) => {
    const errors: string[] = [];
    it.youtube.on('pageerror', (error) => errors.push(error.message));
    it.youtube.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await it.youtube.evaluate(() => {
      document.body.append(document.createElement('something-new'));
      history.pushState({}, '', '/watch?v=dubbedVideo');
    });
    await it.panel('This video');
    await panelShows(it, 'Un vídeo doblado');
    await it.youtube.hover('#thumb');
    await own(it).waitFor();
    assert.deepEqual(errors, []);
  }));
