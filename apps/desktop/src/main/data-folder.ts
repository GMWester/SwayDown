// The one place everything SwayDown saves goes.

import { randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix, win32 } from 'node:path';
import type { App } from 'electron';

/** A file with this name next to the app makes it a portable version. */
export const PORTABLE_MARKER = 'portable.txt';

export interface Whereabouts {
  platform: NodeJS.Platform;
  executable: string;
  /** Path of the AppImage file, which Linux tells the app when it runs from one. */
  appImage?: string | undefined;
  packaged: boolean;
  /** Whether this build was made to be portable, whatever is next to it. */
  portableBuild: boolean;
  projectFolder: string;
  /** Where the system wants this person's app data. */
  userFolder: string;
  override?: string | undefined;
  hasMarker(folder: string): boolean;
  canWrite(folder: string): boolean;
}

export type DataPlace =
  /** `downloads` is null when finished videos belong in the person's own Downloads folder. */
  | { kind: 'portable' | 'beside-app' | 'user-folder'; folder: string; downloads: string | null; problem?: never }
  | { kind?: never; problem: 'portable-not-writable' | 'mac-hidden-copy'; folder: string };

export function chooseDataFolder(where: Whereabouts): DataPlace {
  const { join, dirname, basename, resolve } = where.platform === 'win32' ? win32 : posix;
  if (where.override) return { kind: 'user-folder', folder: where.override, downloads: null };
  if (!where.packaged) {
    return { kind: 'user-folder', folder: join(where.projectFolder, '.swaydown-dev'), downloads: null };
  }

  const beside = (folder: string): DataPlace | null =>
    where.canWrite(folder) ? { kind: 'beside-app', folder, downloads: null } : null;
  const userFolder: DataPlace = { kind: 'user-folder', folder: where.userFolder, downloads: null };

  // From an AppImage the program runs in a temporary mount, so only the file's own place counts.
  if (where.appImage) return beside(join(dirname(where.appImage), 'SwayDown-data')) ?? userFolder;

  let appFolder = dirname(where.executable);
  // A Mac app is a folder itself: .../SwayDown.app/Contents/MacOS/SwayDown
  if (where.platform === 'darwin') appFolder = resolve(appFolder, '../../..');
  // The portable Linux version starts through a launcher: SwayDown/SwayDown runs SwayDown/app/swaydown
  if (where.platform === 'linux' && basename(appFolder) === 'app') appFolder = dirname(appFolder);

  // macOS runs a downloaded app from a read-only copy until it is told to trust it, and the
  // app then cannot see what is next to the real one.
  if (where.portableBuild && appFolder.includes('/AppTranslocation/')) {
    return { problem: 'mac-hidden-copy', folder: appFolder };
  }
  if (where.hasMarker(appFolder)) {
    const folder = join(appFolder, 'data');
    return where.canWrite(folder)
      ? { kind: 'portable', folder, downloads: join(appFolder, 'downloads') }
      : { problem: 'portable-not-writable', folder: appFolder };
  }
  if (where.platform === 'darwin') return userFolder;
  return beside(join(appFolder, 'data')) ?? userFolder;
}

/** Looks at the running app and decides. Creates the folder when it can be used. */
export function findDataFolder(app: App): DataPlace {
  return chooseDataFolder({
    platform: process.platform,
    executable: app.getPath('exe'),
    appImage: process.env['APPIMAGE'],
    packaged: app.isPackaged,
    portableBuild: app.isPackaged && existsSync(join(process.resourcesPath, PORTABLE_MARKER)),
    projectFolder: app.getAppPath(),
    userFolder: join(app.getPath('appData'), 'SwayDown'),
    override: process.env['SWAYDOWN_DATA'],
    hasMarker: (folder) => existsSync(join(folder, PORTABLE_MARKER)),
    canWrite,
  });
}

/** Points every file the engine writes into the folder. Has to run before the app is ready. */
export function useDataFolder(app: App, folder: string): void {
  const places = { userData: folder, sessionData: 'browser', crashDumps: 'crashes', temp: 'temp' };
  for (const [name, place] of Object.entries(places)) {
    const path = name === 'userData' ? place : join(folder, place);
    mkdirSync(path, { recursive: true });
    app.setPath(name, path);
  }
  app.setAppLogsPath(join(folder, 'logs'));
  // The engine and the programs SwayDown starts ask the system for a temporary folder.
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = join(folder, 'temp');
}

function canWrite(folder: string): boolean {
  const created = !existsSync(folder);
  const probe = join(folder, `.write-test-${randomBytes(4).toString('hex')}`);
  try {
    mkdirSync(folder, { recursive: true });
    accessSync(folder, constants.W_OK);
    // Windows can report a folder as writable and still refuse, so try for real.
    writeFileSync(probe, '');
    rmSync(probe);
    return true;
  } catch {
    if (created) rmSync(folder, { recursive: true, force: true });
    return false;
  }
}
