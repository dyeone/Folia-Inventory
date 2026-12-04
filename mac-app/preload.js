// Secure IPC bridge. The renderer can ONLY call these methods — no
// arbitrary Node access — so a hypothetical XSS in the dashboard
// can't escape into the host. Each window.bridge.* call funnels
// through ipcRenderer.invoke and lands at a matching ipcMain.handle
// in main.js.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  start:        () => ipcRenderer.invoke('bridge:start'),
  stop:         () => ipcRenderer.invoke('bridge:stop'),
  restart:      () => ipcRenderer.invoke('bridge:restart'),
  reconnectPhone: () => ipcRenderer.invoke('bridge:reconnect-phone'),
  getState:     () => ipcRenderer.invoke('bridge:get-state'),
  getConfig:    () => ipcRenderer.invoke('bridge:get-config'),
  saveConfig:   (cfg) => ipcRenderer.invoke('bridge:save-config', cfg),
  setRole:      (role) => ipcRenderer.invoke('bridge:set-role', role),

  onLog:   (cb) => ipcRenderer.on('bridge:log',   (_e, line) => cb(line)),
  onState: (cb) => ipcRenderer.on('bridge:state', (_e, state) => cb(state)),
});

contextBridge.exposeInMainWorld('live', {
  setWatch: (on) => ipcRenderer.invoke('live:set-watch', on),
  getWatch: () => ipcRenderer.invoke('live:get-watch'),
  onUpdate: (cb) => ipcRenderer.on('live:update', (_e, snap) => cb(snap)),
});

contextBridge.exposeInMainWorld('printers', {
  list: () => ipcRenderer.invoke('printers:list'),
  test: (printer) => ipcRenderer.invoke('printers:test', printer),
  getStatus: () => ipcRenderer.invoke('printers:get-status'),
  onStatus: (cb) => ipcRenderer.on('printers:status', (_e, s) => cb(s)),
});

contextBridge.exposeInMainWorld('packing', {
  getStatus: () => ipcRenderer.invoke('packing:get-status'),
  onStatus: (cb) => ipcRenderer.on('packing:status', (_e, s) => cb(s)),
});

contextBridge.exposeInMainWorld('showMonitor', {
  getStatus: () => ipcRenderer.invoke('show:get-status'),
  onStatus: (cb) => ipcRenderer.on('show:status', (_e, s) => cb(s)),
});

contextBridge.exposeInMainWorld('desktopWidget', {
  toggle: () => ipcRenderer.invoke('widget:toggle'),
  hide:   () => ipcRenderer.invoke('widget:hide'),
  get:    () => ipcRenderer.invoke('widget:get'),
  onState: (cb) => ipcRenderer.on('widget:state', (_e, s) => cb(s)),
});

contextBridge.exposeInMainWorld('chromeExt', {
  getStatus: () => ipcRenderer.invoke('extension:get-status'),
  install:   () => ipcRenderer.invoke('extension:install'),
  reveal:    () => ipcRenderer.invoke('extension:reveal'),
  copyPath:  () => ipcRenderer.invoke('extension:copy-path'),
});

contextBridge.exposeInMainWorld('app', {
  openBridgeFolder: () => ipcRenderer.invoke('app:open-bridge-folder'),
  openLogFile:      () => ipcRenderer.invoke('app:open-log-file'),

  getVersion:       () => ipcRenderer.invoke('app:get-version'),
  checkForUpdates:  () => ipcRenderer.invoke('app:check-for-updates'),
  downloadUpdate:   (url) => ipcRenderer.invoke('app:download-update', url),
  installUpdate:    (url) => ipcRenderer.invoke('app:install-update', url),
  onUpdateStatus:   (cb) => ipcRenderer.on('app:update-status', (_e, s) => cb(s)),
  onUpdateProgress: (cb) => ipcRenderer.on('app:update-progress', (_e, p) => cb(p)),
});
