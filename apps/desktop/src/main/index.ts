// SwayDown for Windows, macOS and Linux.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { app, dialog, ipcMain, shell } from 'electron';
import type { AppActions, AppState } from '../shared/contract.ts';
import { findDataFolder, useDataFolder } from './data-folder.ts';
import { MainWindow } from './main-window.ts';
import { setApplicationMenu } from './menus.ts';
import { isSwayPage } from './navigation.ts';
import { SettingsStore } from './settings-store.ts';
import { registerUiScheme, serveUi } from './ui-server.ts';
import { openYouTubeSession } from './youtube-session.ts';

app.setName('SwayDown');
app.setAppUserModelId('io.github.gmwester.swaydown');
registerUiScheme();

const place = findDataFolder(app);
if (place.problem) {
  explainAndLeave(place.folder);
} else {
  useDataFolder(app, place.folder);
  // A second SwayDown hands over to the first and leaves.
  if (app.requestSingleInstanceLock()) void app.whenReady().then(() => start(place.folder));
  else app.quit();
}

function start(dataFolder: string): void {
  const settings = new SettingsStore(dataFolder);
  let main: MainWindow | null = null;
  const session = openYouTubeSession(() => main?.window ?? null);

  const actions: AppActions = {
    back: () => main?.youtube.webContents.navigationHistory.goBack(),
    forward: () => main?.youtube.webContents.navigationHistory.goForward(),
    reload: () => main?.youtube.webContents.reload(),
    tryAgain: () => main?.tryAgain(),
    closeNotice: () => main?.setNotice(null),
  };
  const state = (): AppState => ({ platform: process.platform, ...window.state() });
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
  void window.open();
}

function explainAndLeave(folder: string): void {
  // The engine insists on some folder; this one is thrown away by the system.
  useDataFolder(app, mkdtempSync(join(tmpdir(), 'swaydown-')));
  void app.whenReady().then(() => {
    dialog.showErrorBox(
      "SwayDown can't save to its folder",
      `This portable version keeps everything in its own folder, and that folder can't be written to:\n\n${folder}\n\nMove it somewhere you can save files, such as your Documents folder, and open it again.`,
    );
    app.quit();
  });
}
