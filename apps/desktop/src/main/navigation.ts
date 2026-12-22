// What stays in the SwayDown window, what opens in the person's browser, and where
// SwayDown's own code may run.

import { cleanLink } from '../../../../packages/core/src/clean-links.ts';
import { isYouTubeHost } from '../../../../packages/core/src/youtube-url.ts';

export type Decision = 'stay' | 'browser' | 'refuse';

/** YouTube addresses that belong to signing in or consenting, where no SwayDown code runs. */
const PRIVATE_YOUTUBE_HOSTS = ['accounts.youtube.com', 'consent.youtube.com'];

/** Decides about a page change in the main window. */
export function decideNavigation(current: string, target: string): Decision {
  const url = URL.parse(target);
  if (!url) return 'refuse';
  if (url.protocol === 'mailto:') return 'browser';
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'refuse';

  if (isYouTubeHost(url.hostname)) return leavesYouTube(url) ? 'browser' : 'stay';
  if (isGoogleSignIn(url)) return 'stay';
  // The only way off YouTube inside this window is signing in, and a work or school
  // account does that on its organisation's page. Never without encryption.
  if (isSignInStep(current)) return url.protocol === 'https:' ? 'stay' : 'refuse';
  return 'browser';
}

/** The address to open outside SwayDown: past YouTube's click counter, with plain YouTube links. */
export function externalTarget(link: string): string {
  const url = URL.parse(link);
  if (!url) return link;
  if (isYouTubeHost(url.hostname) && leavesYouTube(url)) {
    const target = URL.parse(url.searchParams.get('q') ?? '');
    return target && /^https?:$/.test(target.protocol) ? target.href : link;
  }
  return cleanLink(link);
}

/** Whether SwayDown's own code may run on a page. */
export function isSwayPage(link: string): boolean {
  const url = URL.parse(link);
  return (
    url?.protocol === 'https:' &&
    /(^|\.)youtube\.com$/.test(url.hostname) &&
    !PRIVATE_YOUTUBE_HOSTS.includes(url.hostname)
  );
}

/** Google pages that are part of signing in, or of proving to be a person. */
export function isGoogleSignIn(url: URL): boolean {
  if (url.protocol !== 'https:') return false;
  if (/^accounts\.google(\.[a-z]{2,3}){1,2}$/.test(url.hostname)) return true;
  if (['myaccount.google.com', 'gds.google.com', 'consent.google.com'].includes(url.hostname)) return true;
  return url.hostname === 'www.google.com' && /^\/(sorry|recaptcha|accounts)\//.test(url.pathname);
}

function leavesYouTube(url: URL): boolean {
  return url.pathname === '/redirect' && url.searchParams.has('q');
}

function isSignInStep(current: string): boolean {
  const url = URL.parse(current);
  return url?.protocol === 'https:' && !isYouTubeHost(url.hostname);
}
