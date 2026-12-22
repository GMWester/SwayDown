// The one opening between SwayDown's own pages and the app.

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('sway', {
  do: (name: string, ...values: unknown[]) => ipcRenderer.invoke('sway:do', name, ...values),
  state: () => ipcRenderer.invoke('sway:state'),
  onState: (listener: (state: unknown) => void) => {
    ipcRenderer.on('sway:state', (_event, state) => listener(state));
  },
});
