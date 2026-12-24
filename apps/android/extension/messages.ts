// What SwayDown's part beside the page and the app tell each other. Each page has a line of its own to
// the app, which so knows which of its two pages is speaking.

import type { Look } from '../../../packages/core/src/themes.ts';
import type { About, Order } from '../../../packages/page/src/main-world/media.ts';

/** From a page to the app. */
export type FromPage =
  /** How a video is doing: whether it is to be heard, its picture, and where it is, in seconds. No length means no end. */
  | {
      kind: 'video';
      playing: boolean;
      sound: boolean;
      width: number;
      height: number;
      drawn: number;
      dropped: number;
      at: number;
      length: number | null;
      speed: number;
    }
  /** There is no video any more, for now. */
  | { kind: 'empty' }
  /** What the page says about its video. */
  | ({ kind: 'about' } & About)
  | { kind: 'fixes'; there: boolean }
  | { kind: 'trouble'; what: 'waiting'; seconds: number }
  | { kind: 'trouble'; what: 'error'; code: number }
  /** Something for the other page, with the picture that was tapped if it is a video. */
  | { kind: 'open'; address: string; picture: string | null }
  /** Where the picture of the video is. Pages measure as Android does. */
  | { kind: 'place'; x: number; y: number; width: number; height: number }
  /** Whether the finger that touches the page now has nothing left to scroll back. */
  | { kind: 'finger'; free: boolean }
  /** How high YouTube's bar at the bottom is. */
  | { kind: 'bar'; height: number };

/** From the app to a page. */
export type ToPage =
  /** Another address, without loading the page anew. */
  | { kind: 'go'; address: string }
  /** The video on this page is not to start by itself. */
  | { kind: 'rest' }
  /** What was pressed on the lock screen, or in the small player. */
  | ({ kind: 'order' } & Order)
  /** Full screen, and whether the video fills all of it there. */
  | { kind: 'full' | 'fill'; on: boolean }
  /** The next chapter of the video, or this one's start and the one before. */
  | { kind: 'chapter'; on: boolean }
  /** Room below the last entry, for the small player to stand on. */
  | { kind: 'room'; height: number }
  /** Somebody wants to point at something to hide it, or has just pressed it for long. */
  | { kind: 'pick'; pressed: boolean };

/** From the part in the background. */
export type FromBackground =
  /** The page scripts are as the switches say. */
  | { kind: 'ready' }
  /** SwayDown's window is to open or close. */
  | { kind: 'window'; open: boolean }
  /** Somebody picked another look. The app keeps it, and wears its colours. */
  | { kind: 'look'; look: Look; own: { dark: boolean; colors: Record<string, string> } | null }
  /** One of the app's switches was turned in the window. */
  | { kind: 'switch'; key: string; on: boolean }
  /** The app's own page with the details of what happened, and about links from other apps. */
  | { kind: 'details' }
  /** Somebody wants to point at something on the page to hide it. */
  | { kind: 'pick' }
  /** uBlock Origin's own settings. */
  | { kind: 'blocker' }
  /** There are custom feeds, and somebody may soon open their page. */
  | { kind: 'feeds' };

/** One of the app's switches, with its words. */
export interface AppSwitch {
  key: string;
  title: string;
  why: string | null;
  /** Whether it is about YouTube's bar at the bottom. */
  inBar: boolean;
  on: boolean;
}

/** To the part in the background. */
export type ToBackground =
  | Switches
  /** One was turned that has nothing to do with the page scripts. */
  | { kind: 'switched'; all: AppSwitch[] }
  /** What somebody wants to download: a link they pressed for long, or one from another app. */
  | { kind: 'look'; address: string }
  /** Somebody is here again, and what was cut off can go on. */
  | { kind: 'goOnDownloading' }
  /** Stop was pressed in the notification. */
  | { kind: 'stopDownloads' }
  /** Android wants a rest. They go on when somebody is here again. */
  | { kind: 'pauseDownloads' }
  /** The notification was pressed. */
  | { kind: 'showDownloads' }
  /** A saved video was not where it should be. */
  | { kind: 'checkSaved' }
  /** How far somebody has watched a saved video, in seconds. */
  | { kind: 'watched'; id: string; seconds: number };

/** From a page to the part in the background: Download was pressed there, the arrow that leads to all of them, or something is to be hidden. */
export type Wanted =
  | { kind: 'download'; address: string }
  | { kind: 'downloads' }
  /** Never to be seen again, or to be there again after all. */
  | { kind: 'hide' | 'show'; rule: string }
  /** The engine had kept this page for going back to. Meanwhile somebody may have changed what it looks like. */
  | { kind: 'back' };

/** Which additions are switched on. */
export interface Switches {
  kind: 'switches';
  plainLinks: boolean;
  /** On without anybody looking, and without YouTube asking. */
  background: boolean;
  /** Without the site's buttons for YouTube's own app. */
  noOpenApp: boolean;
  /** SwayDown's button below a video. */
  downloads: boolean;
  /** The way to custom feeds, for those who have them. */
  feeds: boolean;
  /** Whether a video has a page of its own. */
  layer: boolean;
  /** In YouTube's bar at the bottom. */
  shorts: boolean;
  subscriptions: boolean;
  /** The theme somebody picked, as it was told. Null until then. */
  look: Look | null;
  /** All of them once more, for the window. */
  all: AppSwitch[];
  versions: { app: string; engine: string; blocker: string | null };
}
