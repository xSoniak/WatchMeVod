// SPDX-License-Identifier: GPL-3.0-or-later
// WatchMeVod – proces główny.
'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, clipboard, components, shell, Menu } = require('electron');
const { loadServices, publicService, buildSearchUrl, resolveService, pickServer, serverUrls, normalizeServerUrl } = require('./services');
const { Settings } = require('./settings');
const { JustWatch } = require('./justwatch');
const { Logos } = require('./logos');
const { AdBlock } = require('./adblock');
const { ServiceViews, chromeUserAgent } = require('./views');
const { Extensions, pathFor: extensionsPathFor } = require('./extensions');
const { SyncServer } = require('./sync-server');
const { ContinueStore, Covers, continueSettings } = require('./continue');
const { AccountImport } = require('./continue-import');
const desktopEntry = require('./desktop-entry');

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
let cont;
let contImport;
let covers;
let widevine = { status: 'pending' };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function serviceById(id) {
  const s = services.find((x) => x.id === id);
  if (!s) throw new Error(`Nieznany serwis: ${id}`);
  return resolveService(s, settings.get().serviceUrls);
}

// Czy serwer odpowiada (dowolna odpowiedź HTTP, także 401). Wynik pamiętamy chwilę, żeby kolejne
// kliknięcia nie czekały.
const probeCache = new Map();
async function probe(url) {
  const hit = probeCache.get(url);
  if (hit && Date.now() - hit.at < 20e3) return hit.ok;
  let ok = false;
  try {
    await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(1500) });
    ok = true;
  } catch { /* brak połączenia */ }
  probeCache.set(url, { ok, at: Date.now() });
  return ok;
}

// Serwis z adresem serwera wybranym automatycznie (w domu / poza domem).
async function serviceFor(id) {
  const s = services.find((x) => x.id === id);
  if (!s) throw new Error(`Nieznany serwis: ${id}`);
  return (await pickServer(s, settings.get().serviceUrls, probe)).service;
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
    icon: path.join(__dirname, '..', 'assets', 'logo.png'),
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
    remoteOverlay: () => settings.get().uiMode === 'tv' && settings.get().remoteOverlay,
    onProgress: (sample) => {
      if (continueSettings(settings.get()).history) cont.record(sample);
    },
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
    const allowed = ['myPlatforms', 'region', 'language', 'uiMode', 'logoSource', 'logoCustom', 'pauseOnLeave', 'remoteOverlay', 'continueWatching', 'continuePerService'];
    if ('continuePerService' in (patch || {})) {
      const n = Number(patch.continuePerService);
      if (!(Number.isInteger(n) && n >= 1 && n <= 5)) delete patch.continuePerService;
    }
    const clean = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => allowed.includes(k)));
    const prev = settings.get();
    const out = settings.update(clean);
    if ('continueWatching' in clean) contImport.settingsChanged(prev, out);
    if ('uiMode' in clean) applyMode(clean.uiMode);
    if ('continueWatching' in clean) {
      for (const [id, on] of Object.entries(clean.continueWatching?.accounts || {})) if (on === false) cont.clearAccount(id);
      send('continue', cont.list(out));
    }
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

  ipcMain.handle('svc:open', async (_e, { id, query, url: direct }) => {
    const s = await serviceFor(id);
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
    // Serwer domowy: dane z obu adresów (w domu i poza domem).
    const { local, remote } = s.server ? serverUrls(s, settings.get().serviceUrls) : {};
    const homes = [s.home, local, remote].filter(Boolean);
    if (homes.length) await views.clearData(s, homes);
  });
  ipcMain.handle('svc:set-url', (_e, { id, local, remote }) => {
    const s = serviceById(id);
    if (!s.server) throw new Error('Ten serwis ma stały adres.');
    const out = {};
    for (const [k, v] of Object.entries({ local, remote })) {
      const clean = v ? normalizeServerUrl(v) : '';
      if (v && !clean) return { error: `To nie wygląda na adres serwera: ${v}` };
      out[k] = clean || '';
    }
    settings.update({ serviceUrls: { ...settings.get().serviceUrls, [id]: out } });
    probeCache.clear();
    return out;
  });
  // Który adres odpowiada i którego WatchMeVod teraz użyje.
  ipcMain.handle('svc:server-status', async (_e, id) => {
    const s = serviceById(id);
    if (!s.server) return null;
    probeCache.clear();
    const urls = serverUrls(s, settings.get().serviceUrls);
    const check = async (u) => (u ? { url: u, ok: await probe(u + s.server.probePath) } : null);
    const [local, remote] = await Promise.all([check(urls.local), check(urls.remote)]);
    const { using } = await pickServer(s, settings.get().serviceUrls, probe);
    return { local, remote, using };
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

  ipcMain.handle('continue:list', () => cont.list(settings.get()));
  ipcMain.handle('continue:cover', (_e, url) => covers.get(String(url || '')));
  ipcMain.handle('continue:remove', (_e, key) => {
    cont.remove(String(key));
    return cont.list(settings.get());
  });
  ipcMain.handle('continue:status', () => contImport.status());
  ipcMain.handle('continue:refresh', () => contImport.runAll({ force: true }));
  ipcMain.handle('continue:clear-history', () => {
    cont.clearHistory();
    return cont.list(settings.get());
  });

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
  try {
    desktopEntry.integrate({ assetsDir: path.join(__dirname, '..', 'assets') });
  } catch (e) {
    console.error('Ikona w panelu:', e.message);
  }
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
  logos = new Logos({
    dir: path.join(app.getPath('userData'), 'logos'),
    getSettings: () => settings.get(),
    justwatch,
    services,
    serverOf: async (s) => (s.server ? (await serviceFor(s.id)).serverBase || null : null),
  });
  cont = new ContinueStore({ dir: app.getPath('userData') });
  covers = new Covers({ dir: path.join(app.getPath('userData'), 'covers') });
  cont.onChange(() => send('continue', cont.list(settings.get())));
  contImport = new AccountImport({
    getSession: () => views.prepareSession(),
    store: cont,
    getSettings: () => settings.get(),
    onStatus: () => send('continue', cont.list(settings.get())),
  });
  sync = new SyncServer({
    settings,
    appVersion: app.getVersion(),
    getContinue: () => cont.list(settings.get()),
    onPaired: (d) => send('sync', { paired: d.name, status: sync.status() }),
  });
  settings.onChange((s) => {
    send('settings', s);
    send('continue', cont.list(s));
    views?.updateRemote();
  });
  registerIpc();
  createWindow();
  initWidevine();
  contImport.start();
  if (Object.values(settings.get().adblock).some(Boolean)) adblock.load().catch(() => {});
  if (settings.get().sync.enabled) sync.start().catch(() => settings.update({ sync: { enabled: false } }));
});

app.on('window-all-closed', () => app.quit());
