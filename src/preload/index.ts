/**
 * Preload script: the ONLY bridge between the web UI and the main process.
 *
 * It runs in an isolated, sandboxed context and exposes exactly two
 * functions on window.underune - invoke(method, ...args) and on(event, cb).
 * The UI never gets direct access to Node.js, the file system or ipcRenderer.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { IPC_EVENT_CHANNEL, IPC_INVOKE_CHANNEL, type UnderuneBridge } from '@shared/ipc';

const bridge: UnderuneBridge = {
  invoke: (method, ...args) => ipcRenderer.invoke(IPC_INVOKE_CHANNEL, method, args),
  on: (event, listener) => {
    const wrapped = (_e: Electron.IpcRendererEvent, name: string, payload: unknown) => {
      if (name === event) (listener as (p: unknown) => void)(payload);
    };
    ipcRenderer.on(IPC_EVENT_CHANNEL, wrapped);
    return () => ipcRenderer.removeListener(IPC_EVENT_CHANNEL, wrapped);
  },
  platform: process.platform
};

contextBridge.exposeInMainWorld('underune', bridge);
/* Made by Crumbs + 21kid */
