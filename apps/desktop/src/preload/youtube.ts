// Runs beside every page in the YouTube view, out of that page's reach.
// On anything that is not YouTube itself, such as Google's sign-in, it does nothing.

import { ipcRenderer, webFrame } from 'electron';
import { pageButtons, type WantedButtons } from '../../../../packages/page/src/isolated/buttons.ts';
import { followTheme } from '../../../../packages/page/src/isolated/theme.ts';
import { isSwayPage } from '../main/navigation.ts';
import type { PageStart } from '../main/page-scripts.ts';

if (isSwayPage(location.href)) {
  // Asked for and run before the page's own first script, which is where YouTube reads its ads.
  const { scripts, css, buttons } = ipcRenderer.sendSync('youtube:start') as PageStart;
  if (scripts) void webFrame.executeJavaScript(scripts);
  if (css) webFrame.insertCSS(css, { cssOrigin: 'user' });

  addEventListener(
    'DOMContentLoaded',
    () => {
      followTheme((dark) => ipcRenderer.send('youtube:dark', dark));
      const show = pageButtons((address) => ipcRenderer.send('youtube:download', address));
      show(buttons);
      ipcRenderer.on('youtube:buttons', (_event, wanted: WantedButtons) => show(wanted));
    },
    { once: true },
  );
}
