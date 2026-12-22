// Google sometimes refuses to sign people in inside an app. When it refuses the engine
// under its own name, this tries exactly once more under another, then says so.

import type { Session, WebContents } from 'electron';
import { fallbackUserAgent } from './identity.ts';
import { isYouTubeHost } from '../../../../packages/core/src/youtube-url.ts';

export function watchSignIn(youtube: WebContents, session: Session, onRefused: () => void): void {
  const own = session.getUserAgent();
  const other = fallbackUserAgent(process.platform);
  let retrying = false;

  session.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*'] }, (details, done) => {
    if (!retrying) return done({});
    const headers = Object.entries(details.requestHeaders).filter(([name]) => !/^(sec-ch-ua|user-agent)/i.test(name));
    done({ requestHeaders: { ...Object.fromEntries(headers), 'User-Agent': other } });
  });

  const arrived = (address: string) => {
    const url = URL.parse(address);
    if (!url) return;
    if (url.hostname === 'accounts.google.com' && url.pathname.includes('/signin/rejected')) {
      if (retrying) return onRefused();
      retrying = true;
      youtube.setUserAgent(other);
      void youtube.loadURL(signInAgain(url)).catch(() => {});
    } else if (retrying && isYouTubeHost(url.hostname)) {
      // Back on YouTube, signed in or not. This page was still loaded under the other name.
      retrying = false;
      youtube.setUserAgent(own);
      youtube.reload();
    }
  };
  youtube.on('did-navigate', (_event, address) => arrived(address));
  youtube.on('did-navigate-in-page', (_event, address, isMainFrame) => {
    if (isMainFrame) arrived(address);
  });
}

function signInAgain(refused: URL): string {
  const url = new URL('https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true');
  url.searchParams.set(
    'continue',
    refused.searchParams.get('continue') ??
      'https://www.youtube.com/signin?action_handle_signin=true&app=desktop&next=%2F',
  );
  const language = refused.searchParams.get('hl');
  if (language) url.searchParams.set('hl', language);
  return url.href;
}
