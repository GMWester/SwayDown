// SwayDown for Windows, macOS and Linux.

import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { app, dialog, ipcMain, net, shell, webContents, type IpcMainEvent } from 'electron';
import { Appearance } from '../../../../packages/core/src/appearance.ts';
import { parseYouTubeUrl } from '../../../../packages/core/src/youtube-url.ts';
import { Downloads } from '../../../../packages/downloads/src/service.ts';
import { neighbours } from '../../../../packages/downloads/src/shelves.ts';
import type { AppActions, AppState } from '../shared/contract.ts';
import { Background, type Order } from './background.ts';
import { attachBlocker, buildOnThread } from './blocking/attach.ts';
import { Blocker, listsInUse } from './blocking/blocker.ts';
import { FILTER_LISTS, ListStore } from './blocking/lists.ts';
import { findDataFolder, useDataFolder, type DataPlace } from './data-folder.ts';
import { serveDownload } from './downloads/media-files.ts';
import { nodeHost } from './downloads/node-host.ts';
import { downloaderArchive, downloaderName, toolPaths } from './downloads/processes.ts';
import { unzip } from './downloads/unzip.ts';
import { noteErrors } from './errors.ts';
import { readJson, saveJson } from './files.ts';
import { MainWindow } from './main-window.ts';
import { followRightClicks, setApplicationMenu } from './menus.ts';
import { isSwayPage } from './navigation.ts';
import { servePageScripts } from './page-scripts.ts';
import { isUnprotected, unprotectedText } from './protection.ts';
import { selfTest } from './self-test.ts';
import { SettingsStore } from './settings-store.ts';
import { registerSchemes, serveUi } from './ui-server.ts';
import { openYouTubeSession } from './youtube-session.ts';

app.setName('SwayDown');
app.setAppUserModelId('io.github.gmwester.swaydown');
registerSchemes();

const place = findDataFolder(app);
if (place.problem) {
  explainAndLeave(place.problem, place.folder);
} else {
  useDataFolder(app, place.folder);
  noteErrors(place.folder);
  // A second SwayDown hands over to the first and leaves.
  if (app.requestSingleInstanceLock()) void app.whenReady().then(async () => ((await isFineWithoutProtection(place.folder)) ? start(place) : app.quit()));
  else app.quit();
}

/** Asks once whether to go on where the engine's protection is not available. */
async function isFineWithoutProtection(dataFolder: string): Promise<boolean> {
  const withoutSandbox = app.commandLine.hasSwitch('no-sandbox');
  if (!isUnprotected({ platform: process.platform, packaged: app.isPackaged, user: process.getuid?.(), withoutSandbox })) return true;
  const settings = new SettingsStore(dataFolder);
  if (settings.get().safety.unprotectedIsFine || process.env['SWAYDOWN_SELF_TEST']) return true;
  const script = join(dirname(dirname(app.getPath('exe'))), 'allow-protection.sh');
  const { response, checkboxChecked } = await dialog.showMessageBox({
    type: 'warning',
    message: 'Your Linux keeps SwayDown from protecting you fully',
    detail: unprotectedText(existsSync(script) ? script : null),
    buttons: ['Quit', 'Open anyway'],
    defaultId: 0,
    cancelId: 0,
    checkboxLabel: "Don't tell me again",
  });
  if (response === 1 && checkboxChecked) settings.update({ safety: { unprotectedIsFine: true } });
  return response === 1;
}

async function start(place: Extract<DataPlace, { problem?: never }>): Promise<void> {
  const dataFolder = place.folder;
  const settings = new SettingsStore(dataFolder);
  const fetch = (url: string, init?: { signal: AbortSignal }) => net.fetch(url, init);
  let main: MainWindow | null = null;
  const session = openYouTubeSession(() => main?.window ?? null);

  const colorNames = join(dataFolder, 'youtube-colors.json');
  const appearance = new Appearance({
    known: readJson(colorNames, {}),
    save: (sites) => saveJson(colorNames, sites),
    look: () => settings.get().look,
    fetch: async (url) => {
      const answer = await session.fetch(url);
      return answer.ok ? answer.text() : '';
    },
  });

  // ---- blocking

  const resources = (name: string) => (app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'build', name));
  const build = buildOnThread(__dirname);
  const lists = new ListStore({ folder: join(dataFolder, 'lists'), bundled: resources('lists'), fetch });
  const blocker = new Blocker({
    lists,
    folder: join(dataFolder, 'lists'),
    prebuilt: resources('lists'),
    fixes: readFileSync(join(__dirname, 'page-fixes.json'), 'utf8'),
    build,
  });
  attachBlocker(blocker, session);
  servePageScripts(join(__dirname, 'page'), session, blocker, settings, appearance);
  let blocking = settings.get().blocking;
  settings.onChange((now) => {
    if (JSON.stringify(now.blocking) === JSON.stringify(blocking)) return;
    blocking = now.blocking;
    void blocker.apply(blocking).then(() => blocker.refresh(), console.error).then(tell);
  });

  // ---- downloads

  const tools = toolPaths({
    platform: process.platform,
    arch: process.arch,
    resources: process.resourcesPath,
    project: app.isPackaged ? null : app.getAppPath(),
    engine: process.execPath,
  });
  const downloads = await Downloads.open({
    host: nodeHost({
      // It holds the data folder and, for a portable version, the videos.
      root: dirname(dataFolder),
      tools,
      fetch,
      // Everything YouTube itself would be sent. Asking by domain leaves out some of its cookies.
      cookies: () => session.cookies.get({ url: 'https://www.youtube.com/' }),
    }),
    dataFolder,
    bundled: { path: tools.downloader, version: readVersion(join(dirname(tools.downloader), 'version.txt')) },
    packing: { archive: downloaderArchive(process.platform, process.arch), program: downloaderName(process.platform, process.arch), unpack: unzip },
    settings,
    usualFolder: place.downloads ?? app.getPath('downloads'),
    onChange: tell,
  });
  settings.onChange(() => downloads.queue.settingsChanged());

  // ---- the window

  const window = new MainWindow({
    session,
    settings,
    preloads: join(__dirname, 'preload'),
    colors() {
      const { palette, own } = appearance;
      return palette && own && { dark: palette.dark, background: palette.background, symbols: own['--ink']! };
    },
    openOutside: (url) => void shell.openExternal(url),
    onChange: tell,
    onPage: (address) => {
      if (main?.state().panel !== 'download') return;
      // What somebody picked from a thumbnail stays until another video is opened.
      if (!aboutPage && !downloadable(address)) return;
      aboutPage = true;
      void downloads.look(address);
    },
  });
  main = window;
  const { youtube } = window;
  const onScreen = () => (window.playing || window.state().trouble ? '' : youtube.webContents.getURL());
  /** What can be heard: YouTube, or a saved video. */
  const heard = { youtube: false, saved: false };
  /** Whether the panel is about the page on screen, or about something picked by itself. */
  let aboutPage = true;

  const actions: AppActions = {
    back: () => (window.playing ? window.stopPlaying() : youtube.webContents.navigationHistory.goBack()),
    forward: () => youtube.webContents.navigationHistory.goForward(),
    reload: () => youtube.webContents.reload(),
    leaveFullScreen: () => window.leaveFullScreen(),
    setAtTop: (atTop) => window.setAtTop(atTop),
    zoom(step) {
      const { webContents } = youtube;
      webContents.setZoomLevel(step ? webContents.getZoomLevel() + step / 2 : 0);
    },
    popOut() {
      const page = window.playing ? window.window.webContents : downloadable(onScreen()) === 'video' ? youtube.webContents : null;
      // The page may only do this for somebody who asked, and pressing SwayDown's own button is asking.
      void page?.executeJavaScript(POP_OUT, true).catch(() => {});
    },
    tryAgain: () => window.tryAgain(),
    closeNotice: () => window.setNotice(null),

    openPanel(section) {
      if (section === 'download' && aboutPage) void downloads.look(onScreen());
      if (section === 'downloads') void downloads.queue.checkFiles();
      window.openPanel(section);
    },
    closePanel: () => window.closePanel(),

    look(address = onScreen()) {
      aboutPage = address === onScreen();
      void downloads.look(address);
      window.openPanel('download');
    },
    lookAgain: () => void downloads.lookAgain(),
    lookWithAccount: () => void downloads.lookWithAccount(),
    download(choice) {
      downloads.download(choice);
      window.openPanel('downloads');
    },
    downloadPlaylist(places, wishes) {
      downloads.downloadPlaylist(places, wishes);
      window.openPanel('downloads');
    },
    stopDownload: (id) => downloads.queue.cancel(id),
    stopAllDownloads: () => downloads.queue.cancelAll(),
    goOnDownloading: () => downloads.queue.goOn(),
    retryDownload: (id, useAccount) => downloads.queue.retry(id, useAccount ? { useAccount } : {}),
    forgetDownload: (id) => downloads.queue.remove(id),
    async watchDownload(id) {
      await downloads.queue.checkFiles();
      const item = downloads.find(id);
      if (item?.file && !item.missing) window.play(id, item.title);
    },
    closePlayer: () => window.stopPlaying(),
    tellPlaying(playing) {
      heard.saved = playing;
      tell();
    },
    rememberPosition: (id, seconds) => downloads.queue.setPosition(id, seconds),
    openDownload(id) {
      const file = downloads.find(id)?.file;
      if (file) void shell.openPath(file);
    },
    showDownload(id) {
      const file = downloads.find(id)?.file;
      if (file) shell.showItemInFolder(file);
    },

    pickToHide(at) {
      window.closePanel();
      youtube.webContents.focus();
      youtube.webContents.send('youtube:pick', at ?? null);
    },

    changeSettings: (change) => void settings.update(change),
    async chooseDownloadFolder() {
      const { canceled, filePaths } = await dialog.showOpenDialog(window.window, {
        title: 'Save downloads to',
        defaultPath: downloads.folder,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (!canceled && filePaths[0]) downloads.chooseFolder(filePaths[0]);
    },
    openDataFolder: () => void shell.openPath(dataFolder),
    openNotice: () => void shell.openPath(app.isPackaged ? join(process.resourcesPath, 'NOTICE.txt') : join(app.getAppPath(), 'NOTICE.md')),
    async updateLists() {
      const { updated, failed } = await blocker.refresh(true);
      tell();
      return updated.length > 0 || failed.length === 0;
    },
    async updateDownloader() {
      const result = await downloads.updates.check(true);
      tell();
      return result;
    },
  };

  const state = (): AppState => {
    const now = settings.get();
    const inUse = listsInUse(now.blocking);
    return {
      platform: process.platform,
      ...window.state(),
      colors: appearance.own,
      onScreen: downloadable(onScreen()),
      subject: downloads.subject,
      downloads: downloads.queue.list(),
      paused: downloads.queue.paused,
      heldUp: downloads.queue.heldUp,
      blocking: {
        enabled: now.blocking.enabled,
        blocked: blocker.blocked,
        lists: FILTER_LISTS.map(({ id, title, about }) => ({ id, title, about, on: inUse.includes(id) })),
        ownRules: now.blocking.ownRules,
        updatedAt: lists.updatedAt(inUse),
      },
      settings: now,
      places: { downloads: downloads.folder, data: dataFolder, portable: place.kind === 'portable' },
      versions: { app: app.getVersion(), engine: process.versions.chrome ?? '', downloader: downloads.updates.version },
    };
  };
  const ui = serveUi({
    folder: join(__dirname, 'ui'),
    state,
    actions,
    media(what, request) {
      const [id = '', ...part] = what.split('/');
      return serveDownload(downloads.find(id), part.join('/'), request);
    },
  });
  const push = atMostEvery(100, () => {
    // News still arrives while SwayDown is closing, and a window that is gone cannot be asked anything.
    if (window.window.isDestroyed()) return;
    ui.push();
    background.update();
  });
  function tell(): void {
    if (main) push();
  }

  const order = (what: Order) => {
    const item = window.playing && downloads.find(window.playing);
    if (!item) return youtube.webContents.send('youtube:order', what);
    if (what !== 'next') return window.window.webContents.send('sway:order', what);
    const { after } = neighbours(item, downloads.queue.list());
    if (after) window.play(after.id, after.title);
  };
  const background = new Background({
    window: window.window,
    pictures: join(app.getAppPath(), 'apps/desktop/assets'),
    state: () => ({
      playing: heard.youtube || heard.saved,
      downloading: downloads.queue.active > 0,
      keepPlayingWhenClosed: settings.get().background.keepPlayingWhenClosed,
      // YouTube puts the number of new notifications in front, and its own name behind.
      title: window.window.getTitle().replace(/^\(\d+\) /, '').replace(/ - YouTube$/, ''),
    }),
    order,
    show: () => window.show(),
    explain() {
      if (settings.get().background.explained) return false;
      settings.update({ background: { explained: true } });
      return true;
    },
  });

  settings.onChange(tell);
  blocker.onCount(tell);
  const menuActions = { ...actions, openOutside: (url: string) => void shell.openExternal(url) };
  setApplicationMenu(menuActions);
  for (const view of [youtube, window.panel]) followRightClicks(view.webContents, window.window, menuActions);

  // What the code beside YouTube's page has to say. Nothing else is listened to.
  const fromYouTube = (event: IpcMainEvent) =>
    !window.window.isDestroyed() && event.sender === youtube.webContents && isSwayPage(event.senderFrame?.url ?? '');

  // Every page of YouTube's wears the theme: the one in the window, pop-ups, and the live chat inside them.
  const paint = () => {
    for (const contents of webContents.getAllWebContents().filter((one) => one.session === session)) {
      for (const frame of contents.mainFrame.framesInSubtree) {
        if (isSwayPage(frame.url)) frame.send('youtube:colors', appearance.forPage(frame.url));
      }
    }
  };
  let look = settings.get().look;
  settings.onChange((now) => {
    if (JSON.stringify(now.look) === JSON.stringify(look)) return;
    look = now.look;
    window.paint();
    paint();
  });
  ipcMain.on('youtube:sheets', (event, sheets: unknown) => {
    const page = event.senderFrame?.url ?? '';
    if (event.sender.session !== session || !isSwayPage(page) || !Array.isArray(sheets)) return;
    void appearance.learn(page, sheets.filter((sheet) => typeof sheet === 'string')).then((news) => {
      if (news && appearance.palette) paint();
    }, console.error);
  });
  ipcMain.on('youtube:dark', (event, dark: unknown) => {
    if (fromYouTube(event)) window.setDark(dark === true);
  });
  // A page that is left does not say that its video stopped.
  youtube.webContents.on('did-navigate', () => (heard.youtube = false));
  ipcMain.on('youtube:playing', (event, playing: unknown) => {
    if (!fromYouTube(event)) return;
    heard.youtube = playing === true;
    tell();
  });
  ipcMain.on('youtube:top', (event, atTop: unknown) => {
    if (fromYouTube(event)) window.setAtTop(atTop === true);
  });
  ipcMain.on('youtube:download', (event, address: unknown) => {
    if (fromYouTube(event) && typeof address === 'string') actions.look(address);
  });
  settings.onChange(({ page }) => youtube.webContents.send('youtube:wanted', page));

  // Things somebody hid by pointing at them end up among their own rules, where they can be read and changed.
  const changeRules = (event: IpcMainEvent, rule: unknown, change: (rules: string[], rule: string) => string[]) => {
    const host = URL.parse(event.senderFrame?.url ?? '')?.hostname;
    if (!fromYouTube(event) || typeof rule !== 'string' || !rule.startsWith(`${host}##`) || /[\r\n]/.test(rule) || rule.length > 500) return;
    const rules = settings.get().blocking.ownRules.split('\n').filter((line) => line.trim());
    settings.update({ blocking: { ownRules: change(rules, rule).join('\n') } });
  };
  ipcMain.on('youtube:hide', (event, rule: unknown) => changeRules(event, rule, (rules, one) => [...rules.filter((line) => line !== one), one]));
  ipcMain.on('youtube:unhide', (event, rule: unknown) => changeRules(event, rule, (rules, one) => rules.filter((line) => line !== one)));

  // ---- coming and going

  app.on('second-instance', () => window.show());
  app.on('activate', () => window.show());
  app.on('window-all-closed', () => app.quit());
  let ready = false;
  app.on('will-quit', (event) => {
    if (ready) return;
    // Downloads get a moment to put what they have on the disk, but not forever.
    event.preventDefault();
    const moment = new Promise((done) => setTimeout(done, 5000));
    void Promise.race([downloads.queue.stopAll(), moment]).finally(() => {
      ready = true;
      // Not at once: the engine ignores being told to quit until it is done hearing "not yet".
      setImmediate(() => app.quit());
    });
  });

  // YouTube opens only when the blocker is ready, so that the first video has no ads either.
  void blocker.start(blocking).catch(console.error).then(async () => {
    await Promise.all([window.open(), downloads.queue.checkFiles()]);
    const keepFresh = () => {
      void blocker.refresh().then(tell);
      void downloads.updates.check().then(tell);
    };
    const report = process.env['SWAYDOWN_SELF_TEST'];
    if (report) return selfTest(report, { window, tools, data: dataFolder, blocker, build });
    keepFresh();
    setInterval(keepFresh, 3600_000).unref();
  });
}

const POP_OUT = `(() => {
  if (document.pictureInPictureElement) return document.exitPictureInPicture();
  const videos = [...document.querySelectorAll('video')];
  return (videos.find((video) => !video.paused) ?? videos[0])?.requestPictureInPicture();
})()`;

/** What an address can be downloaded as. */
function downloadable(address: string): AppState['onScreen'] {
  const kind = parseYouTubeUrl(address)?.kind;
  return kind === 'video' || kind === 'playlist' ? kind : null;
}

function readVersion(file: string): string {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

/** Runs something at once, and again later if it was asked for in the meantime. */
function atMostEvery(pause: number, run: () => void): () => void {
  let resting = false;
  let wanted = false;
  return function again() {
    if (resting) return void (wanted = true);
    resting = true;
    run();
    setTimeout(() => {
      resting = false;
      if (!wanted) return;
      wanted = false;
      again();
    }, pause);
  };
}

function explainAndLeave(problem: 'portable-not-writable' | 'mac-hidden-copy', folder: string): void {
  // The engine insists on some folder; this one is thrown away by the system.
  useDataFolder(app, mkdtempSync(join(tmpdir(), 'swaydown-')));
  const [title, text] =
    problem === 'mac-hidden-copy'
      ? [
          'One more step before the first start',
          "macOS is running this portable version from a hidden copy, so it can't reach its own folder.\n\nOpen Terminal, type the line below with a space at the end, drag the SwayDown folder into the window, and press Return. Then open SwayDown again.\n\nxattr -cr",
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
