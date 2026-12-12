// SPDX-License-Identifier: GPL-3.0-or-later
// WatchMeVod – proces główny.
'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, clipboard, components, shell, Menu } = require('electron');
const { loadServices, publicService, buildSearchUrl, resolveService, normalizeServerUrl } = require('./services');
const { Settings } = require('./settings');
const { JustWatch } = require('./justwatch');
const { Logos } = require('./logos');
const { AdBlock } = require('./adblock');
const { ServiceViews, chromeUserAgent } = require('./views');
const { Extensions, pathFor: extensionsPathFor } = require('./extensions');
const { SyncServer } = require('./sync-server');

app.setName('WatchMeVod');
// Wayland/X11 wybierane automatycznie; skróty multimedialne działają też w tle.
app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
// Film wybrany w WatchMeVod (także pilotem w trybie TV) ma ruszyć bez dodatkowego kliknięcia w stronę.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) app.quit();

let win;
let views;
let settings;
let sync;
let services;
let justwatch;
let logos;
let adblock;
let extensions;
let widevine = { status: 'pending' };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function serviceById(id) {
  const s = services.find((x) => x.id === id);
  if (!s) throw new Error(`Nieznany serwis: ${id}`);
  return resolveService(s, settings.get().serviceUrls);
}

function applyMode(mode) {
  if (!win) return;
  win.setFullScreen(mode === 'tv');
  win.setMenuBarVisibility(false);
  views?.layout();
}

async function initWidevine() {
  // castLabs Electron pobiera moduł Widevine przy pierwszym uruchomieniu (Component Updater).
  try {
    if (!components) throw new Error('To nie jest build castLabs – brak Widevine.');
    await components.whenReady();
    const st = components.status();
    widevine = { status: 'ready', components: st };
  } catch (e) {
    widevine = { status: 'error', message: e.message || String(e) };
  }
  send('widevine', widevine);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#0d0f14',
    title: 'WatchMeVod',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      // Preload okna głównego wstrzykuje pasek dodatków (<browser-action-list>) z node_modules,
      // więc nie może działać w sandboksie. Okno ładuje wyłącznie lokalne pliki programu,
      // izolacja kontekstu zostaje włączona. Strony serwisów zawsze działają w sandboksie.
      sandbox: false,
      nodeIntegration: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  views = new ServiceViews({
    win,
    getMode: () => settings.get().uiMode,
    onState: (st) => send('views', st),
    pauseOnLeave: () => settings.get().pauseOnLeave,
    hooks: {
      prepare: async (ses) => {
        adblock.install(ses);
        extensions = new Extensions({ session: ses, win, extensionsPath: extensionsPathFor(app.getPath('userData')), userAgent: chromeUserAgent() });
        await extensions.init().catch((e) => console.error('Dodatki:', e));
        // Listy filtrów w tle – na nie czeka dopiero otwarcie serwisu z blokadą (beforeOpen).
        if (Object.values(settings.get().adblock).some(Boolean)) {
          adblock.load().then(() => adblock.setNetwork(true), () => {});
        }
      },
      beforeOpen: async (id) => {
        if (!settings.get().adblock[id]) return;
        // Pierwsze pobranie list może potrwać – nie czekamy w nieskończoność.
        await Promise.race([adblock.load().catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
        adblock.setNetwork(true);
      },
      created: (wc) => extensions?.addTab(wc),
      shown: (wc) => extensions?.selectTab(wc),
      closed: (wc) => extensions?.removeTab(wc),
      contextMenu: (wc, params) => showContextMenu(wc, params),
    },
  });
  // Interfejs po przygotowaniu sesji serwisów (pasek dodatków potrzebuje gotowej obsługi dodatków).
  views.prepareSession().finally(() => win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html')));
  win.once('ready-to-show', () => applyMode(settings.get().uiMode));
  win.on('leave-full-screen', () => {
    // F11/Esc w trybie TV kończy pełny ekran – traktujemy to jako przejście do trybu desktop.
    if (settings.get().uiMode === 'tv' && !views.views.get(views.activeId)?.htmlFullscreen) {
      settings.update({ uiMode: 'desktop' });
    }
  });
}

// Menu pod prawym przyciskiem w serwisie: edycja, nawigacja i pozycje dodatków (np. Bitwarden → Autouzupełnij).
function showContextMenu(wc, params) {
  const items = [];
  if (params.isEditable) {
    items.push({ role: 'cut', label: 'Wytnij' }, { role: 'copy', label: 'Kopiuj' }, { role: 'paste', label: 'Wklej' });
  } else if (params.selectionText) {
    items.push({ role: 'copy', label: 'Kopiuj' });
  }
  if (items.length) items.push({ type: 'separator' });
  const h = wc.navigationHistory;
  items.push(
    { label: 'Wstecz', enabled: h.canGoBack(), click: () => h.goBack() },
    { label: 'Dalej', enabled: h.canGoForward(), click: () => h.goForward() },
    { label: 'Odśwież', click: () => wc.reload() },
    { label: 'Wróć do WatchMeVod', click: () => views.hide() },
  );
  const ext = extensions ? extensions.contextMenuItems(wc, params) : [];
  if (ext.length) items.push({ type: 'separator' }, ...ext);
  Menu.buildFromTemplate(items).popup({ window: win });
}

function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    widevine,
  }));
  ipcMain.handle('services:list', () => services.map(publicService));
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:update', (_e, patch) => {
    const allowed = ['myPlatforms', 'region', 'language', 'uiMode', 'logoSource', 'logoCustom', 'pauseOnLeave'];
    const clean = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)));
    const out = settings.update(clean);
    if ('uiMode' in clean) applyMode(clean.uiMode);
    return out;
  });

  ipcMain.handle('adblock:status', () => adblock.status());
  ipcMain.handle('adblock:set', async (_e, { id, on }) => {
    serviceById(id);
    settings.update({ adblock: { ...settings.get().adblock, [id]: !!on } });
    if (on) await adblock.load().catch(() => {});
    adblock.setNetwork(Object.values(settings.get().adblock).some(Boolean));
    if (views.views.has(id)) views.reload(id);
    return adblock.status();
  });
  ipcMain.handle('adblock:refresh', async () => {
    await adblock.load({ force: true }).catch(() => {});
    return adblock.status();
  });
  ipcMain.handle('logos:get', () => logos.all());
  ipcMain.handle('logos:refresh', () => {
    logos.clearCache();
    return logos.all();
  });
  ipcMain.handle('search', (_e, q) => justwatch.search(q).then(
    (items) => ({ items }),
    (err) => ({ error: err.message, code: err.code || 'ERR' }),
  ));

  ipcMain.handle('svc:open', (_e, { id, query, url: direct }) => {
    const s = serviceById(id);
    if (!s.home) return { needsUrl: true };
    let url = null;
    let copied = false;
    if (direct && /^https:\/\//i.test(direct)) {
      url = direct; // bezpośredni link do filmu z JustWatch
    } else if (query) {
      url = buildSearchUrl(s, query);
      if (!url) {
        clipboard.writeText(query);
        copied = true;
      }
    }
    views.open(s, url);
    return { copied };
  });
  ipcMain.handle('svc:show', (_e, id) => views.show(id));
  ipcMain.handle('svc:hide', () => views.hide());
  ipcMain.handle('svc:close', (_e, id) => views.close(id));
  ipcMain.handle('svc:nav', (_e, action) => views.nav(action));
  ipcMain.handle('svc:clear', async (_e, id) => {
    const s = serviceById(id);
    if (s.home) await views.clearData(s);
  });
  ipcMain.handle('svc:set-url', (_e, { id, url }) => {
    const s = serviceById(id);
    if (!s.needsUrl) throw new Error('Ten serwis ma stały adres.');
    const clean = url ? normalizeServerUrl(url) : '';
    if (url && !clean) return { error: 'To nie wygląda na adres serwera (np. http://192.168.1.10:8096).' };
    settings.update({ serviceUrls: { ...settings.get().serviceUrls, [id]: clean || '' } });
    return { url: clean || '' };
  });

  ipcMain.handle('ext:list', async () => {
    await views.prepareSession();
    return extensions.list();
  });
  ipcMain.handle('ext:store', async () => {
    await views.prepareSession();
    await extensions.openStore();
  });
  ipcMain.handle('ext:install', async (_e, idOrUrl) => {
    await views.prepareSession();
    try {
      return { list: await extensions.install(idOrUrl) };
    } catch (e) {
      return { error: e.message, list: extensions.list() };
    }
  });
  ipcMain.handle('ext:open', async (_e, { id, kind }) => {
    await views.prepareSession();
    try {
      await extensions.openPage(String(id), kind === 'options' ? 'options' : 'popup');
      return {};
    } catch (e) {
      return { error: e.message };
    }
  });
  ipcMain.handle('ext:remove', async (_e, id) => {
    await views.prepareSession();
    return extensions.remove(String(id));
  });
  ipcMain.handle('svc:state', () => views.emitState());
  ipcMain.handle('svc:media', (_e, { id, action }) => views.mediaControl(id, action));

  ipcMain.handle('sync:status', () => sync.status());
  ipcMain.handle('sync:set', async (_e, enabled) => {
    settings.update({ sync: { enabled: !!enabled } });
    try {
      if (enabled) {
        await sync.start();
        sync.newPairingCode();
      } else await sync.stop();
      return { status: sync.status() };
    } catch (e) {
      settings.update({ sync: { enabled: false } });
      return { status: sync.status(), error: e.message };
    }
  });
  ipcMain.handle('sync:pair', () => sync.newPairingCode());
  ipcMain.handle('sync:remove', (_e, id) => {
    sync.removeDevice(id);
    return sync.status();
  });
  ipcMain.handle('open:external', (_e, url) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
  });
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.whenReady().then(async () => {
  services = loadServices();
  settings = new Settings(app.getPath('userData'));
  justwatch = new JustWatch({ getSettings: () => settings.get(), services });
  adblock = new AdBlock({
    dir: app.getPath('userData'),
    isEnabledFor: (wc) => {
      const id = views?.serviceOf(wc);
      return !!(id && settings.get().adblock[id]);
    },
  });
  logos = new Logos({ dir: path.join(app.getPath('userData'), 'logos'), getSettings: () => settings.get(), justwatch, services });
  sync = new SyncServer({
    settings,
    appVersion: app.getVersion(),
    onPaired: (d) => send('sync', { paired: d.name, status: sync.status() }),
  });
  settings.onChange((s) => send('settings', s));
  registerIpc();
  createWindow();
  initWidevine();
  if (Object.values(settings.get().adblock).some(Boolean)) adblock.load().catch(() => {});
  if (settings.get().sync.enabled) sync.start().catch(() => settings.update({ sync: { enabled: false } }));
});

app.on('window-all-closed', () => app.quit());
