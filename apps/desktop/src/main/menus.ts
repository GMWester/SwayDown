// The application menu. Windows and Linux never show it, but its shortcuts work everywhere.

import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { AppActions } from '../shared/contract.ts';

export function setApplicationMenu(actions: Pick<AppActions, 'back' | 'forward' | 'reload'>): void {
  const mac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' } as const] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Back', accelerator: mac ? 'Cmd+[' : 'Alt+Left', click: () => actions.back() },
        { label: 'Forward', accelerator: mac ? 'Cmd+]' : 'Alt+Right', click: () => actions.forward() },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => actions.reload() },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
