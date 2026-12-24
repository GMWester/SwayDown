// Runs beside every page in the YouTube view, out of that page's reach.
// On anything that is not YouTube itself, such as Google's sign-in, it does nothing.

import { ipcRenderer, webFrame } from 'electron';
import type { Settings } from '../../../../packages/core/src/settings.ts';
import { pageButtons } from '../../../../packages/page/src/isolated/buttons.ts';
import type { PageColors } from '../../../../packages/core/src/appearance.ts';
import { pageColors } from '../../../../packages/page/src/isolated/colors.ts';
import { NO_SCROLL_BAR, PLAIN_FULL_SCREEN } from '../../../../packages/page/src/isolated/full-screen.ts';
import { pickToHide } from '../../../../packages/page/src/isolated/picker.ts';
import { followPlayback } from '../../../../packages/page/src/isolated/playback.ts';
import { followTheme } from '../../../../packages/page/src/isolated/theme.ts';
import { followTopEdge } from '../../../../packages/page/src/isolated/top-edge.ts';
import { isSwayPage } from '../main/navigation.ts';
import type { PageStart } from '../main/page-scripts.ts';

if (isSwayPage(location.href)) {
  // Asked for and run before the page's own first script, which is where YouTube reads its ads.
  const { scripts, css, wanted, colors, full } = ipcRenderer.sendSync('youtube:start') as PageStart;
  const insert = (rules: string) => {
    const key = webFrame.insertCSS(rules, { cssOrigin: 'user' });
    return () => webFrame.removeInsertedCSS(key);
  };
  /** Rules that can be put on the page and taken off again. */
  const switchable = (rules: string) => {
    let remove: (() => void) | null = null;
    return (on: boolean) => {
      if (on === Boolean(remove)) return;
      remove?.();
      remove = on ? insert(rules) : null;
    };
  };
  if (scripts) void webFrame.executeJavaScript(scripts);
  if (css) insert(css);
  const paint = pageColors(insert);
  paint(colors);
  const hideScrollBar = switchable(NO_SCROLL_BAR);
  hideScrollBar(full);
  const onlyVideo = switchable(PLAIN_FULL_SCREEN);
  onlyVideo(wanted.plainFullScreen);
  ipcRenderer.on('youtube:full', (_event, now: boolean) => {
    hideScrollBar(now);
    // Somebody ended full screen for the window, so a video that filled it has to end it as well.
    if (!now && document.fullscreenElement) void document.exitFullscreen();
  });
  ipcRenderer.on('youtube:colors', (_event, next: PageColors | null) => paint(next));

  addEventListener(
    'DOMContentLoaded',
    () => {
      const sheets = document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]');
      ipcRenderer.send('youtube:sheets', [...sheets].map(({ href }) => href));
      // The live chat and other pages within the page need no more than this.
      if (window !== window.top) return;

      followTheme((dark) => ipcRenderer.send('youtube:dark', dark));
      followTopEdge((atTop) => ipcRenderer.send('youtube:top', atTop));
      const show = pageButtons((address) => ipcRenderer.send('youtube:download', address));
      show(wanted);
      ipcRenderer.on('youtube:pick', (_event, at: { x: number; y: number } | null) =>
        pickToHide({ insert, keep: (rule) => ipcRenderer.send('youtube:hide', rule), forget: (rule) => ipcRenderer.send('youtube:unhide', rule) }, at),
      );
      const order = followPlayback((playing) => ipcRenderer.send('youtube:playing', playing));
      ipcRenderer.on('youtube:order', (_event, what: Parameters<typeof order>[0]) => order(what));
      ipcRenderer.on('youtube:wanted', (_event, now: Settings['page']) => {
        show(now);
        onlyVideo(now.plainFullScreen);
      });
    },
    { once: true },
  );
}
