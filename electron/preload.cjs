'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('siragu', {
  platform: process.platform,
  appVersion: process.env.npm_package_version || '',
  saveFile: (payload) => ipcRenderer.invoke('siragu:save-file', payload),
  print: (html) => ipcRenderer.invoke('siragu:print', html),
  openExternal: (url) => ipcRenderer.invoke('siragu:open-external', url),
  googleSignIn: () => ipcRenderer.invoke('siragu:google-signin'),
  printerStatus: () => ipcRenderer.invoke('siragu:printer-status'),
  updater: {
    check: () => ipcRenderer.invoke('siragu:update-check'),
    download: () => ipcRenderer.invoke('siragu:update-download'),
    install: () => ipcRenderer.invoke('siragu:update-install'),
    onStatus: (callback) => {
      const listener = (_event, status) => callback(status);
      ipcRenderer.on('siragu:update-status', listener);
      return () => ipcRenderer.removeListener('siragu:update-status', listener);
    },
  },
});
