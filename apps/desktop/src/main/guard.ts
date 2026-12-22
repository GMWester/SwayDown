// Applies the rules in navigation.ts to every page that shows the internet.

import type { BrowserWindowConstructorOptions, WebContents } from 'electron';
import { decideNavigation, externalTarget, isSwayPage } from './navigation.ts';

const NEW_WINDOW = 'https://www.youtube.com/';

export function guard(
  contents: WebContents,
  openOutside: (url: string) => void,
  childOptions: BrowserWindowConstructorOptions,
): void {
  // Where the page change in progress has got to. A sign-in can pass through several
  // addresses before one of them is shown, and each step is judged from the one before.
  let at = contents.getURL();

  const judge = (event: { preventDefault(): void }, from: string, to: string) => {
    const decision = decideNavigation(from, to);
    if (decision === 'stay') return void (at = to);
    event.preventDefault();
    if (decision === 'browser') openOutside(externalTarget(to));
  };

  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) at = details.url;
  });
  contents.on('will-navigate', (details) => judge(details, contents.getURL(), details.url));
  contents.on('will-redirect', (details) => {
    if (details.isMainFrame) judge(details, at, details.url);
  });

  contents.setWindowOpenHandler(({ url, disposition }) => {
    // Some pages open an empty window first and fill it afterwards; it is guarded like this one.
    const empty = url === '' || url === 'about:blank';
    const decision = empty ? 'stay' : decideNavigation(NEW_WINDOW, url);
    if (decision === 'browser') openOutside(externalTarget(url));
    if (decision !== 'stay') return { action: 'deny' };
    if (disposition === 'foreground-tab' && isSwayPage(url)) {
      void contents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    }
    return { action: 'allow', overrideBrowserWindowOptions: childOptions };
  });
  contents.on('did-create-window', (child) => guard(child.webContents, openOutside, childOptions));
}
