// The bar at the bottom of YouTube's site for phones, in the data its page builds it from.

/** "Subscriptions" in all of YouTube's languages, as its own site for computers has it. */
import words from './subscriptions-words.json' with { type: 'json' };

interface Entry {
  pivotBarItemRenderer?: { pivotIdentifier?: string };
}

const SUBSCRIPTIONS = 'FEsubscriptions';

/**
 * Puts the subscriptions into the bar, before the last entry, which is the person's own page. That
 * is where YouTube's app has them. Data without a bar, or with them in it, stays as it is.
 */
export function addSubscriptions(answer: unknown, language: string): void {
  // The bar comes by itself or along with a page.
  for (const guide of [answer, inside(answer, 'guideResponse')]) {
    for (const part of list(inside(guide, 'items'))) {
      const bar = list(inside(inside(part, 'pivotBarRenderer'), 'items')) as (Entry | null)[];
      if (bar.length && !bar.some((entry) => entry?.pivotBarItemRenderer?.pivotIdentifier === SUBSCRIPTIONS)) {
        bar.splice(-1, 0, { pivotBarItemRenderer: subscriptions(wordFor(language)) });
      }
    }
  }
}

const inside = (one: unknown, name: string): unknown => (one as Record<string, unknown> | null | undefined)?.[name];
const list = (one: unknown): unknown[] => (Array.isArray(one) ? one : []);

function wordFor(language: string): string {
  const known = [language, language.split('-')[0]!].find((one) => Object.hasOwn(words, one)) ?? 'en';
  return words[known as keyof typeof words];
}

const subscriptions = (word: string) => ({
  pivotIdentifier: SUBSCRIPTIONS,
  navigationEndpoint: {
    commandMetadata: { webCommandMetadata: { url: '/feed/subscriptions', webPageType: 'WEB_PAGE_TYPE_BROWSE', rootVe: 96368, apiUrl: '/youtubei/v1/browse' } },
    browseEndpoint: { browseId: SUBSCRIPTIONS },
  },
  title: { runs: [{ text: word }] },
  accessibility: { accessibilityData: { label: word } },
  icon: { iconType: 'TAB_SUBSCRIPTIONS_CAIRO' },
  targetId: 'pivot-subs',
});
