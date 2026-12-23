// What SwayDown's part beside the page and the app tell each other. Each page has a line of its own to
// the app, which so knows which of its two pages is speaking.

/** From a page to the app. */
export type FromPage =
  | { kind: 'video'; playing: boolean; width: number; height: number; drawn: number; dropped: number }
  | { kind: 'fixes'; there: boolean }
  | { kind: 'trouble'; what: 'waiting'; seconds: number }
  | { kind: 'trouble'; what: 'error'; code: number }
  /** Something for the other page, with the picture that was tapped if it is a video. */
  | { kind: 'open'; address: string; picture: string | null }
  /** Where the picture of the video is. Pages measure as Android does. */
  | { kind: 'place'; x: number; y: number; width: number; height: number }
  /** How high YouTube's bar at the bottom is. */
  | { kind: 'bar'; height: number };

/** From the app to a page. */
export type ToPage =
  /** Another address, without loading the page anew. */
  | { kind: 'go'; address: string }
  /** Room below the last entry, for the small player to stand on. */
  | { kind: 'room'; height: number };

/** From the part in the background, once the page scripts are as the switches say. */
export interface Ready {
  kind: 'ready';
}

/** From the app: which additions are switched on. */
export interface Switches {
  kind: 'switches';
  plainLinks: boolean;
  background: boolean;
  /** Whether a video has a page of its own. */
  layer: boolean;
  /** In YouTube's bar at the bottom. */
  shorts: boolean;
  subscriptions: boolean;
}
