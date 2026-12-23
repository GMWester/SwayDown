import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { appTest, html, launchApp, root, temporaryFolder, until, type LaunchOptions, type Running } from './harness.ts';

const page = html('<h1>watching</h1>', '<script>window.hello = 1</script>');

async function watching(id: string, run: (it: Running) => Promise<void>, options: LaunchOptions = {}) {
  const it = await launchApp({ site: () => page, settings: {}, ...options });
  try {
    if (id) await it.youtube.goto(`https://www.youtube.com/watch?v=${id}`);
    await run(it);
  } finally {
    await it.close();
  }
}

const checked = async (panel: Page, group: string) =>
  panel.getByRole('group', { name: group }).locator('input:checked').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).labels![0]!.querySelector('.what')!.textContent));

const downloadButton = (panel: Page) => panel.getByRole('button', { name: /^Download \d/ });
const finished = (panel: Page) => panel.getByRole('button', { name: /^Watch / });

appTest('shows what a video offers, with a sensible choice made', () =>
  watching('dubbedVideo', async (it) => {
    const panel = await it.panel('This video');
    await panel.getByRole('heading', { name: 'Un vídeo doblado' }).waitFor();
    await panel.getByText('Blender').waitFor();
    assert.deepEqual(await checked(panel, 'Picture'), ['1080p']);
    assert.deepEqual(await checked(panel, 'Sound'), ['Spanish (Latin America) (original)']);
    assert.deepEqual(await checked(panel, 'Subtitles'), []);
    assert.match((await downloadButton(panel).textContent())!, /94 MB/, '90 for the picture and 4 for the sound');

    await panel.getByRole('radio', { name: /^720p/ }).check();
    await until(async () => /44 MB/.test((await downloadButton(panel).textContent())!), 'the size to follow the choice');
    await panel.getByRole('radio', { name: /^Sound only/ }).check();
    await until(async () => / 4\.1 MB/.test((await downloadButton(panel).textContent())!), 'the size of the sound alone');
  }));

appTest('saves exactly what was chosen, and remembers it for the next video', () =>
  watching('dubbedVideo', async (it) => {
    const panel = await it.panel('This video');
    await panel.getByRole('radio', { name: /^720p/ }).check();
    await panel.getByRole('checkbox', { name: /^Japanese/ }).check();
    await panel.getByRole('checkbox', { name: 'English', exact: true }).check();
    await downloadButton(panel).click();
    await panel.getByRole('tab', { name: 'Downloads', selected: true }).waitFor();
    await finished(panel).waitFor();
    assert.deepEqual(readdirSync(it.videos), ['Un vídeo doblado.mkv']);
    const fetching = it.asked().find(({ args }) => args.includes('--load-info-json') && !args.includes('--skip-download'))!;
    assert.equal(fetching.args[fetching.args.indexOf('-f') + 1], '136,251-1,251-2');

    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    await it.panel('This video');
    await panel.getByRole('heading', { name: /Big Buck Bunny/ }).waitFor();
    assert.deepEqual(await checked(panel, 'Picture'), ['720p']);
  }));

appTest('shows how a download is going, in the panel and in the bar', () =>
  watching('aqz-KE-bpKQ', async (it) => {
    const panel = await it.panel('This video');
    await downloadButton(panel).click();
    await panel.getByRole('progressbar').waitFor();
    await panel.getByText(/\d+ MB of 139 MB/).waitFor();
    await panel.getByText(/3\.1 MB\/s/).waitFor();
    await it.bar.getByRole('button', { name: /1 download running/ }).waitFor();
    await finished(panel).waitFor();
    await it.bar.getByRole('button', { name: 'Downloads', exact: true }).waitFor();
  }, { env: { FAKE_PACE: '150' } }));

appTest('a download can be stopped, tried again, shown and taken off the list', () =>
  watching('aqz-KE-bpKQ', async (it) => {
    await it.app.evaluate(({ shell }) => {
      Object.assign(globalThis, { shown: [] });
      shell.showItemInFolder = (path) => void (globalThis as unknown as { shown: string[] }).shown.push(path);
    });
    const panel = await it.panel('This video');
    await downloadButton(panel).click();
    await panel.getByRole('button', { name: /^Stop / }).click();
    await panel.getByText('Stopped').waitFor();
    assert.deepEqual(readdirSync(it.videos), []);
    await panel.getByRole('button', { name: /^Try again/ }).click();
    await finished(panel).waitFor();
    const [file] = readdirSync(it.videos);
    await panel.getByRole('button', { name: /^Show .* in its folder/ }).click();
    assert.deepEqual(await it.app.evaluate(() => (globalThis as unknown as { shown: string[] }).shown), [join(it.videos, file!)]);
    await panel.getByRole('button', { name: /^Take .* off the list/ }).click();
    await panel.getByText('No downloads yet').waitFor();
    assert.deepEqual(readdirSync(it.videos), [file], 'the video itself stays');
  }, { env: { FAKE_PACE: '120' } }));

appTest('never uses the account by itself; a private video asks first', () =>
  watching('privateVid1', async (it) => {
    await it.app.evaluate(({ session }) =>
      session.fromPartition('persist:youtube').cookies.set({ url: 'https://www.youtube.com', name: 'SID', value: 'my-sign-in', secure: true }),
    );
    const panel = await it.panel('This video');
    await panel.getByText('This video is private').waitFor();
    assert.ok(it.asked().every(({ account }) => account === null));
    await panel.getByRole('button', { name: 'Use my account for this download' }).click();
    await panel.getByRole('heading', { name: 'Only for friends' }).waitFor();
    await panel.getByText('This download uses your account').waitFor();
    await downloadButton(panel).click();
    await finished(panel).waitFor();
    assert.ok(it.asked().filter(({ account }) => account?.includes('my-sign-in')).length >= 2);

    await it.youtube.goto('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    const before = it.asked().length;
    await it.panel('This video');
    await panel.getByRole('heading', { name: /Big Buck Bunny/ }).waitFor();
    assert.ok(it.asked().slice(before).every(({ account }) => account === null), 'the next video is asked for without it again');
  }));

appTest('says why a video cannot be downloaded, and what to do on a page without one', async () => {
  for (const [id, said] of [['liveStream1', /live right now/], ['movieMovie1', /copy-protected/], ['', /Open a video/]] as const) {
    await watching(id, async (it) => {
      const panel = await it.panel('This video');
      await panel.getByText(said).waitFor();
      assert.equal(await downloadButton(panel).count(), 0);
    });
  }
});

appTest('one chosen folder is used for every download from then on', () =>
  watching('aqz-KE-bpKQ', async (it) => {
    const other = temporaryFolder('other');
    await it.app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as never;
    }, other);
    const panel = await it.panel('This video');
    await panel.getByRole('button', { name: 'Change folder' }).click();
    await panel.getByText(other).waitFor();
    await downloadButton(panel).click();
    await finished(panel).first().waitFor();
    await it.youtube.goto('https://www.youtube.com/watch?v=jNQXAC9IVRw');
    await it.panel('This video');
    await panel.getByRole('heading', { name: 'Me at the zoo' }).waitFor();
    await downloadButton(panel).click();
    await until(() => readdirSync(other).filter((name) => name.endsWith('.mkv')).length === 2, 'both to be saved there');
    assert.deepEqual(readdirSync(it.videos), []);
  }));

appTest('blocking can be switched off, given rules, and told which lists to use', () =>
  watching('', async (it) => {
    const panel = await it.panel('Blocking');
    const ad = () =>
      it.youtube.evaluate(() => fetch('https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/', { mode: 'no-cors' }).then(() => 'answered', () => 'failed'));
    const settings = () => JSON.parse(readFileSync(join(it.data, 'settings.json'), 'utf8')) as { blocking: { enabled: boolean; lists: Record<string, boolean>; ownRules: string } };

    await panel.getByRole('switch', { name: 'Block ads and trackers' }).click();
    await until(async () => (await ad()) === 'answered', 'blocking to stop');
    await panel.getByRole('switch', { name: 'Block ads and trackers' }).click();
    await until(async () => (await ad()) !== 'answered' || (await it.requests.filter(({ url }) => url.hostname.includes('doubleclick')).length) === 1, 'blocking to start again');

    await panel.getByRole('checkbox', { name: /^Cookie notices/ }).check();
    await until(() => settings().blocking.lists['cookie-notices'] === true, 'the list to be used');
    await panel.getByRole('textbox', { name: 'Your own rules' }).fill('||annoying.example^');
    await panel.getByRole('button', { name: 'Save rules' }).click();
    await until(
      () => it.youtube.evaluate(() => fetch('https://annoying.example/x', { mode: 'no-cors' }).then(() => false, () => true)),
      'the rule to work',
    );
    assert.equal(settings().blocking.ownRules, '||annoying.example^');
  }));

appTest('settings change what they say, and show where everything is kept', () =>
  watching('', async (it) => {
    await it.app.evaluate(({ shell }) => {
      Object.assign(globalThis, { shown: [] });
      shell.openPath = async (path) => ((globalThis as unknown as { shown: string[] }).shown.push(path), '');
    });
    const panel = await it.panel('Settings');
    await panel.getByRole('switch', { name: /Plain links/ }).click();
    await until(() => /"cleanLinks": false/.test(readFileSync(join(it.data, 'settings.json'), 'utf8')), 'the change to be saved');
    await panel.getByText(it.data).waitFor();
    await panel.getByText(/YouTube sign-in/).first().waitFor();
    await panel.getByRole('button', { name: 'Open data folder' }).click();
    assert.deepEqual(await it.app.evaluate(() => (globalThis as unknown as { shown: string[] }).shown), [it.data]);
    await panel.getByText('9999.1.1').waitFor();
  }));

appTest('a switch stays where it was put, whatever arrives from the app in the meantime', () =>
  watching('', async (it) => {
    const panel = await it.panel('Settings');
    // An app that is slow to hear about it, and full of news about other things.
    await it.app.evaluate(({ ipcMain, webContents }) => {
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...values: unknown[]) => Promise<unknown>> })._invokeHandlers;
      const [act, state] = [handlers.get('sway:do')!, handlers.get('sway:state')!];
      ipcMain.removeHandler('sway:do');
      ipcMain.handle('sway:do', async (event, ...values) => {
        for (let i = 0; i < 6; i += 1) {
          const old = await state(event);
          for (const contents of webContents.getAllWebContents()) if (contents.getURL().includes('panel.html')) contents.send('sway:state', old);
          await new Promise((done) => setTimeout(done, 40));
        }
        return act(event, ...values);
      });
    });
    const plain = panel.getByRole('switch', { name: /Plain links/ });
    const flicker = plain.evaluate(async (input: HTMLInputElement) => {
      const seen: boolean[] = [];
      input.click();
      for (let i = 0; i < 60; i += 1) {
        await new Promise(requestAnimationFrame);
        seen.push(input.checked);
      }
      return seen;
    });
    assert.deepEqual([...new Set(await flicker)], [false]);
  }));

appTest('works from the keyboard, and Escape puts it away', () =>
  watching('aqz-KE-bpKQ', async (it) => {
    const visible = () =>
      it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children[1]?.getVisible() ?? false);
    const panel = await it.panel('This video');
    await downloadButton(panel).waitFor();
    await panel.getByRole('radio', { name: /^1080p60/ }).focus();
    await panel.keyboard.press('ArrowDown');
    assert.deepEqual(await checked(panel, 'Picture'), ['720p60']);
    for (let i = 0; i < 40 && !(await downloadButton(panel).evaluate((button) => button === document.activeElement)); i += 1) await panel.keyboard.press('Tab');
    await panel.keyboard.press('Enter');
    await finished(panel).waitFor();
    assert.equal(await visible(), true);
    await panel.keyboard.press('Escape');
    await until(async () => !(await visible()), 'the panel to go');
  }));

appTest('a page from the internet cannot give SwayDown orders', () =>
  watching('', async (it) => {
    const answer = await it.app.evaluate(async ({ BrowserWindow }, preload) => {
      // Even one that somehow got hold of the panel's own way of talking to the app.
      const window = new BrowserWindow({ show: false, webPreferences: { preload, sandbox: true } });
      await window.loadURL('https://www.youtube.com/trick');
      const said = await window.webContents.executeJavaScript(`window.sway.do('openDataFolder').then(() => 'done', (error) => String(error))`);
      window.destroy();
      return said as string;
    }, join(root, 'dist/preload/ui.cjs'));
    assert.match(answer, /Not allowed/);
    assert.equal(existsSync(it.data), true);
  }));
