// SPDX-License-Identifier: GPL-3.0-or-later
// WatchMeVod – proces główny.
'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow, ipcMain, clipboard, components, shell, Menu, safeStorage } = require('electron');
const { loadServices, publicService, buildSearchUrl, resolveService, pickServer, serverUrls, normalizeServerUrl } = require('./services');
const { Settings } = require('./settings');
const { JustWatch, tonight } = require('./justwatch');
const { Episodes } = require('./episodes');
const { Logos } = require('./logos');
const { Library } = require('./library');
const { AdBlock } = require('./adblock');
const { ServiceViews, chromeUserAgent, baseDomain } = require('./views');
const { Extensions, pathFor: extensionsPathFor } = require('./extensions');
const { SyncServer } = require('./sync-server');
const { CloudSync, EXTRA_COOKIE_DOMAINS } = require('./cloud-sync');
const { Updater, relaunchAfterExit } = require('./updater');
const { ContinueStore, Covers, continueSettings } = require('./continue');
const { AccountImport } = require('./continue-import');
const desktopEntry = require('./desktop-entry');
const { makeSite, cleanSites, siteService } = require('./sites');
const I18n = require('../i18n/i18n');
const { t } = I18n;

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
let cloud;
let updater;
let services;
let justwatch;
let episodes;
let logos;
let library;
let adblock;
let extensions;
let cont;
let contImport;
let covers;
let widevine = { status: 'pending' };

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

// Serwisy z services.json + własne strony użytkownika (kafelek „+”).
function allServices() {
  return [...services, ...cleanSites(settings.get().customSites).map(siteService)];
}

function serviceById(id) {
  const s = allServices().find((x) => x.id === id);
  if (!s) throw new Error(`Unknown service: ${id}`);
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
  const s = allServices().find((x) => x.id === id);
  if (!s) throw new Error(`Unknown service: ${id}`);
  return (await pickServer(s, settings.get().serviceUrls, probe)).service;
}

// Język interfejsu: ustawienie „system” idzie za językiem systemu (polski albo angielski).
function applyLang() {
  const sys = (app.getPreferredSystemLanguages?.() || [])[0] || app.getLocale();
  I18n.setLang(I18n.resolve(settings.get().uiLanguage, sys));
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
    items.push({ role: 'cut', label: t('Cut') }, { role: 'copy', label: t('Copy') }, { role: 'paste', label: t('Paste') });
  } else if (params.selectionText) {
    items.push({ role: 'copy', label: t('Copy') });
  }
  if (items.length) items.push({ type: 'separator' });
  const h = wc.navigationHistory;
  items.push(
    { label: t('Back'), enabled: h.canGoBack(), click: () => h.goBack() },
    { label: t('Forward'), enabled: h.canGoForward(), click: () => h.goForward() },
    { label: t('Reload'), click: () => wc.reload() },
    { label: t('Back to WatchMeVod'), click: () => views.hide() },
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
  ipcMain.handle('services:list', () => allServices().map(publicService));
  // Własne strony: dodanie, zmiana nazwy/adresu, usunięcie (razem z jej danymi logowania na tym komputerze).
  ipcMain.handle('sites:add', (_e, { name, url }) => {
    const list = cleanSites(settings.get().customSites);
    const { site, error } = makeSite({ name, url }, list);
    if (error) return { error };
    settings.update({ customSites: [...list, site] });
    logos.forget?.(site.id);
    return { site };
  });
  ipcMain.handle('sites:update', (_e, { id, name, url }) => {
    const list = cleanSites(settings.get().customSites);
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) return { error: 'not_found' };
    const { site, error } = makeSite({ name, url }, list.filter((x) => x.id !== id));
    if (error) return { error };
    const changedUrl = site.url !== list[i].url;
    list[i] = { ...list[i], name: site.name, url: site.url, color: changedUrl ? site.color : list[i].color, at: Date.now() };
    if (changedUrl) delete list[i].icon; // ikona starej strony – nowa zostanie znaleziona od nowa
    settings.update({ customSites: list });
    if (changedUrl) {
      logos.forget?.(id);
      if (views.views.has(id)) views.close(id);
    }
    return { site: list[i] };
  });
  ipcMain.handle('sites:remove', async (_e, id) => {
    const list = cleanSites(settings.get().customSites);
    const site = list.find((x) => x.id === id);
    if (!site) return { error: 'not_found' };
    if (views.views.has(id)) views.close(id);
    // Dane logowania usuwamy tylko wtedy, gdy żaden inny serwis nie korzysta z tej samej domeny.
    const base = baseDomain(site.url);
    const shared = allServices().some((x) => x.id !== id && x.home && /^https?:/.test(x.home) && baseDomain(x.home) === base);
    if (!shared) await views.clearData(siteService(site), [site.url]).catch(() => {});
    cloud?.forgetSession(id);
    settings.update({
      customSites: list.filter((x) => x.id !== id),
      myPlatforms: settings.get().myPlatforms.filter((x) => x !== id),
    });
    return { ok: true };
  });
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:update', (_e, patch) => {
    const allowed = ['myPlatforms', 'region', 'language', 'uiLanguage', 'uiMode', 'logoSource', 'logoCustom', 'pauseOnLeave', 'remoteOverlay', 'continueWatching', 'continuePerService', 'searchLibrary'];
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

  const adblockStatus = () => ({
    ...adblock.status(),
    active: Object.entries(settings.get().adblock || {}).filter(([, on]) => on).map(([id]) => id),
  });
  ipcMain.handle('adblock:status', adblockStatus);
  ipcMain.handle('adblock:set', async (_e, { id, on }) => {
    serviceById(id);
    settings.update({ adblock: { ...settings.get().adblock, [id]: !!on } });
    if (on) await adblock.load().catch(() => {});
    adblock.setNetwork(Object.values(settings.get().adblock).some(Boolean));
    if (views.views.has(id)) views.reload(id);
    return adblockStatus();
  });
  ipcMain.handle('adblock:refresh', async () => {
    await adblock.load({ force: true }).catch(() => {});
    return adblockStatus();
  });
  ipcMain.handle('logos:get', () => logos.all());
  ipcMain.handle('logos:refresh', () => {
    logos.clearCache();
    return logos.all();
  });
  ipcMain.handle('search', (_e, q) => justwatch.search(q).then(
    (items) => ({ items }),
    (err) => ({ error: err.key ? t(err.key, err.vars) : err.message, code: err.code || 'ERR' }),
  ));
  ipcMain.handle('episodes:get', (_e, arg) => episodes.get(arg).then(
    (data) => ({ data }),
    (err) => ({ error: t(err.message) }),
  ));

  // „Na wieczór”: losowanie i „dla dwojga” – tylko z moich platform (Ustawienia → Moje platformy).
  const tonightSeen = new Set();
  const tonightCall = (fn) => async (_e, arg) => {
    const mine = new Set(settings.get().myPlatforms || []);
    const packages = [...new Set(allServices().filter((x) => mine.has(x.id)).flatMap((x) => x.justwatch || []))];
    if (!packages.length) return { error: t('Tick your platforms in Settings first – the draw only uses those.'), code: 'NO_PLATFORMS' };
    try {
      return { cards: await justwatch.localizeCards(await fn(tonight.normalizeFilter(arg?.filter), packages, mine, arg || {})) };
    } catch (err) {
      return { error: err.key ? t(err.key, err.vars) : err.message, code: err.code || 'ERR' };
    }
  };
  ipcMain.handle('tonight:options', () => ({ genres: tonight.GENRES, types: tonight.TYPES, years: tonight.YEARS, lengths: tonight.LENGTHS }));
  // Dla dwojga: już pokazane propozycje osobno dla każdej pary tytułów i kryteriów („Pokaż inne propozycje”).
  const pairSeen = new Map();
  ipcMain.handle('tonight:draw', tonightCall(async (f, packages, mine) => {
    const n = tonight.DEFAULT_COUNT;
    return tonight.drawTiered((q) => justwatch.discover(f, packages, q, Math.max(40, n * 4)), f, mine, n, tonightSeen);
  }));
  ipcMain.handle('tonight:pair', tonightCall(async (f, packages, mine, { a, b, seeds }) => {
    if (!a || !b) return [];
    // Wpisane tytuły (nazwy i gatunki) – żeby nie proponować kolejnych części tych samych serii.
    const seed = (x) => ({
      title: String(x?.title || '').slice(0, 200),
      originalTitle: String(x?.originalTitle || '').slice(0, 200),
      genres: Array.isArray(x?.genres) ? x.genres.filter((g) => typeof g === 'string').slice(0, 20) : [],
    });
    const key = [String(a), String(b)].sort().join('|') + '|' + JSON.stringify(f);
    if (!pairSeen.has(key)) pairSeen.set(key, new Set());
    while (pairSeen.size > 50) pairSeen.delete(pairSeen.keys().next().value);
    return tonight.pairTiered((id, q) => justwatch.similar(id, f, packages, q), String(a), String(b), f, mine,
      tonight.DEFAULT_COUNT, (Array.isArray(seeds) ? seeds : []).slice(0, 2).map(seed), pairSeen.get(key));
  }));

  ipcMain.handle('search:library', (_e, q) => library.search(q).catch(() => ({ items: [], errors: [], sources: [] })));
  ipcMain.handle('svc:open', async (_e, { id, query, url: direct }) => {
    const s = await serviceFor(id);
    if (!s.home) return { needsUrl: true };
    let url = null;
    let copied = false;
    // Pozycja z biblioteki Plex/Jellyfin: adres na serwerze użytkownika (może być http w sieci domowej).
    const onServer = direct && s.serverBase && String(direct).startsWith(s.serverBase + '/');
    if (direct && (onServer || /^https:\/\//i.test(direct))) {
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
    // Serwer domowy: dane z obu adresów (w domu i poza domem); YouTube: też google.com; Plex: też app.plex.tv.
    const { local, remote } = s.server ? serverUrls(s, settings.get().serviceUrls) : {};
    const extra = (EXTRA_COOKIE_DOMAINS[id] || []).map((d) => `https://${d}`);
    if (id === 'plex') extra.push('https://app.plex.tv');
    const homes = [...new Set([s.home, local, remote, ...extra].filter(Boolean))];
    if (homes.length) await views.clearData(s, homes);
    cloud?.forgetSession(id);
  });
  ipcMain.handle('svc:set-url', (_e, { id, local, remote }) => {
    const s = serviceById(id);
    if (!s.server) throw new Error('This service has a fixed address.');
    const out = {};
    for (const [k, v] of Object.entries({ local, remote })) {
      const clean = v ? normalizeServerUrl(v) : '';
      if (v && !clean) return { error: t('That doesn’t look like a server address: {v}', { v }) };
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
      return { error: t(e.message), list: extensions.list() };
    }
  });
  ipcMain.handle('ext:open', async (_e, { id, kind }) => {
    await views.prepareSession();
    try {
      await extensions.openPage(String(id), kind === 'options' ? 'options' : 'popup');
      return {};
    } catch (e) {
      return { error: t(e.message) };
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
  // Serwer WatchMeVod Sync (protokół 2). Błędy wracają jako { error: kod }.
  const cloudCall = (fn) => async (_e, arg) => {
    try {
      return await fn(arg || {});
    } catch (e) {
      return { ...cloud.status(), error: e.code || e.message };
    }
  };
  ipcMain.handle('cloud:status', () => cloud.status());
  ipcMain.handle('cloud:probe', cloudCall(({ address }) => cloud.probe(address)));
  ipcMain.handle('cloud:login', cloudCall(({ address, username, password }) => cloud.login(address, username, password)));
  ipcMain.handle('cloud:logout', cloudCall(() => cloud.logout()));
  ipcMain.handle('cloud:sync', cloudCall(() => cloud.syncNow()));
  ipcMain.handle('cloud:urls', cloudCall(({ text }) => cloud.setUrls(text)));
  ipcMain.handle('cloud:sessions', cloudCall(({ on }) => cloud.setSessions(on)));
  ipcMain.handle('cloud:link-check', cloudCall(({ code }) => cloud.checkLink(code)));
  ipcMain.handle('cloud:link-approve', cloudCall(({ code }) => cloud.approveLink(code)));
  ipcMain.handle('update:check', cloudCall(() => updater.check().then(({ info, ...r }) => r)));
  ipcMain.handle('update:install', cloudCall(() => updater.install().then(({ info, ...r }) => r)));
  ipcMain.handle('cloud:panel', (_e, url) => {
    const u = String(url || cloud.status().usingUrl || cloud.status().urls[0] || '');
    if (/^https?:\/\/[^\s]+$/i.test(u)) shell.openExternal(u);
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
  applyLang();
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
    services: () => allServices(),
    serverOf: async (s) => (s.server ? (await serviceFor(s.id)).serverBase || null : null),
    // Znaleziona ikona własnej strony trafia do jej rekordu – telefon, TV i panel www nie muszą jej szukać.
    onSiteIcon: (id, icon) => {
      const list = cleanSites(settings.get().customSites);
      const site = list.find((x) => x.id === id);
      if (!site || site.icon === icon) return;
      site.icon = icon;
      site.at = Date.now();
      settings.update({ customSites: list });
    },
  });
  library = new Library({
    // Tylko serwery z adresem w Ustawieniach (Plex bez adresu = app.plex.tv, bez własnej biblioteki).
    servers: async () => {
      const urls = settings.get().serviceUrls || {};
      const list = await Promise.all(allServices().filter((x) => x.server && urls[x.id]).map((x) => serviceFor(x.id).catch(() => null)));
      return list.filter((x) => x && x.serverBase).map((x) => ({ id: x.id, name: x.name, base: x.serverBase }));
    },
    readStorage: storageReader(),
    synced: (id) => cloud?.libraryLogin(id) || null,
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
  cloud = new CloudSync({
    dir: app.getPath('userData'),
    settings,
    cont,
    serviceIds: () => allServices().map((x) => x.id),
    deviceName: `WatchMeVod – ${os.hostname()}`.slice(0, 60),
    secrets: cloudSecrets(path.join(app.getPath('userData'), 'cloud-secret.json')),
    cookies: serviceCookies(),
    libraryAuth: () => library.knownAuth(),
    onStatus: (st) => send('cloud', st),
  });
  episodes = new Episodes({ cloud, justwatch, getSettings: () => settings.get() });
  updater = new Updater({
    cloud,
    current: app.getVersion(),
    appImage: process.env.APPIMAGE,
    onProgress: (p) => send('update', p),
    relaunch: (file) => {
      relaunchAfterExit(file, process.argv.slice(1));
      setTimeout(() => app.quit(), 300);
    },
  });
  let sitesKey = JSON.stringify(settings.get().customSites || []);
  settings.onChange((s) => {
    const k = JSON.stringify(s.customSites || []);
    if (k !== sitesKey) {
      sitesKey = k;
      send('services', allServices().map(publicService));
    }
    applyLang();
    send('settings', s);
    send('continue', cont.list(s));
    views?.updateRemote();
  });
  registerIpc();
  createWindow();
  initWidevine();
  contImport.start();
  // „Oglądaj dalej” z własnego Plex/Jellyfin: co 5 minut i chwilę po starcie.
  const refreshLibrary = async () => {
    const got = await library.resume().catch(() => ({}));
    for (const [id, items] of Object.entries(got)) cont.setLibrary(id, items);
  };
  setTimeout(refreshLibrary, 8000);
  setInterval(refreshLibrary, 5 * 60e3);
  if (Object.values(settings.get().adblock).some(Boolean)) adblock.load().catch(() => {});
  if (settings.get().sync.enabled) sync.start().catch(() => settings.update({ sync: { enabled: false } }));
  cloud.start();
});

// Token i klucz logowań: zaszyfrowane kluczem systemu (KWallet / GNOME Keyring), gdy jest dostępny.
function cloudSecrets(file) {
  return {
    load() {
      try {
        const d = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (d.enc) return JSON.parse(safeStorage.decryptString(Buffer.from(d.enc, 'base64')));
        return d.plain || null;
      } catch {
        return null;
      }
    },
    save(obj) {
      if (!obj) return fs.rmSync(file, { force: true });
      const json = JSON.stringify(obj);
      const out = safeStorage.isEncryptionAvailable() ? { enc: safeStorage.encryptString(json).toString('base64') } : { plain: obj };
      fs.writeFileSync(file, JSON.stringify(out), { mode: 0o600 });
    },
  };
}

// localStorage strony (origin) w sesji serwisów – stamtąd Jellyfin i Plex Web dają token po zalogowaniu
// w kafelku. Ukryte okno ładuje mały adres z tego samego originu (wystarczy strona 404), czyta klucze i znika.
function storageReader() {
  const KEYS = ['jellyfin_credentials', 'myPlexAccessToken', 'myPlexUser'];
  const snaps = new Map(); // origin -> { at, p }
  const snapshot = async (origin) => {
    const w = new BrowserWindow({ show: false, webPreferences: { session: views.session, sandbox: true, contextIsolation: true, images: false } });
    try {
      await Promise.race([w.loadURL(origin + '/robots.txt').catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
      return await w.webContents.executeJavaScript(`(() => { const o = {}; for (const k of ${JSON.stringify(KEYS)}) o[k] = localStorage.getItem(k); return o; })()`);
    } catch {
      return {};
    } finally {
      w.destroy();
    }
  };
  return async (origin, key) => {
    let s = snaps.get(origin);
    if (!s || Date.now() - s.at > 30e3) {
      s = { at: Date.now(), p: snapshot(origin) };
      snaps.set(origin, s);
    }
    return (await s.p)[key] ?? null;
  };
}

// Ciasteczka serwisu w sesji WatchMeVod – do przenoszenia logowania między komputerami.
// Serwery domowe (Plex, Jellyfin) pomijamy: tam logowanie jest w pamięci strony, nie w ciasteczkach.
function serviceCookies() {
  const domainsOf = (id) => {
    const s = allServices().find((x) => x.id === id);
    if (!s || s.server || !/^https:/.test(s.home)) return null;
    return [baseDomain(s.home), ...(EXTRA_COOKIE_DOMAINS[id] || [])];
  };
  const match = (c, bases) => {
    const d = c.domain.replace(/^\./, '');
    return bases.some((b) => d === b || d.endsWith('.' + b));
  };
  const all = async (id) => {
    const bases = domainsOf(id);
    if (!bases || !views) return null;
    return (await views.session.cookies.get({})).filter((c) => match(c, bases));
  };
  return {
    async export(id) {
      const list = await all(id);
      if (!list) return null;
      return list
        .filter((c) => !c.session || c.httpOnly) // trwałe + sesyjne logowania
        .map(({ domain, hostOnly, path: p, name, value, secure, httpOnly, expirationDate, sameSite }) => ({
          domain, hostOnly, path: p, name, value, secure, httpOnly, expirationDate, sameSite,
        }));
    },
    // Zalogowany = ma już większość ciasteczek httpOnly z zapisanego logowania.
    async has(id, remote) {
      const list = await all(id);
      if (!list || !list.length) return false;
      const want = (remote || []).filter((c) => c.httpOnly).map((c) => `${c.domain}|${c.name}`);
      if (!want.length) return true;
      const have = new Set(list.map((c) => `${c.domain}|${c.name}`));
      return want.filter((k) => have.has(k)).length / want.length >= 0.8;
    },
    async import(id, list) {
      if (!views) throw new Error('views_not_ready');
      const ses = views.session;
      const nowSec = Date.now() / 1000;
      for (const c of list) {
        if (c.expirationDate && c.expirationDate < nowSec) continue;
        const host = c.domain.replace(/^\./, '');
        await ses.cookies.set({
          url: `http${c.secure ? 's' : ''}://${host}${c.path || '/'}`,
          name: c.name,
          value: c.value,
          domain: c.hostOnly ? undefined : c.domain,
          path: c.path,
          secure: c.secure,
          httpOnly: c.httpOnly,
          expirationDate: c.expirationDate,
          sameSite: c.sameSite,
        }).catch(() => {});
      }
      views.reload(id);
    },
  };
}

app.on('window-all-closed', () => app.quit());
