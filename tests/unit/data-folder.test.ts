import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseDataFolder, type Whereabouts } from '../../apps/desktop/src/main/data-folder.ts';

const base: Whereabouts = {
  platform: 'linux',
  executable: '/opt/SwayDown/swaydown',
  packaged: true,
  portableBuild: false,
  projectFolder: '/work/swaydown',
  userFolder: '/home/ana/.config/SwayDown',
  hasMarker: () => false,
  canWrite: () => true,
};

const windows = { platform: 'win32', userFolder: 'C:\\Users\\Ana\\AppData\\Roaming\\SwayDown' } as const;
const mac = { platform: 'darwin', userFolder: '/Users/ana/Library/Application Support/SwayDown' } as const;

test('a portable version keeps data and finished videos beside the app', () => {
  assert.deepEqual(
    chooseDataFolder({
      ...base, ...windows,
      executable: 'E:\\Tools\\SwayDown\\SwayDown.exe',
      hasMarker: (folder) => folder === 'E:\\Tools\\SwayDown',
    }),
    { kind: 'portable', folder: 'E:\\Tools\\SwayDown\\data', downloads: 'E:\\Tools\\SwayDown\\downloads' },
  );
  assert.deepEqual(
    chooseDataFolder({
      ...base,
      executable: '/media/usb/SwayDown/swaydown',
      hasMarker: (folder) => folder === '/media/usb/SwayDown',
    }),
    { kind: 'portable', folder: '/media/usb/SwayDown/data', downloads: '/media/usb/SwayDown/downloads' },
  );
});

test('on a Mac the portable data sits beside the app, never inside it', () => {
  assert.deepEqual(
    chooseDataFolder({
      ...base, ...mac,
      executable: '/Volumes/USB/SwayDown/SwayDown.app/Contents/MacOS/SwayDown',
      hasMarker: (folder) => folder === '/Volumes/USB/SwayDown',
    }),
    { kind: 'portable', folder: '/Volumes/USB/SwayDown/data', downloads: '/Volumes/USB/SwayDown/downloads' },
  );
});

test('on Linux the portable program sits one folder down, behind its launcher', () => {
  const executable = '/media/usb/SwayDown/app/swaydown';
  assert.deepEqual(
    chooseDataFolder({ ...base, executable, hasMarker: (folder) => folder === '/media/usb/SwayDown' }),
    { kind: 'portable', folder: '/media/usb/SwayDown/data', downloads: '/media/usb/SwayDown/downloads' },
  );
  assert.notEqual(
    chooseDataFolder({ ...base, executable: '/media/usb/SwayDown/other/swaydown', hasMarker: (f) => f === '/media/usb/SwayDown' }).kind,
    'portable',
    'a marker somewhere above is not enough',
  );
});

test('a portable Mac app that macOS runs from a hidden copy cannot see its folder, and says so', () => {
  const hidden = '/private/var/folders/ab/T/AppTranslocation/1234/d/SwayDown.app/Contents/MacOS/SwayDown';
  assert.deepEqual(chooseDataFolder({ ...base, ...mac, executable: hidden, portableBuild: true }), {
    problem: 'mac-hidden-copy',
    folder: '/private/var/folders/ab/T/AppTranslocation/1234/d',
  });
  assert.equal(
    chooseDataFolder({ ...base, ...mac, executable: hidden }).kind,
    'user-folder',
    'an ordinary version does not mind',
  );
});

test('a portable version that cannot write says so instead of saving elsewhere', () => {
  assert.deepEqual(
    chooseDataFolder({
      ...base,
      executable: '/media/cd/SwayDown/swaydown',
      hasMarker: () => true,
      canWrite: (folder) => !folder.startsWith('/media/cd'),
    }),
    { problem: 'portable-not-writable', folder: '/media/cd/SwayDown' },
  );
});

test('installed on Windows, data stays in the install folder', () => {
  const executable = 'C:\\Users\\Ana\\AppData\\Local\\Programs\\SwayDown\\SwayDown.exe';
  assert.deepEqual(chooseDataFolder({ ...base, ...windows, executable }), {
    kind: 'beside-app',
    folder: 'C:\\Users\\Ana\\AppData\\Local\\Programs\\SwayDown\\data',
    downloads: null,
  });
});

test('installed where it may not write, data goes to the person\'s app-data folder', () => {
  assert.deepEqual(
    chooseDataFolder({
      ...base, ...windows,
      executable: 'C:\\Program Files\\SwayDown\\SwayDown.exe',
      canWrite: (folder) => !folder.startsWith('C:\\Program Files'),
    }),
    { kind: 'user-folder', folder: windows.userFolder, downloads: null },
  );
  assert.deepEqual(chooseDataFolder({ ...base, canWrite: (folder) => !folder.startsWith('/opt') }), {
    kind: 'user-folder',
    folder: base.userFolder,
    downloads: null,
  });
});

test('an installed Mac app never writes into Applications', () => {
  assert.deepEqual(
    chooseDataFolder({ ...base, ...mac, executable: '/Applications/SwayDown.app/Contents/MacOS/SwayDown' }),
    { kind: 'user-folder', folder: mac.userFolder, downloads: null },
  );
});

test('an AppImage keeps its data next to the AppImage file, not in its temporary mount', () => {
  const appImage = '/home/ana/Apps/SwayDown.AppImage';
  const executable = '/tmp/.mount_SwayDoAbC/swaydown';
  assert.deepEqual(chooseDataFolder({ ...base, executable, appImage }), {
    kind: 'beside-app',
    folder: '/home/ana/Apps/SwayDown-data',
    downloads: null,
  });
  assert.equal(
    'folder' in chooseDataFolder({ ...base, executable, appImage, canWrite: (f) => f.startsWith('/home/ana/.config') }) &&
      chooseDataFolder({ ...base, executable, appImage, canWrite: (f) => f.startsWith('/home/ana/.config') }).folder,
    base.userFolder,
  );
});

test('a chosen folder wins, and a run from source stays inside the project', () => {
  assert.equal(chooseDataFolder({ ...base, override: '/tmp/x', hasMarker: () => true }).folder, '/tmp/x');
  assert.equal(chooseDataFolder({ ...base, packaged: false }).folder, '/work/swaydown/.swaydown-dev');
});
