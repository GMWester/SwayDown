// For phones. Adds the subscriptions to YouTube's bar at the bottom. They are put into the data the
// page builds the bar from, so that it draws, marks and opens the entry as it does its own.

import { addSubscriptions } from '../../../core/src/bottom-bar.ts';

declare global {
  interface Window {
    /** What YouTube tells its own page about itself. */
    ytcfg?: { get?(name: string): unknown };
  }
}

const tell = (name: string) => window.ytcfg?.get?.(name);

function add<Answer>(answer: Answer): Answer {
  try {
    addSubscriptions(answer, String(tell('HL')));
  } catch (error) {
    // Better a bar without them than a page without its data.
    console.error('SwayDown could not add the subscriptions to the bar', error);
  }
  return answer;
}

// The page reads its data in both ways, and which one it takes for the bar may change.
JSON.parse = new Proxy(JSON.parse, {
  apply: (target, self, given) => add(Reflect.apply(target, self, given)),
});
Response.prototype.json = new Proxy(Response.prototype.json, {
  apply: (target, self, given) => (Reflect.apply(target, self, given) as Promise<unknown>).then(add),
});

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
