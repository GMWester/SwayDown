import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { appTest, html, launchApp, press, root, temporaryFolder, until, type Running } from './harness.ts';

const BAR = 44;

const page = html(`
  <a id="other" href="https://example.com/a">other site</a>
  <a id="other-tab" href="https://example.com/b" target="_blank">other site, new tab</a>
  <a id="counted" href="https://www.youtube.com/redirect?q=https%3A%2F%2Fexample.com%2Fc" target="_blank">counted link</a>
  <a id="video" href="/watch?v=aqz-KE-bpKQ">video</a>
  <button id="full" onclick="document.body.requestFullscreen()">full screen</button>
  <button id="mic" onclick="navigator.mediaDevices.getUserMedia({ audio: true }).then(() => (document.title = 'mic on'), (e) => (document.title = 'mic ' + e.name))">mic</button>
  <button id="where" onclick="navigator.geolocation.getCurrentPosition(() => (document.title = 'located'), (e) => (document.title = 'location refused ' + e.code))">where</button>
`);

async function running(run: (it: Running) => Promise<void>, options: Parameters<typeof launchApp>[0] = {}) {
  const it = await launchApp({ site: () => page, ...options });
  try {
    await run(it);
  } finally {
    await it.close();
  }
}

const viewBounds = (it: Running) =>
  it.app.evaluate(({ BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows();
    const [width, height] = window!.getContentSize();
    return { view: window!.contentView.children[0]!.getBounds(), width, height, full: window!.isFullScreen() };
  });

appTest('opens YouTube below the bar and calls itself what it is', () =>
  running(async (it) => {
    assert.equal(it.youtube.url(), 'https://www.youtube.com/');
    const sent = it.requests.find((request) => request.url.href === 'https://www.youtube.com/')!;
    assert.match(sent.headers['user-agent']!, /Chrome\/\d+\.0\.0\.0 Safari/);
    assert.doesNotMatch(sent.headers['user-agent']!, /Electron|SwayDown/i);
    assert.equal(await it.youtube.evaluate(() => navigator.userAgent), sent.headers['user-agent']);

    const { view, width, height } = await viewBounds(it);
    assert.deepEqual(view, { x: 0, y: BAR, width, height: height! - BAR });
  }));

appTest('pages from the internet get no access to the computer', () =>
  running(async (it) => {
    const reach = await it.youtube.evaluate(() => ({
      require: typeof (globalThis as Record<string, unknown>)['require'],
      process: typeof (globalThis as Record<string, unknown>)['process'],
      sway: typeof (globalThis as Record<string, unknown>)['sway'],
    }));
    assert.deepEqual(reach, { require: 'undefined', process: 'undefined', sway: 'undefined' });
  }));

appTest('links to other sites open in the person\'s browser and YouTube stays put', () =>
  running(async (it) => {
    await press(it.youtube, ['#other', '#other-tab', '#counted'], (index) =>
      until(async () => (await it.opened()).length === index + 1, `link ${index + 1} to open outside`),
    );
    assert.deepEqual(await it.opened(), ['https://example.com/a', 'https://example.com/b', 'https://example.com/c']);
    assert.equal(it.youtube.url(), 'https://www.youtube.com/');
  }));

appTest('back, forward and reload work from the bar', () =>
  running(async (it) => {
    await it.youtube.click('#video');
    await it.youtube.waitForURL('**/watch?v=aqz-KE-bpKQ');
    await it.bar.getByRole('button', { name: 'Back' }).click();
    await it.youtube.waitForURL('https://www.youtube.com/');
    await it.bar.getByRole('button', { name: 'Forward' }).click();
    await it.youtube.waitForURL('**/watch?v=aqz-KE-bpKQ');
    const before = it.requests.length;
    await it.bar.getByRole('button', { name: 'Reload' }).click();
    await until(() => it.requests.length > before, 'the page to load again');
  }));

appTest('full screen covers the bar and leaving it brings the bar back', () =>
  running(async (it) => {
    await it.youtube.click('#full');
    const full = await until(async () => {
      const now = await viewBounds(it);
      return now.view.y === 0 && now;
    }, 'the video to cover the window');
    assert.ok(full.view.x === 0 && full.view.width >= full.width! && full.view.height >= full.height!, JSON.stringify(full));
    // The window changes a moment before the page considers itself full screen.
    await it.youtube.waitForFunction(() => document.fullscreenElement);
    await it.youtube.evaluate(() => document.exitFullscreen());
    await until(async () => (await viewBounds(it)).view.y === BAR, 'the bar to come back');
  }));

appTest('F11 leaves nothing but the page: no bar, no scroll bar', () =>
  running(async (it) => {
    const layout = () =>
      it.app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]!;
        const [width, height] = window.getContentSize();
        const { x, y, width: w, height: h } = window.contentView.children[0]!.getBounds();
        return { full: window.isFullScreen(), covers: x === 0 && y === 0 && w >= width! && h >= height!, top: y };
      });
    const scrollBar = () => it.youtube.evaluate(() => {
      document.body.style.height = '5000px';
      return innerWidth - document.documentElement.clientWidth;
    });
    const f11 = () => it.app.evaluate(({ Menu, BrowserWindow }) => {
      const all = (menu: Electron.Menu | null): Electron.MenuItem[] => (menu?.items ?? []).flatMap((one) => [one, ...all(one.submenu ?? null)]);
      const item = all(Menu.getApplicationMenu()).find(({ role }) => role?.toLowerCase() === 'togglefullscreen')!;
      const window = BrowserWindow.getAllWindows()[0]!;
      item.click(undefined, window, window.webContents);
    });
    assert.ok((await scrollBar()) > 0, 'normally there is a scroll bar');
    await f11();
    await until(async () => (await layout()).covers, 'the page to cover everything');
    await until(async () => (await scrollBar()) === 0, 'the scroll bar to go');
    await until(async () => !(await it.bar.locator('header').isVisible()), 'the bar to go');

    await it.youtube.mouse.move(400, 300);
    await it.youtube.mouse.move(400, 0);
    await until(async () => (await layout()).top === 44, 'the bar to come when the mouse touches the top');
    await it.bar.getByRole('button', { name: 'Leave full screen' }).waitFor();
    await it.youtube.mouse.move(400, 200);
    await until(async () => (await layout()).covers, 'it to go again');

    await it.youtube.mouse.move(400, 0);
    await it.bar.getByRole('button', { name: 'Leave full screen' }).click();
    await until(async () => { const now = await layout(); return !now.full && now.top === 44; }, 'the window to be back');
    assert.ok((await scrollBar()) > 0);
    await until(async () => (await it.bar.getByRole('button', { name: 'Leave full screen' }).count()) === 0, 'the button to go');
  }));

appTest('F11 while a video fills the screen ends that too, not half of it', () =>
  running(async (it) => {
    await it.youtube.click('#full');
    await it.youtube.waitForFunction(() => document.fullscreenElement);
    await until(() => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isFullScreen()), 'the window to fill the screen');
    await it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setFullScreen(false));
    await until(() => it.youtube.evaluate(() => document.fullscreenElement === null), 'the video to be small again');
    await until(async () => (await viewBounds(it)).view.y === BAR, 'the bar to be back');
  }));

appTest('says when there is no connection, and gets going again', () =>
  running(async (it) => {
    await it.app.context().setOffline(true);
    await it.bar.getByRole('button', { name: 'Reload' }).click();
    await it.bar.getByText("You're offline").waitFor();
    const shown = () => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children[0]!.getVisible());
    assert.equal(await shown(), false, 'the empty YouTube page is out of the way');
    await it.app.context().setOffline(false);
    await it.bar.getByRole('button', { name: 'Go to YouTube' }).click();
    await until(shown, 'YouTube to be back');
    await until(() => it.youtube.url() === 'https://www.youtube.com/', 'its page');
  }));

appTest('asks before the microphone is used, and never gives the location away', () =>
  running(
    async (it) => {
      const answer = (button: number) =>
        it.app.evaluate(({ dialog }, response) => {
          dialog.showMessageBox = (async () => ({ response, checkboxChecked: false })) as never;
        }, button);
      await answer(1);
      await it.youtube.click('#mic');
      await until(async () => (await it.youtube.title()) === 'mic NotAllowedError', 'the refusal to reach the page');
      await answer(0);
      await it.youtube.click('#mic');
      await until(async () => (await it.youtube.title()) === 'mic on', 'the microphone to start');
      await it.youtube.click('#where');
      await until(async () => (await it.youtube.title()) === 'location refused 1', 'the location to be refused');
    },
    { flags: ['--use-fake-device-for-media-stream'] },
  ));

appTest('opening SwayDown twice brings the first window forward', () =>
  running(async (it) => {
    await it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide());
    const electron: string = createRequire(import.meta.url)('electron');
    const flags = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
    const second = spawnSync(electron, [...flags, root], {
      env: { ...process.env, HOME: it.home, SWAYDOWN_DATA: it.data },
      timeout: 15000,
    });
    assert.equal(second.status, 0, 'the second one leaves by itself');
    await until(
      () => it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isVisible()),
      'the first window to show',
    );
  }));

appTest('remembers the size of the window', async () => {
  const data = temporaryFolder('data');
  await running(async (it) => {
    await it.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(900, 640));
    await until(async () => (await viewBounds(it)).width === 900, 'the new size');
  }, { data });
  await running(async (it) => {
    const { width, height } = await viewBounds(it);
    assert.deepEqual({ width, height }, { width: 900, height: 640 });
  }, { data });
});

appTest('everything it saves is in its one folder', async () => {
  const temp = temporaryFolder('system-temp');
  let home = '';
  let data = '';
  await running(async (it) => {
    home = it.home;
    data = it.data;
    await it.youtube.evaluate(() => localStorage.setItem('kept', 'yes'));
    await it.app.evaluate(({ session }) => session.fromPartition('persist:youtube').flushStorageData());
  }, { env: { TMPDIR: temp } });

  const files = (folder: string): string[] =>
    readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => {
      try {
        return statSync(join(folder, name)).isFile();
      } catch {
        return false;
      }
    });
  // Linux keeps these for all programs together, and they are made before any code of ours runs.
  // The portable version redirects the graphics cache; see tests/packaging.
  const shared = /pki\/nssdb|fontconfig|mesa_shader_cache/;
  assert.deepEqual(files(home).filter((name) => !shared.test(name)), [], 'nothing in the home folder');
  assert.deepEqual(files(temp).filter((name) => !name.startsWith('playwright')), [], 'nothing in the system\'s temporary folder');
  assert.ok(files(data).length > 0);
}, { skip: process.platform === 'win32' });
