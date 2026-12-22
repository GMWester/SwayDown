// Runs beside every page in the YouTube view, out of that page's reach.
// On anything that is not YouTube itself, such as Google's sign-in, it does nothing.

import { ipcRenderer } from 'electron';
import { followTheme } from '../../../../packages/page/src/isolated/theme.ts';
import { isSwayPage } from '../main/navigation.ts';

if (isSwayPage(location.href)) {
  addEventListener('DOMContentLoaded', () => followTheme((dark) => ipcRenderer.send('youtube:dark', dark)), {
    once: true,
  });
}
