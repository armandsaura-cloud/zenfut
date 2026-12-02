const { contextBridge, ipcRenderer } = require('electron');

/** Subscribe helper that never leaks ipcRenderer itself into the page. */
function subscribe(channel, cb, map) {
  const listener = (_e, value) => cb(map(value));
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('zenfut', {
  minimize: () => ipcRenderer.send('win:minimize'),
  toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
  close: () => ipcRenderer.send('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
  onMaximizedChange: (cb) => subscribe('win:maximized', cb, Boolean),
  onZoomChange: (cb) => subscribe('zoom:changed', cb, Number),
  onShotNavigate: (cb) => subscribe('shot:navigate', cb, String),
  appVersion: () => ipcRenderer.invoke('app:version'),
  userData: {
    load: () => ipcRenderer.invoke('userData:load'),
    save: (partial) => ipcRenderer.invoke('userData:save', partial),
  },
  fatalCache: {
    load: () => ipcRenderer.invoke('fatalCache:load'),
    save: (key, file) => ipcRenderer.invoke('fatalCache:save', key, file),
  },
  sync: {
    getCode: () => ipcRenderer.invoke('sync:get-code'),
    setCode: (code) => ipcRenderer.invoke('sync:set-code', code),
    request: (method, doc) => ipcRenderer.invoke('sync:request', method === 'PUT' ? 'PUT' : 'GET', doc),
  },
  squads: {
    put: (part, payload) => ipcRenderer.invoke('squads:put', part, payload),
  },
  updates: {
    status: () => ipcRenderer.invoke('update:status'),
    run: () => ipcRenderer.invoke('update:run'),
    rollback: () => ipcRenderer.invoke('update:rollback'),
    onChange: (cb) => subscribe('update:changed', cb, (v) => v),
    getSchedule: () => ipcRenderer.invoke('update:get-schedule'),
    setSchedule: (enabled) => ipcRenderer.invoke('update:set-schedule', Boolean(enabled)),
  },
});
