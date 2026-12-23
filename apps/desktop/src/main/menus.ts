// The application menu, whose shortcuts work everywhere even where the menu is never shown, and
// the menu for a right click.

import { clipboard, Menu, type BrowserWindow, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { isEndless, parseYouTubeUrl, playlistUrl } from '../../../../packages/core/src/youtube-url.ts';
import type { AppActions } from '../shared/contract.ts';
import { decideNavigation, externalTarget, isSwayPage } from './navigation.ts';

export type MenuActions = Pick<AppActions, 'back' | 'forward' | 'reload' | 'zoom' | 'popOut' | 'look' | 'openPanel' | 'pickToHide'> & {
  openOutside(address: string): void;
};

export function setApplicationMenu(actions: MenuActions): void {
  const mac = process.platform === 'darwin';
  /** A second key for the same thing, which the menu does not need to show. */
  const also = (accelerator: string, click: () => void): MenuItemConstructorOptions => ({ label: accelerator, accelerator, click, visible: false, acceleratorWorksWhenHidden: true });
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' } as const] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Download this video', accelerator: 'CmdOrCtrl+D', click: () => actions.look() },
        { label: 'Show downloads', accelerator: 'CmdOrCtrl+J', click: () => actions.openPanel('downloads') },
        { label: 'Settings', accelerator: 'CmdOrCtrl+,', click: () => actions.openPanel('settings') },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit', accelerator: 'Ctrl+Q' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Back', accelerator: mac ? 'Cmd+[' : 'Alt+Left', click: () => actions.back() },
        { label: 'Forward', accelerator: mac ? 'Cmd+]' : 'Alt+Right', click: () => actions.forward() },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => actions.reload() },
        also('F5', () => actions.reload()),
        { type: 'separator' },
        { label: 'Bigger', accelerator: 'CmdOrCtrl+Plus', click: () => actions.zoom(1) },
        also('CmdOrCtrl+=', () => actions.zoom(1)),
        { label: 'Smaller', accelerator: 'CmdOrCtrl+-', click: () => actions.zoom(-1) },
        { label: 'Normal size', accelerator: 'CmdOrCtrl+0', click: () => actions.zoom(0) },
        { type: 'separator' },
        { label: 'Pop the video out', accelerator: 'CmdOrCtrl+Shift+P', click: () => actions.popOut() },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Offers what fits the thing under the mouse. YouTube's player has a menu of its own and never gets here. */
export function followRightClicks(contents: WebContents, window: BrowserWindow, actions: MenuActions): void {
  contents.on('context-menu', (_event, params) => {
    const { linkURL, isEditable, editFlags, selectionText, misspelledWord, dictionarySuggestions } = params;
    const groups: MenuItemConstructorOptions[][] = [];
    if (/^https?:/.test(linkURL)) {
      const leaves = decideNavigation(contents.getURL(), linkURL) === 'browser';
      groups.push([
        ...downloads(linkURL, actions),
        ...(leaves ? [{ label: 'Open in your browser', click: () => actions.openOutside(externalTarget(linkURL)) }] : []),
        { label: 'Copy link', click: () => clipboard.writeText(externalTarget(linkURL)) },
      ]);
    }
    if (isEditable) {
      groups.push(
        misspelledWord ? dictionarySuggestions.map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })) : [],
        [
          { role: 'cut', enabled: editFlags.canCut },
          { role: 'copy', enabled: editFlags.canCopy },
          { role: 'paste', enabled: editFlags.canPaste },
          { role: 'selectAll', enabled: editFlags.canSelectAll },
        ],
      );
    } else if (selectionText.trim()) {
      groups.push([{ role: 'copy' }]);
    }
    if (!groups.length && isSwayPage(contents.getURL())) {
      const { navigationHistory } = contents;
      groups.push(downloads(contents.getURL(), actions), [
        { label: 'Back', enabled: navigationHistory.canGoBack(), click: () => actions.back() },
        { label: 'Forward', enabled: navigationHistory.canGoForward(), click: () => actions.forward() },
        { label: 'Reload', click: () => actions.reload() },
      ]);
    }
    if (!groups.length) return;
    if (!isEditable && isSwayPage(contents.getURL())) {
      const zoom = contents.getZoomFactor();
      groups.push([{ label: 'Hide this', click: () => actions.pickToHide({ x: params.x / zoom, y: params.y / zoom }) }]);
    }
    const items = groups.filter((group) => group.length).flatMap((group, index) => (index ? [{ type: 'separator' as const }, ...group] : group));
    Menu.buildFromTemplate(items).popup({ window });
  });
}

function downloads(address: string, actions: MenuActions): MenuItemConstructorOptions[] {
  const target = parseYouTubeUrl(address);
  if (!target || target.kind === 'other') return [];
  const { playlistId } = target;
  return [
    ...(target.kind === 'video' ? [{ label: 'Download this video', click: () => actions.look(address) }] : []),
    ...(playlistId && !isEndless(playlistId) ? [{ label: 'Download this playlist', click: () => actions.look(playlistUrl(playlistId)) }] : []),
  ];
}
