// What SwayDown's part beside the page and the app tell each other.

/** From the page to the app. */
export type FromPage =
  | { kind: 'video'; playing: boolean; width: number; height: number; drawn: number; dropped: number }
  | { kind: 'fixes'; there: boolean }
  | { kind: 'trouble'; what: 'waiting'; seconds: number }
  | { kind: 'trouble'; what: 'error'; code: number };

export type ToApp = FromPage | { kind: 'ready' };

/** From the app: which additions are switched on. */
export interface Switches {
  kind: 'switches';
  plainLinks: boolean;
  background: boolean;
  /** In YouTube's bar at the bottom. */
  shorts: boolean;
  subscriptions: boolean;
}
