// What SwayDown's own pages (the bar and the panel) are told, and what they may ask for.

export interface AppState {
  platform: string;
  /** Follows YouTube's own light or dark theme. */
  dark: boolean;
  navigation: { back: boolean; forward: boolean; loading: boolean };
  /** Why YouTube is not on screen, when it is not. */
  trouble: 'offline' | 'unreachable' | null;
  /** Something the person should know, shown until they close it. */
  notice: { text: string; detail: string } | null;
  blocking: { enabled: boolean; /** Requests stopped since SwayDown was opened. */ blocked: number };
}

export interface AppActions {
  back(): void;
  forward(): void;
  reload(): void;
  /** Loads the page that failed once more. */
  tryAgain(): void;
  closeNotice(): void;
}

/** The address SwayDown's own pages are served from. Nothing else may send requests to the app. */
export const UI_ORIGIN = 'sway://ui/';
