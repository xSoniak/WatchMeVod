// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (fn) => {
  const h = (_e, v) => fn(v);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('wmv', {
  info: () => invoke('app:info'),
  services: () => invoke('services:list'),
  settings: { get: () => invoke('settings:get'), update: (p) => invoke('settings:update', p) },
  search: (q) => invoke('search', q),
  logos: { get: () => invoke('logos:get'), refresh: () => invoke('logos:refresh') },
  svc: {
    open: (id, query, url) => invoke('svc:open', { id, query, url }),
    show: (id) => invoke('svc:show', id),
    hide: () => invoke('svc:hide'),
    close: (id) => invoke('svc:close', id),
    nav: (a) => invoke('svc:nav', a),
    clear: (id) => invoke('svc:clear', id),
    state: () => invoke('svc:state'),
  },
  sync: {
    status: () => invoke('sync:status'),
    set: (on) => invoke('sync:set', on),
    pair: () => invoke('sync:pair'),
    remove: (id) => invoke('sync:remove', id),
  },
  openExternal: (url) => invoke('open:external', url),
  on: {
    views: on('views'),
    settings: on('settings'),
    widevine: on('widevine'),
    sync: on('sync'),
  },
});
