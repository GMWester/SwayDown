// SwayDown for Windows, macOS and Linux.

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, dialog, ipcMain, net, shell } from 'electron';
import type { AppActions, AppState } from '../shared/contract.ts';
import { attachBlocker, buildOnThread } from './blocking/attach.ts';
import { Blocker } from './blocking/blocker.ts';
import { ListStore } from './blocking/lists.ts';
import { findDataFolder, useDataFolder } from './data-folder.ts';
import { toolPaths } from './downloads/processes.ts';
import { MainWindow } from './main-window.ts';
import { setApplicationMenu } from './menus.ts';
import { isSwayPage } from './navigation.ts';
import { servePageScripts } from './page-scripts.ts';
import { selfTest } from './self-test.ts';
import { SettingsStore } from './settings-store.ts';
import { registerUiScheme, serveUi } from './ui-server.ts';
import { openYouTubeSession } from './youtube-session.ts';

app.setName('SwayDown');
app.setAppUserModelId('io.github.gmwester.swaydown');
registerUiScheme();

const place = findDataFolder(app);
if (place.problem) {
  explainAndLeave(place.problem, place.folder);
} else {
  useDataFolder(app, place.folder);
  // A second SwayDown hands over to the first and leaves.
  if (app.requestSingleInstanceLock()) void app.whenReady().then(() => start(place.folder));
  else app.quit();
}

function start(dataFolder: string): void {
  const settings = new SettingsStore(dataFolder);
  const tools = toolPaths({
    platform: process.platform,
    arch: process.arch,
    resources: process.resourcesPath,
    project: app.isPackaged ? null : app.getAppPath(),
    engine: process.execPath,
  });
  let main: MainWindow | null = null;
  const session = openYouTubeSession(() => main?.window ?? null);

  const bundledLists = app.isPackaged
    ? join(process.resourcesPath, 'lists')
    : join(app.getAppPath(), 'build', 'lists');
  const listFolder = join(dataFolder, 'lists');
  const build = buildOnThread(__dirname);
  const blocker = new Blocker({
    lists: new ListStore({ folder: listFolder, bundled: bundledLists, fetch: (url, init) => net.fetch(url, init) }),
    folder: listFolder,
    prebuilt: bundledLists,
    fixes: readFileSync(join(__dirname, 'page-fixes.json'), 'utf8'),
    build,
  });
  attachBlocker(blocker, session);
  servePageScripts(join(__dirname, 'page'), session, blocker, settings);

  const actions: AppActions = {
    back: () => main?.youtube.webContents.navigationHistory.goBack(),
    forward: () => main?.youtube.webContents.navigationHistory.goForward(),
    reload: () => main?.youtube.webContents.reload(),
    tryAgain: () => main?.tryAgain(),
    closeNotice: () => main?.setNotice(null),
  };
  const state = (): AppState => ({
    platform: process.platform,
    ...window.state(),
    blocking: { enabled: settings.get().blocking.enabled, blocked: blocker.blocked },
  });
  const ui = serveUi(join(__dirname, 'ui'), state, actions);

  const window = new MainWindow({
    session,
    settings,
    preloads: join(__dirname, 'preload'),
    openOutside: (url) => void shell.openExternal(url),
    onChange: () => main && ui.push(),
  });
  main = window;
  setApplicationMenu(actions);

  ipcMain.on('youtube:dark', (event, dark: unknown) => {
    if (event.sender === window.youtube.webContents && isSwayPage(event.senderFrame?.url ?? '')) {
      window.setDark(dark === true);
    }
  });
  app.on('second-instance', () => window.show());
  app.on('activate', () => window.show());
  app.on('window-all-closed', () => app.quit());
  let counted: NodeJS.Timeout | null = null;
  blocker.onCount(() => {
    // A page can have hundreds of requests stopped in a moment. The bar needs to hear of it once.
    counted ??= setTimeout(() => {
      counted = null;
      ui.push();
    }, 250);
  });

  // YouTube opens only when the blocker is ready, so that the first video has no ads either.
  void blocker.start(settings.get().blocking).catch(console.error).then(async () => {
    await window.open();
    void blocker.refresh();
    setInterval(() => void blocker.refresh(), 3600_000).unref();
    const report = process.env['SWAYDOWN_SELF_TEST'];
    if (report) void selfTest(report, { window, tools, data: dataFolder, blocker, build });
  });
}

function explainAndLeave(problem: 'portable-not-writable' | 'mac-hidden-copy', folder: string): void {
  // The engine insists on some folder; this one is thrown away by the system.
  useDataFolder(app, mkdtempSync(join(tmpdir(), 'swaydown-')));
  const [title, text] =
    problem === 'mac-hidden-copy'
      ? [
          'One more step before the first start',
          'macOS is running this portable version from a hidden copy, so it can\'t reach its own folder.\n\nOpen Terminal, type the line below with a space at the end, drag the SwayDown folder into the window, and press Return. Then open SwayDown again.\n\nxattr -cr',
        ]
      : [
          "SwayDown can't save to its folder",
          `This portable version keeps everything in its own folder, and that folder can't be written to:\n\n${folder}\n\nMove it somewhere you can save files, such as your Documents folder, and open it again.`,
        ];
  void app.whenReady().then(() => {
    dialog.showErrorBox(title, text);
    app.quit();
  });
}
