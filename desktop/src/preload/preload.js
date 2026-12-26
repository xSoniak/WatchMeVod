// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const { injectBrowserAction } = require('electron-chrome-extensions/browser-action');

// Element <browser-action-list> (ikony dodatków Chrome) tylko w naszym lokalnym interfejsie.
if (location.protocol === 'file:') injectBrowserAction();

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
  sites: {
    add: (name, url) => invoke('sites:add', { name, url }),
    update: (id, name, url) => invoke('sites:update', { id, name, url }),
    remove: (id) => invoke('sites:remove', id),
  },
  search: (q) => invoke('search', q),
  searchLibrary: (q) => invoke('search:library', q),
  episodes: (imdbId, jwId) => invoke('episodes:get', { imdbId, jwId }),
  tonightOptions: () => invoke('tonight:options'),
  tonightDraw: (filter) => invoke('tonight:draw', { filter }),
  tonightPair: (a, b, filter, seeds) => invoke('tonight:pair', { a, b, filter, seeds }),
  logos: { get: () => invoke('logos:get'), refresh: () => invoke('logos:refresh') },
  adblock: {
    status: () => invoke('adblock:status'),
    set: (id, on) => invoke('adblock:set', { id, on }),
    refresh: () => invoke('adblock:refresh'),
  },
  svc: {
    open: (id, query, url) => invoke('svc:open', { id, query, url }),
    show: (id) => invoke('svc:show', id),
    hide: () => invoke('svc:hide'),
    close: (id) => invoke('svc:close', id),
    nav: (a) => invoke('svc:nav', a),
    clear: (id) => invoke('svc:clear', id),
    state: () => invoke('svc:state'),
    media: (id, action) => invoke('svc:media', { id, action }),
    setUrl: (id, local, remote) => invoke('svc:set-url', { id, local, remote }),
    serverStatus: (id) => invoke('svc:server-status', id),
  },
  sync: {
    status: () => invoke('sync:status'),
    set: (on) => invoke('sync:set', on),
    pair: () => invoke('sync:pair'),
    remove: (id) => invoke('sync:remove', id),
  },
  cloud: {
    status: () => invoke('cloud:status'),
    probe: (address) => invoke('cloud:probe', { address }),
    login: (address, username, password) => invoke('cloud:login', { address, username, password }),
    logout: () => invoke('cloud:logout'),
    sync: () => invoke('cloud:sync'),
    setUrls: (text) => invoke('cloud:urls', { text }),
    setSessions: (on) => invoke('cloud:sessions', { on }),
    linkCheck: (code) => invoke('cloud:link-check', { code }),
    linkApprove: (code) => invoke('cloud:link-approve', { code }),
    panel: (url) => invoke('cloud:panel', url),
  },
  update: {
    check: () => invoke('update:check'),
    install: () => invoke('update:install'),
  },
  ext: {
    list: () => invoke('ext:list'),
    store: () => invoke('ext:store'),
    install: (idOrUrl) => invoke('ext:install', idOrUrl),
    remove: (id) => invoke('ext:remove', id),
    open: (id, kind) => invoke('ext:open', { id, kind }),
  },
  cont: {
    list: () => invoke('continue:list'),
    cover: (url) => invoke('continue:cover', url),
    remove: (key) => invoke('continue:remove', key),
    clearHistory: () => invoke('continue:clear-history'),
    refresh: () => invoke('continue:refresh'),
    status: () => invoke('continue:status'),
  },
  openExternal: (url) => invoke('open:external', url),
  on: {
    views: on('views'),
    settings: on('settings'),
    services: on('services'),
    widevine: on('widevine'),
    sync: on('sync'),
    cloud: on('cloud'),
    update: on('update'),
    continue: on('continue'),
  },
});
