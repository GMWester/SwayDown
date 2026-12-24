// How SwayDown's own pages talk to the app, on a computer and on a phone.

import { useEffect, useRef, useState } from 'preact/hooks';
import type { WindowActions, WindowState } from './contract.ts';

declare global {
  interface Window {
    sway: {
      do(name: string, ...values: unknown[]): Promise<unknown>;
      state(): Promise<WindowState>;
      onState(listener: (state: WindowState) => void): void;
      onOrder(listener: (order: 'toggle' | 'pause') => void): () => void;
    };
  }
}

export type Answered<T> = {
  [Name in keyof T]: T[Name] extends (...values: infer Values) => infer Answer
    ? (...values: Values) => Promise<Awaited<Answer>>
    : never;
};

/** Asks the app to do something: `sway.reload()`. */
export const sway = new Proxy({} as Answered<WindowActions>, {
  get: (_target, name: string) => (...values: unknown[]) => window.sway.do(name, ...values),
});

/** The app's state, kept up to date. Null for the instant before the first answer. */
export function useAppState<State extends WindowState = WindowState>(): State | null {
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    const take = (next: WindowState) => {
      wear(next);
      setState(next as State);
    };
    window.sway.onState(take);
    void window.sway.state().then(take);
  }, []);
  return state;
}

/**
 * Shows what somebody just picked, while the app is still hearing about it. News about other
 * things keeps coming in the meantime, with the old value in it.
 */
export function usePicked<Value>(value: Value, tell: (value: Value) => unknown): [Value, (value: Value) => void] {
  const [picked, setPicked] = useState<{ value: Value } | null>(null);
  const latest = useRef(0);
  return [
    picked ? picked.value : value,
    (next) => {
      const turn = (latest.current += 1);
      setPicked({ value: next });
      // The news that has the new value in it follows shortly after the answer.
      const done = () => setTimeout(() => latest.current === turn && setPicked(null), 250);
      void Promise.resolve(tell(next)).then(done, done);
    },
  ];
}

/** Hears what the app wants from the player. */
export function useOrders(act: (order: 'toggle' | 'pause') => void): void {
  useEffect(() => window.sway.onOrder(act));
}

let worn: string[] = [];

/** Puts the theme on this page, or takes it off again. */
function wear({ colors, dark }: WindowState): void {
  const page = document.documentElement;
  page.classList.toggle('dark', dark);
  for (const name of worn) page.style.removeProperty(name);
  worn = Object.keys(colors ?? {});
  for (const [name, value] of Object.entries(colors ?? {})) page.style.setProperty(name, value);
  page.classList.toggle('themed', colors !== null);
}
