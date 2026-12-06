// Narrow bridge between the sandboxed page and the main process. No Node APIs reach the page.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('launcher', {
  getCatalog: () => ipcRenderer.invoke('catalog:get'),
  openConfig: () => ipcRenderer.invoke('config:open'),
  launchSkill: (args: unknown) => ipcRenderer.invoke('skill:launch', args),
  copyPrompt: (args: unknown) => ipcRenderer.invoke('skill:copy', args),
  reportReady: () => ipcRenderer.send('ui:ready'),
});
