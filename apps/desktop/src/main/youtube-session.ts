// The browser session YouTube runs in: its cookies, its name, and what it may use.

import { dialog, session, systemPreferences, type BrowserWindow, type Session } from 'electron';
import { engineUserAgent } from './identity.ts';
import { isSwayPage } from './navigation.ts';

/** Harmless, and needed for things YouTube does all the time. */
const ALLOWED = new Set([
  'fullscreen',
  'clipboard-sanitized-write',
  'pointerLock',
  'keyboardLock',
  'storage-access',
  'top-level-storage-access',
]);

export function openYouTubeSession(window: () => BrowserWindow | null): Session {
  const youtube = session.fromPartition('persist:youtube');
  youtube.setUserAgent(engineUserAgent(youtube.getUserAgent()));

  const granted = new Set<string>();
  youtube.setPermissionCheckHandler((_contents, permission, _origin, details) =>
    permission === 'media' ? granted.has(details.mediaType === 'video' ? 'camera' : 'microphone') : ALLOWED.has(permission),
  );
  youtube.setPermissionRequestHandler(async (contents, permission, done, details) => {
    if (permission !== 'media') return done(ALLOWED.has(permission));
    if (!isSwayPage(contents.getURL())) return done(false);
    const wanted = ('mediaTypes' in details && details.mediaTypes?.includes('video') ? ['camera'] : []).concat(
      'mediaTypes' in details && details.mediaTypes?.includes('audio') ? ['microphone'] : [],
    );
    const missing = wanted.filter((device) => !granted.has(device));
    if (!wanted.length) return done(false);
    if (missing.length && !(await agrees(missing, window()))) return done(false);
    for (const device of missing) granted.add(device);
    done(true);
  });
  return youtube;
}

async function agrees(devices: string[], window: BrowserWindow | null): Promise<boolean> {
  const options = {
    type: 'question' as const,
    message: `Let YouTube use your ${devices.join(' and ')}?`,
    detail: 'SwayDown will ask again next time you open it.',
    buttons: ['Allow', "Don't allow"],
    defaultId: 0,
    cancelId: 1,
  };
  const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
  if (response !== 0) return false;
  if (process.platform !== 'darwin') return true;
  // macOS asks for itself as well, once.
  const answers = await Promise.all(
    devices.map((device) => systemPreferences.askForMediaAccess(device as 'camera' | 'microphone')),
  );
  return answers.every(Boolean);
}
