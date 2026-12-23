// Checks that this copy of SwayDown is complete and works on this computer, and writes what
// it found to a file. Every installer is run through this before anybody gets it:
//
//   SWAYDOWN_SELF_TEST=result.json SwayDown

import { writeFileSync } from 'node:fs';
import { app } from 'electron';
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
  app.quit();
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
