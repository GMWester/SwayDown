// Checks that this copy of SwayDown is complete and works on this computer, and writes what
// it found to a file. Every installer is run through this before anybody gets it:
//
//   SWAYDOWN_SELF_TEST=result.json SwayDown

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, screen } from 'electron';
import type { Blocker } from './blocking/blocker.ts';
import type { BuildEngine } from './blocking/build-engine.ts';
import { runTool, type ToolPaths } from './downloads/processes.ts';
import type { MainWindow } from './main-window.ts';

export interface SelfTestResult {
  version: string;
  system: string;
  /** Where data is kept. */
  data: string;
  /** Web pages are locked into boxes of their own. */
  protected: boolean;
  /** SwayDown's own interface came up. */
  window: boolean;
  /** What the YouTube view shows. */
  youtube: string;
  /** Version of the tool that writes .mkv files, or what went wrong. */
  media: string;
  /** Version of the downloader, or what went wrong. */
  downloader: string;
  /** Version of the JavaScript engine the downloader found in SwayDown, or what it said instead. */
  engine: string;
  /** "ready" when ads would be blocked and lists can be updated, or what is missing. */
  blocking: string;
}

export async function selfTest(
  file: string,
  { window, tools, data, blocker, build }: { window: MainWindow; tools: ToolPaths; data: string; blocker: Blocker; build: BuildEngine },
): Promise<void> {
  const bar = window.window.webContents;
  const [media, downloader, engine] = await Promise.all([
    runTool(tools.media, ['-hide_banner', '-version']),
    runTool(tools.downloader, ['--ignore-config', '--version']),
    // Without an address it lists what it can use, then stops with a complaint about the address.
    runTool(tools.downloader, ['--ignore-config', '--verbose', '--js-runtimes', `node:${tools.engine}`], {
      env: { ELECTRON_RUN_AS_NODE: '1' },
    }),
  ]);
  const result: SelfTestResult = {
    version: app.getVersion(),
    system: `${process.platform}-${process.arch}`,
    data,
    protected: !app.commandLine.hasSwitch('no-sandbox'),
    window: await bar.executeJavaScript('Boolean(document.querySelector("header button"))').catch(() => false),
    youtube: window.state().trouble ?? window.youtube.webContents.getURL(),
    media: /ffmpeg version (\S+)/.exec(media.out)?.[1] ?? media.err,
    downloader: downloader.code === 0 ? downloader.out.trim() : downloader.err,
    engine: /JS runtimes: .*?node-([\d.]+)/.exec(engine.err)?.[1] ?? engine.err.slice(-2000),
    blocking: await checkBlocking(blocker, build).catch(String),
  };
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  const folder = process.env['SWAYDOWN_FULL_SCREEN_TEST'];
  if (folder) await fillScreen(folder, window);
  app.quit();
}

/** Fills the screen with one colour, by a video's own full screen and by the window's, and waits each time until it was photographed. */
async function fillScreen(folder: string, { window, youtube }: MainWindow): Promise<void> {
  const page = youtube.webContents;
  const wait = (time: number) => new Promise((done) => setTimeout(done, time));
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 900 && !check(); i += 1) await wait(100);
  };
  const html = '<body style="margin: 0; background: #2a9d4f"><div style="width: 300px; height: 200px; background: #2a9d4f"></div>';
  const address = `data:text/html,${encodeURIComponent(html)}`;
  // YouTube may still be on its way, and leaving it halfway counts as a failure.
  await page.loadURL(address).catch(() => page.loadURL(address));
  window.maximize();
  window.focus();
  await wait(1000);
  /** Until the test has done its part. */
  const pause = async (what: string) => {
    const { bounds, scaleFactor } = screen.getPrimaryDisplay();
    writeFileSync(join(folder, `${what}.ready`), JSON.stringify({ screen: bounds, scaleFactor, window: window.getBounds(), page: youtube.getBounds(), used: window.isFocused() }));
    await until(() => existsSync(join(folder, `${what}.done`)));
  };
  // Windows keeps its taskbar above a window nobody uses, so the test clicks on this one.
  await pause('window');
  for (const [what, fill] of [
    ['video', () => page.executeJavaScript('document.querySelector("div").requestFullscreen()', true)],
    ['page', () => window.setFullScreen(true)],
  ] as const) {
    await fill();
    await until(() => window.isFullScreen());
    // A Mac takes its time to slide into full screen.
    await wait(3000);
    await pause(what);
    window.setFullScreen(false);
    await until(() => !window.isFullScreen());
    await wait(1500);
  }
}

async function checkBlocking(blocker: Blocker, build: BuildEngine): Promise<string> {
  const page = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
  if (blocker.decide({ url: 'https://googleads.g.doubleclick.net/pagead/id', type: 'xhr', page }).action === 'allow') {
    return 'lets ads through';
  }
  if (!blocker.forPage(page).scripts) return 'has no fixes for YouTube';
  const built = await build({ lists: ['||ads.example^'], ownRules: '', fixes: '{"redirects":[],"scriptlets":[]}' });
  return built.length ? 'ready' : 'cannot build an engine';
}
