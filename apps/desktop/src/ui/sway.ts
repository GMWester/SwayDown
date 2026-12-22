// How SwayDown's own pages talk to the app.

import { useEffect, useState } from 'preact/hooks';
import type { AppActions, AppState } from '../shared/contract.ts';

declare global {
  interface Window {
    sway: {
      do(name: string, ...values: unknown[]): Promise<unknown>;
      state(): Promise<AppState>;
      onState(listener: (state: AppState) => void): void;
    };
  }
}

type Answered<T> = {
  [Name in keyof T]: T[Name] extends (...values: infer Values) => infer Answer
    ? (...values: Values) => Promise<Awaited<Answer>>
    : never;
};

/** Asks the app to do something: `sway.reload()`. */
export const sway = new Proxy({} as Answered<AppActions>, {
  get: (_target, name: string) => (...values: unknown[]) => window.sway.do(name, ...values),
});

/** The app's state, kept up to date. Null for the instant before the first answer. */
export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    window.sway.onState(setState);
    void window.sway.state().then(setState);
  }, []);
  return state;
}
