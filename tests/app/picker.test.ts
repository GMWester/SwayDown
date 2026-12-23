import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appTest, html, launchApp, until, type LaunchOptions, type Running } from './harness.ts';

/** A page built from YouTube's own names, with the kinds of things people want gone. */
const PAGE = html(`
  <style>
    body { margin: 0; font: 16px sans-serif; display: flex; gap: 20px }
    ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer, ytd-rich-shelf-renderer, ytd-rich-item-renderer, ytd-comments, div { display: block }
    ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer { width: 160px; height: 40px; background: #dde }
    ytd-rich-shelf-renderer { width: 420px; padding: 10px; background: #eed; margin-bottom: 10px }
    ytd-rich-item-renderer { width: 200px; height: 60px; background: #ded; margin-bottom: 6px }
    #comments { width: 420px; height: 60px; background: #edd }
  </style>
  <div id="guide">
    <ytd-guide-entry-renderer class="style-scope ytd-guide-section-renderer"><a href="/" title="Home">Home</a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer class="style-scope ytd-guide-section-renderer" active><a id="endpoint" title="Shorts"><b id="shorts-word">Shorts</b></a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer class="style-scope ytd-guide-section-renderer"><a href="/feed/subscriptions" title="Subscriptions">Subscriptions</a></ytd-guide-entry-renderer>
  </div>
  <div id="contents">
    <ytd-rich-shelf-renderer is-shorts has-paygated><h2 id="shelf-7f3a91" onclick="window.pressed = true">Shorts shelf</h2></ytd-rich-shelf-renderer>
    <ytd-rich-shelf-renderer><h2>Breaking news</h2></ytd-rich-shelf-renderer>
    <ytd-mini-guide-entry-renderer><a aria-label="Home" href="/">Home again</a></ytd-mini-guide-entry-renderer>
    <ytd-mini-guide-entry-renderer><a aria-label="Shorts" href="/shorts/" id="mini">Shorts again</a></ytd-mini-guide-entry-renderer>
    <ytd-rich-item-renderer lockup="true"><a href="/watch?v=a" title="A video called one">one</a></ytd-rich-item-renderer>
    <ytd-rich-item-renderer lockup="true"><a href="/watch?v=b">two</a></ytd-rich-item-renderer>
    <ytd-rich-item-renderer lockup="true"><a href="/watch?v=c">three</a></ytd-rich-item-renderer>
    <ytd-comments id="comments" class="style-scope ytd-watch-flexy"><p>comments</p></ytd-comments>
  </div>`);

async function picking(run: (it: Running) => Promise<void>, options: LaunchOptions = {}) {
  const it = await launchApp({ site: () => PAGE, settings: {}, ...options });
  try {
    await run(it);
  } finally {
    await it.close();
  }
}

const start = async (it: Running) => {
  const panel = await it.panel('Blocking');
  await panel.getByRole('button', { name: 'Hide something on the page' }).click();
  await it.youtube.getByText('Click what you want to hide').waitFor();
};
const tool = (it: Running, name: string) => it.youtube.getByRole('button', { name, exact: true });
/** A real click in the middle of something, whatever lies on top of it. */
const point = async (it: Running, selector: string) => {
  const box = (await it.youtube.locator(selector).boundingBox())!;
  await it.youtube.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await it.youtube.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
};
const rules = (it: Running) => (JSON.parse(readFileSync(join(it.data, 'settings.json'), 'utf8')) as { blocking: { ownRules: string } }).blocking.ownRules;
const traces = (it: Running) => it.youtube.evaluate(() => document.querySelectorAll('sway-picker').length);

appTest('what was clicked goes away, and stays away', () =>
  picking(async (it) => {
    await start(it);
    await point(it, '#shorts-word');
    // One step, past the wrapper that is just as big as the word itself.
    await tool(it, 'Wider').click();
    await it.youtube.getByText('1 thing on this page').waitFor();
    await tool(it, 'Hide').click();
    await until(async () => !(await it.youtube.locator('#shorts-word').isVisible()), 'it to go at once');
    assert.equal(rules(it), 'www.youtube.com##ytd-guide-entry-renderer:has(> a[title="Shorts"])', 'told apart from its neighbours by what it is called');
    await tool(it, 'Done').click();
    assert.equal(await traces(it), 0);

    await until(async () => {
      await it.youtube.reload();
      return !(await it.youtube.locator('#shorts-word').isVisible());
    }, 'it to be gone after loading the page again');
    assert.equal(await it.youtube.getByText('Subscriptions').isVisible(), true, 'its neighbours stay');
  }));

appTest('names things the way YouTube does, never by what changes from day to day', () =>
  picking(async (it) => {
    const picked = async (selector: string, wider = 0) => {
      await start(it);
      await point(it, selector);
      for (let i = 0; i < wider; i += 1) await tool(it, 'Wider').click();
      const before = rules(it);
      await tool(it, 'Hide').click();
      const now = await until(() => rules(it) !== before && rules(it), 'the rule');
      await tool(it, 'Undo').click();
      await until(() => rules(it) === before, 'it to be taken back');
      return now;
    };
    assert.equal(await picked('#shelf-7f3a91', 1), 'www.youtube.com##ytd-rich-shelf-renderer[is-shorts]');
    assert.equal(await picked('#mini', 1), 'www.youtube.com##ytd-mini-guide-entry-renderer:has(> a[href="/shorts/"])', 'where it leads is better than its name, which differs by language');
    assert.equal(await picked('#comments p', 1), 'www.youtube.com##ytd-comments#comments');
    const heading = await picked('#shelf-7f3a91');
    assert.ok(!heading.includes('7f3a91'), heading);
    assert.equal(await it.youtube.locator('#comments').isVisible(), true, 'everything is back');
  }));

appTest('says how much would go, before anything does', () =>
  picking(async (it) => {
    await start(it);
    await point(it, 'ytd-rich-item-renderer a >> nth=0');
    await tool(it, 'Wider').click();
    await it.youtube.getByText('3 things on this page').waitFor();
    await tool(it, 'Narrower').click();
    assert.equal(await it.youtube.getByText('three').isVisible(), true, 'nothing is gone yet');
    await tool(it, 'Cancel').click();
    assert.equal(await traces(it), 0);
    assert.equal(rules(it), '');
  }));

appTest('the page never notices, and Escape stops it', () =>
  picking(async (it) => {
    await start(it);
    await point(it, '#shelf-7f3a91');
    assert.equal(await it.youtube.evaluate(() => (window as unknown as { pressed?: boolean }).pressed ?? false), false);
    await it.youtube.keyboard.press('Escape');
    await until(async () => (await traces(it)) === 0, 'it to stop');
    await it.youtube.click('#shelf-7f3a91');
    assert.equal(await it.youtube.evaluate(() => (window as unknown as { pressed?: boolean }).pressed), true, 'then clicks work again');
    assert.equal(it.youtube.url(), 'https://www.youtube.com/');
  }));

appTest('a right click can start with the thing under the mouse', () =>
  picking(async (it) => {
    await it.app.evaluate(({ Menu }) => {
      Menu.prototype.popup = function () {
        const item = this.items.find(({ label }) => label === 'Hide this')!;
        (item.click as () => void)();
      };
    });
    await it.youtube.click('#comments p', { button: 'right' });
    await tool(it, 'Hide').waitFor();
    await tool(it, 'Wider').click();
    await tool(it, 'Hide').click();
    await until(() => rules(it) === 'www.youtube.com##ytd-comments#comments', 'the rule');
  }));
