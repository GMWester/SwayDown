// How SwayDown's own pages talk to the app.

import { useEffect, useState } from 'preact/hooks';
import type { AppActions, AppState } from '../shared/contract.ts';

declare global {
  interface Window {
    sway: {
      do(name: string, ...values: unknown[]): Promise<unknown>;
      state(): Promise<AppState>;
      onState(listener: (state: AppState) => void): void;
      onOrder(listener: (order: 'toggle' | 'pause') => void): () => void;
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
    const take = (next: AppState) => {
      wear(next);
      setState(next);
    };
    window.sway.onState(take);
    void window.sway.state().then(take);
  }, []);
  return state;
}

/** Hears what the app wants from the player. */
export function useOrders(act: (order: 'toggle' | 'pause') => void): void {
  useEffect(() => window.sway.onOrder(act));
}

let worn: string[] = [];

/** Puts the theme on this page, or takes it off again. */
function wear({ colors, dark }: AppState): void {
  const page = document.documentElement;
  page.classList.toggle('dark', dark);
  for (const name of worn) page.style.removeProperty(name);
  worn = Object.keys(colors ?? {});
  for (const [name, value] of Object.entries(colors ?? {})) page.style.setProperty(name, value);
  page.classList.toggle('themed', colors !== null);
}
