// Checks that this copy of SwayDown is complete and works on this computer, and writes what
// it found to a file. Every installer is run through this before anybody gets it:
//
//   SWAYDOWN_SELF_TEST=result.json SwayDown

import { writeFileSync } from 'node:fs';
import { app } from 'electron';
import { runTool, type ToolPaths } from './downloads/processes.ts';
import type { MainWindow } from './main-window.ts';

export interface SelfTestResult {
  version: string;
  system: string;
  /** Where data is kept. */
  data: string;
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
}

export async function selfTest(file: string, window: MainWindow, tools: ToolPaths, data: string): Promise<void> {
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
    window: await bar.executeJavaScript('Boolean(document.querySelector("header button"))').catch(() => false),
    youtube: window.state().trouble ?? window.youtube.webContents.getURL(),
    media: /ffmpeg version (\S+)/.exec(media.out)?.[1] ?? media.err,
    downloader: downloader.code === 0 ? downloader.out.trim() : downloader.err,
    engine: /JS runtimes: .*?node-([\d.]+)/.exec(engine.err)?.[1] ?? engine.err.slice(-2000),
  };
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  app.quit();
}
