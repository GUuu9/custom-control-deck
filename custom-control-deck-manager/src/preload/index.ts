import { contextBridge, ipcRenderer } from 'electron';
import { ipcRoutes } from '../shared/ipcRoutes.manifest.ts';
import type { DesktopApi } from '../shared/ipc.contract.ts';
const api: DesktopApi = Object.freeze(Object.fromEntries(ipcRoutes.map(route => [route.method, (...args: unknown[]) => ipcRenderer.invoke(route.channel, ...args)])));
contextBridge.exposeInMainWorld('desktopApi', api);
