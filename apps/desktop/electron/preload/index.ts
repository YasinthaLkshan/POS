import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopBridge } from '@agripos/shared';
const bridge: DesktopBridge = {
  checkRelease: () => ipcRenderer.invoke('release:check'),
  downloadRelease: (version) => ipcRenderer.invoke('release:download', version),
  uploadShopLogo: () => ipcRenderer.invoke('shop:logo'),
  printTest: (options) => ipcRenderer.invoke('printer:test', options),
  uploadProductImage: (productId) => ipcRenderer.invoke('product:image', productId),
  printReport: (options) => ipcRenderer.invoke('printer:report', options),
  offlineStatus: () => ipcRenderer.invoke('offline:status'),
  setWorkOffline: (enabled) => ipcRenderer.invoke('offline:mode', enabled),
  prepareOffline: (pin) => ipcRenderer.invoke('offline:prepare', pin),
  unlockOffline: (pin) => ipcRenderer.invoke('offline:unlock', pin),
  syncNow: () => ipcRenderer.invoke('offline:sync'),
  pendingSales: () => ipcRenderer.invoke('checkout:pending'),
  info: async () => ({
    ...(await ipcRenderer.invoke('app:info')),
    contextIsolated: process.contextIsolated,
    sandboxed: process.sandboxed,
  }),
  configure: (input) => ipcRenderer.invoke('connection:configure', input),
  backupStatus: () => ipcRenderer.invoke('backup:status'),
  backupNow: () => ipcRenderer.invoke('backup:run'),
  login: (input) => ipcRenderer.invoke('auth:login', input),
  logout: () => ipcRenderer.invoke('auth:logout'),
  changePassword: (input) => ipcRenderer.invoke('auth:password', input),
  request: (input) => ipcRenderer.invoke('api:request', input),
  printers: () => ipcRenderer.invoke('printer:list'),
  printReceipt: (options) => ipcRenderer.invoke('printer:receipt', options),
  printPaymentReceipt: (options) => ipcRenderer.invoke('printer:payment', options),
  printDocument: (options) => ipcRenderer.invoke('printer:document', options),
};
contextBridge.exposeInMainWorld('desktop', Object.freeze(bridge));
