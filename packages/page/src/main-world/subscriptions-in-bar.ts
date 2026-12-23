// For phones. Adds the subscriptions to YouTube's bar at the bottom. They are put into the data the
// page builds the bar from, so that it draws, marks and opens the entry as it does its own.

import { addSubscriptions } from '../../../core/src/bottom-bar.ts';
import { changeData } from './page-data.ts';

declare global {
  interface Window {
    /** What YouTube tells its own page about itself. */
    ytcfg?: { get?(name: string): unknown };
  }
}

const tell = (name: string) => window.ytcfg?.get?.(name);

changeData((answer) => addSubscriptions(answer, String(tell('HL'))));

// Without an account YouTube shows an empty page there. Signing in leads on to the subscriptions.
addEventListener(
  'click',
  (event) => {
    if (tell('LOGGED_IN') !== false || !(event.target instanceof Element) || !event.target.closest('.pivot-subs')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    location.assign('/signin?next=%2Ffeed%2Fsubscriptions');
  },
  true,
);
