// Everything a person can change, and what to do with a settings file that is not right.

import { FIRST_OWN_COLORS, type Look } from './themes.ts';

/** The download choices remembered from one video to the next. */
export interface Preferences {
  /** The highest picture to save, by height, or only the sound. */
  maxHeight: number | 'audio';
  maxFps: 30 | 60;
  hdr: boolean;
  /** Language codes, or "original" for the one the video was made in. None means the original. */
  audioLanguages: string[];
  audioQuality: 'best' | 'surround' | 'stable' | 'small';
  subtitleLanguages: string[];
  automaticSubtitles: boolean;
}

export interface Settings {
  version: 1;
  window: { width: number; height: number; x: number | null; y: number | null; maximized: boolean };
  look: Look;
  page: { downloadButtons: boolean; thumbnailButtons: boolean; cleanLinks: boolean; keepPlaying: boolean; plainFullScreen: boolean };
  /** `explained`: whether SwayDown has said where it goes when its window closes. */
  background: { keepPlayingWhenClosed: boolean; explained: boolean };
  downloads: {
    /** Null means the usual place: the person's Downloads folder, or the portable folder's own. */
    folder: string | null;
    /** The same folder as seen from the app's own, for a portable version whose drive gets another name. */
    folderNear: string | null;
    playlistFolders: boolean;
    prefer: 'smallest' | 'compatible';
    atOnce: 1 | 2 | 3 | 4;
    last: Preferences;
  };
  blocking: { enabled: boolean; lists: Record<string, boolean>; ownRules: string };
  /** Somebody was told that pages cannot be locked into boxes on this computer, and went on. */
  safety: { unprotectedIsFine: boolean };
}

/** A change to some settings; everything not mentioned stays as it is. */
export type SettingsChange = { [Part in keyof Omit<Settings, 'version'>]?: Partial<Settings[Part]> };

export function defaultSettings(): Settings {
  return {
    version: 1,
    window: { width: 1280, height: 800, x: null, y: null, maximized: false },
    look: { theme: 'youtube', colors: { ...FIRST_OWN_COLORS } },
    page: { downloadButtons: true, thumbnailButtons: true, cleanLinks: true, keepPlaying: true, plainFullScreen: true },
    background: { keepPlayingWhenClosed: true, explained: false },
    downloads: {
      folder: null,
      folderNear: null,
      playlistFolders: true,
      prefer: 'smallest',
      atOnce: 2,
      last: {
        maxHeight: 1080,
        maxFps: 60,
        hdr: false,
        audioLanguages: [],
        audioQuality: 'best',
        subtitleLanguages: [],
        automaticSubtitles: false,
      },
    },
    blocking: { enabled: true, lists: {}, ownRules: '' },
    safety: { unprotectedIsFine: false },
  };
}

/** Good values are kept, missing or wrong ones become the default, unknown ones are dropped. Never throws. */
export function repairSettings(raw: unknown): Settings {
  const fallback = defaultSettings();
  const { window, look, page, background, downloads, blocking, safety } = record(raw);
  const w = record(window);
  const colors = record(record(look)['colors']);
  const p = record(page);
  const d = record(downloads);
  const last = record(d['last']);
  const b = record(blocking);
  return {
    version: 1,
    window: {
      width: numberOr(w['width'], fallback.window.width, 480),
      height: numberOr(w['height'], fallback.window.height, 360),
      x: numberOr(w['x'], null),
      y: numberOr(w['y'], null),
      maximized: flag(w['maximized'], fallback.window.maximized),
    },
    look: {
      theme: oneOf(record(look)['theme'], ['youtube', 'gray', 'black', 'custom'], fallback.look.theme),
      colors: {
        background: colorOr(colors['background'], fallback.look.colors.background),
        boxes: colorOr(colors['boxes'], fallback.look.colors.boxes),
        text: colorOr(colors['text'], fallback.look.colors.text),
        accent: colorOr(colors['accent'], fallback.look.colors.accent),
      },
    },
    page: {
      downloadButtons: flag(p['downloadButtons'], fallback.page.downloadButtons),
      thumbnailButtons: flag(p['thumbnailButtons'], fallback.page.thumbnailButtons),
      cleanLinks: flag(p['cleanLinks'], fallback.page.cleanLinks),
      keepPlaying: flag(p['keepPlaying'], fallback.page.keepPlaying),
      plainFullScreen: flag(p['plainFullScreen'], fallback.page.plainFullScreen),
    },
    background: {
      keepPlayingWhenClosed: flag(
        record(background)['keepPlayingWhenClosed'],
        fallback.background.keepPlayingWhenClosed,
      ),
      explained: flag(record(background)['explained'], false),
    },
    downloads: {
      folder: textOr(d['folder'], null),
      folderNear: textOr(d['folderNear'], null),
      playlistFolders: flag(d['playlistFolders'], fallback.downloads.playlistFolders),
      prefer: oneOf(d['prefer'], ['smallest', 'compatible'], fallback.downloads.prefer),
      atOnce: oneOf(d['atOnce'], [1, 2, 3, 4], fallback.downloads.atOnce),
      last: {
        maxHeight: last['maxHeight'] === 'audio' ? 'audio' : numberOr(last['maxHeight'], 1080, 1),
        maxFps: oneOf(last['maxFps'], [30, 60], 60),
        hdr: flag(last['hdr'], false),
        audioLanguages: strings(last['audioLanguages']),
        audioQuality: oneOf(last['audioQuality'], ['best', 'surround', 'stable', 'small'], 'best'),
        subtitleLanguages: strings(last['subtitleLanguages']),
        automaticSubtitles: flag(last['automaticSubtitles'], false),
      },
    },
    blocking: {
      enabled: flag(b['enabled'], fallback.blocking.enabled),
      lists: Object.fromEntries(
        Object.entries(record(b['lists'])).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
      ),
      ownRules: typeof b['ownRules'] === 'string' ? b['ownRules'] : '',
    },
    safety: { unprotectedIsFine: flag(record(safety)['unprotectedIsFine'], false) },
  };
}

export function changeSettings(settings: Settings, change: SettingsChange): Settings {
  const next: Record<string, unknown> = { ...settings };
  for (const [part, values] of Object.entries(change)) {
    next[part] = { ...record(next[part]), ...values };
  }
  return repairSettings(next);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function numberOr<T extends number | null>(value: unknown, fallback: T, least = -Infinity): number | T {
  return typeof value === 'number' && Number.isFinite(value) && value >= least ? Math.round(value) : fallback;
}

function oneOf<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function textOr(value: unknown, fallback: string | null): string | null {
  return typeof value === 'string' && value ? value : fallback;
}

function colorOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
