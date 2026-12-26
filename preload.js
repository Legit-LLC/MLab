const { contextBridge, ipcRenderer: r } = require('electron');
contextBridge.exposeInMainWorld('mlab', {
  save: list => r.invoke('save', list),
  remove: list => r.invoke('remove', list),
  fetch: u => r.invoke('fetch', u),
  log: m => r.invoke('log', m),
  errors: () => r.invoke('errors'),
  status: () => r.invoke('status'),
  online: on => r.invoke('online', on),
  autosave: json => r.invoke('autosave', json),
  locate: () => r.invoke('locate'),
  offer: list => r.invoke('offer', list),
  exportPack: p => r.invoke('export', p),
  tile: k => r.invoke('tile', k),
  sync: () => r.invoke('sync'),
  onDigs: fn => r.on('digs', (_e, list) => fn(list)),
  gif: (frames, w, h) => r.invoke('gif', frames, w, h)
});
