// SPDX-License-Identifier: GPL-3.0-or-later
// Serwisy VOD jako WebContentsView w oknie głównym. Wszystkie serwisy dzielą jedną trwałą sesję:
// logowania i tak są rozdzielone, bo każdy serwis ma własną domenę, a dodatki Chrome (np. Bitwarden)
// instaluje się wtedy tylko raz.
'use strict';

const path = require('node:path');
const { app, WebContentsView, session, shell, ipcMain } = require('electron');
const { parse: parseTld } = require('tldts-experimental');

const TV_REMOTE = path.join(__dirname, '..', 'preload', 'tv-remote.js');

const BAR_HEIGHT = 48; // pasek serwisu w trybie desktop (rysuje go renderer)

function chromeUserAgent() {
  const major = String(process.versions.chrome || '140').split('.')[0];
  // Bez „Electron/…” – część serwisów blokuje nieznane przeglądarki.
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

const SERVICES_PARTITION = 'persist:wmv-services';

// Logowanie Google odrzuca Electrona udającego Chrome („Ta przeglądarka może nie być bezpieczna”),
// a wpuszcza go, gdy przedstawia się uczciwie. Na stronach logowania Google wysyłamy więc
// prawdziwy podpis Electrona, a wszędzie indziej podpis Chrome.
const GOOGLE_SIGNIN_URLS = ['https://accounts.google.com/*', 'https://accounts.youtube.com/*'];
function isGoogleSignIn(url) {
  try {
    const h = new URL(url).hostname;
    return h === 'accounts.google.com' || h === 'accounts.youtube.com';
  } catch {
    return false;
  }
}
function honestUserAgent() {
  return app.userAgentFallback;
}

// „Domena główna” do czyszczenia danych jednego serwisu: play.hbomax.com -> hbomax.com, vod.com.pl -> vod.com.pl
function baseDomain(url) {
  const host = new URL(url).hostname;
  // Adres IP albo nazwa bez kropek (serwer w sieci domowej) – bierzemy w całości.
  if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.')) return host;
  return parseTld(host).domain || host;
}

class ServiceViews {
  constructor({ win, getMode, onState, hooks = {}, pauseOnLeave = () => true, remoteOverlay = () => false, onProgress = () => {} }) {
    this.win = win;
    this.onProgress = onProgress; // (próbka postępu) => void – „Oglądaj dalej”
    this.progressTimer = null;
    this.remoteOverlay = remoteOverlay; // czy nakładka pilota ma działać (tryb TV + ustawienie)
    this.pauseOnLeave = pauseOnLeave;
    // hooks: prepare(session) raz, beforeOpen(id), created(wc), shown(wc), closed(wc) – blokada reklam i dodatki
    this.hooks = { prepare: async () => {}, beforeOpen: async () => {}, created() {}, shown() {}, closed() {}, contextMenu() {}, ...hooks };
    this.prepared = null;
    this.getMode = getMode;
    this.onState = onState; // (state) => void, wysyłane do renderera
    this.views = new Map(); // id -> { view, service, htmlFullscreen }
    this.activeId = null;
    this.lastEsc = 0;
    this.ua = chromeUserAgent();
    win.on('resize', () => this.layout());
  }

  get session() {
    return session.fromPartition(SERVICES_PARTITION);
  }

  prepareSession() {
    if (this.prepared) return this.prepared;
    const ses = this.session;
    ses.setUserAgent(this.ua);
    ses.registerPreloadScript({ type: 'frame', filePath: TV_REMOTE });
    this.wireRemote();
    ses.webRequest.onBeforeSendHeaders({ urls: GOOGLE_SIGNIN_URLS }, (d, cb) => {
      cb({ requestHeaders: { ...d.requestHeaders, 'User-Agent': honestUserAgent() } });
    });
    // Zgody: odtwarzanie chronione DRM i pełny ekran tak, resztę odmawiamy.
    // (Uprawnienia dodatków Chrome obsługuje biblioteka dodatków osobno.)
    ses.setPermissionRequestHandler((_wc, permission, cb, details) => {
      if (details?.requestingUrl?.startsWith('chrome-extension://')) return cb(true);
      cb(['fullscreen', 'mediaKeySystem', 'clipboard-sanitized-write'].includes(permission));
    });
    this.prepared = Promise.resolve(this.hooks.prepare(ses)).then(() => ses);
    return this.prepared;
  }

  // Nakładka pilota (preload/tv-remote.js): stan włączenia i prawdziwe zdarzenia myszy/klawiatury.
  // Kliknięcie wysłane przez program strona traktuje jak kliknięcie użytkownika.
  wireRemote() {
    ipcMain.handle('wmv/remote-enabled', (e) => this.serviceOf(e.sender) !== null && this.remoteOverlay());
    ipcMain.on('wmv/remote-input', (e, msg) => {
      const wc = e.sender;
      if (this.serviceOf(wc) === null || !this.remoteOverlay() || !msg) return;
      const x = Math.round(Number(msg.x));
      const y = Math.round(Number(msg.y));
      if (msg.type === 'hover' && Number.isFinite(x) && Number.isFinite(y)) {
        wc.sendInputEvent({ type: 'mouseMove', x, y });
      } else if (msg.type === 'click' && Number.isFinite(x) && Number.isFinite(y)) {
        wc.sendInputEvent({ type: 'mouseMove', x, y });
        wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      } else if (msg.type === 'key' && /^(Space|Escape|Left|Right|Up|Down|ArrowLeft|ArrowRight|ArrowUp|ArrowDown)$/.test(msg.key)) {
        const keyCode = msg.key.replace(/^Arrow/, '');
        wc.sendInputEvent({ type: 'keyDown', keyCode });
        if (keyCode === 'Space') wc.sendInputEvent({ type: 'char', keyCode: ' ' });
        wc.sendInputEvent({ type: 'keyUp', keyCode });
      }
    });
  }

  // Zmiana trybu (TV/desktop) albo ustawienia – otwarte serwisy włączają/wyłączają nakładkę.
  updateRemote() {
    const on = this.remoteOverlay();
    for (const e of this.views.values()) if (!e.view.webContents.isDestroyed()) e.view.webContents.send('wmv/remote', on);
  }

  serviceOf(wc) {
    for (const [id, e] of this.views) if (e.view.webContents === wc) return id;
    return null;
  }

  async open(service, url) {
    let entry = this.views.get(service.id);
    if (!entry) {
      const ses = await this.prepareSession();
      await this.hooks.beforeOpen(service.id);
      if (this.views.has(service.id)) return this.open(service, url); // podwójne kliknięcie w trakcie
      const view = new WebContentsView({
        webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      view.setBackgroundColor('#000000');
      entry = { view, service, htmlFullscreen: false, media: { has: false, playing: false, title: null, artist: null } };
      this.views.set(service.id, entry);
      this.wire(entry);
      this.hooks.created(view.webContents);
      view.webContents.loadURL(url || service.home);
    } else if (url) {
      entry.view.webContents.loadURL(url);
    }
    this.show(service.id);
  }

  wire(entry) {
    const wc = entry.view.webContents;
    // Okna logowania (Google, Apple, Microsoft) otwieramy w tej samej sesji.
    wc.setWindowOpenHandler(({ url }) => {
      if (!/^https?:/i.test(url)) return { action: 'deny' };
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          parent: this.win,
          width: 520,
          height: 720,
          webPreferences: { session: wc.session, sandbox: true, contextIsolation: true },
        },
      };
    });
    wc.on('did-create-window', (child) => {
      child.webContents.setUserAgent(this.ua);
      this.followSignIn(child.webContents);
    });
    this.followSignIn(wc);
    wc.on('will-navigate', (e, url) => {
      if (!/^https?:/i.test(url)) {
        e.preventDefault();
        if (/^(mailto|tel):/i.test(url)) shell.openExternal(url);
      }
    });
    wc.on('enter-html-full-screen', () => {
      entry.htmlFullscreen = true;
      this.win.setFullScreen(true);
      this.layout();
    });
    wc.on('leave-html-full-screen', () => {
      entry.htmlFullscreen = false;
      if (this.getMode() !== 'tv') this.win.setFullScreen(false);
      this.layout();
    });
    const emit = () => this.emitState();
    wc.on('did-navigate', () => {
      entry.media = { has: false, playing: false, title: null, artist: null };
      emit();
    });
    wc.on('did-navigate-in-page', emit);
    wc.on('page-title-updated', () => (entry.media.has ? this.refreshMedia(entry) : emit()));
    // Co i gdzie gra – do pastylki „Teraz odtwarzane”.
    wc.on('media-started-playing', () => {
      entry.media.has = true;
      entry.media.playing = true;
      // Nikt nie ogląda dwóch rzeczy naraz: start w jednym serwisie pauzuje pozostałe.
      for (const [otherId, other] of this.views) {
        if (other !== entry && other.media.playing) this.pauseMedia(otherId);
      }
      this.refreshMedia(entry);
      this.startProgress();
    });
    wc.on('media-paused', () => {
      entry.media.playing = false;
      this.refreshMedia(entry);
      this.sampleProgress(entry);
    });
    wc.on('context-menu', (_e, params) => this.hooks.contextMenu(wc, params));
    wc.on('did-start-loading', emit);
    wc.on('did-stop-loading', emit);
    // Powrót do WatchMeVod z wnętrza serwisu (klawiatura / pilot).
    wc.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return;
      const home =
        input.key === 'BrowserHome' ||
        input.key === 'F10' ||
        (input.control && input.key === 'Backspace');
      let doubleEsc = false;
      if (input.key === 'Escape' && !entry.htmlFullscreen) {
        const now = Date.now();
        doubleEsc = now - this.lastEsc < 600;
        this.lastEsc = now;
      }
      if (home || doubleEsc) {
        e.preventDefault();
        this.hide();
      }
    });
  }

  // navigator.userAgent strony musi zgadzać się z nagłówkiem: przed wejściem na logowanie Google
  // przełączamy podpis karty, po wyjściu wracamy do Chrome.
  followSignIn(wc) {
    wc.on('did-start-navigation', (d) => {
      if (!d.isMainFrame || d.isSameDocument) return;
      const ua = isGoogleSignIn(d.url) ? honestUserAgent() : this.ua;
      if (wc.getUserAgent() !== ua) wc.setUserAgent(ua);
    });
  }

  // Tytuł z Media Session (YouTube, Netflix, HBO Max…) albo z tytułu strony.
  async refreshMedia(entry) {
    const wc = entry.view.webContents;
    let meta = null;
    try {
      meta = await wc.executeJavaScript(
        `(() => { const m = navigator.mediaSession && navigator.mediaSession.metadata;
          return m && m.title ? { title: m.title, artist: m.artist || '' } : null; })()`,
      );
    } catch { /* strona w trakcie ładowania */ }
    if (wc.isDestroyed()) return;
    const pageTitle = cleanTitle(wc.getTitle(), entry.service.name);
    entry.media.title = meta?.title || pageTitle || null;
    entry.media.artist = meta?.artist || null;
    this.emitState();
  }

  // „Oglądaj dalej”: co 20 s, gdy coś gra, zapisujemy miejsce w filmie.
  startProgress() {
    if (this.progressTimer) return;
    this.progressTimer = setInterval(() => {
      const playing = [...this.views.values()].filter((e) => e.media.playing);
      if (!playing.length) {
        clearInterval(this.progressTimer);
        this.progressTimer = null;
        return;
      }
      for (const e of playing) this.sampleProgress(e);
    }, 20e3);
  }

  async sampleProgress(entry) {
    const wc = entry.view.webContents;
    if (wc.isDestroyed()) return;
    let samples = [];
    try {
      samples = await Promise.all(wc.mainFrame.framesInSubtree.map((f) => f.executeJavaScript(PROGRESS_PROBE).catch(() => null)));
    } catch { return; }
    if (wc.isDestroyed()) return;
    // Główny film to ten najdłuższy (obok bywają zwiastuny i reklamy w osobnych elementach).
    const best = samples.filter(Boolean).sort((a, b) => b.duration - a.duration)[0];
    if (!best) return;
    const name = entry.service.name;
    this.onProgress({
      serviceId: entry.service.id,
      url: wc.getURL(),
      title: best.title || best.ogTitle || cleanTitle(wc.getTitle(), name) || null,
      subtitle: best.artist || null,
      image: best.art || best.ogImage || best.poster || null,
      position: best.position,
      duration: best.duration,
    });
  }

  // Wykonuje skrypt we wszystkich ramkach strony serwisu (odtwarzacz bywa w iframe).
  async inFrames(id, code) {
    const wc = this.views.get(id)?.view.webContents;
    if (!wc) return [];
    return Promise.all(wc.mainFrame.framesInSubtree.map((f) => f.executeJavaScript(code).catch(() => null)));
  }

  pauseMedia(id) {
    return this.inFrames(id, `document.querySelectorAll('video, audio').forEach((m) => { try { m.pause(); } catch {} }); true`);
  }

  async mediaControl(id, action) {
    const entry = this.views.get(id);
    if (!entry) return;
    if (action === 'pause' || (action === 'toggle' && entry.media.playing)) return this.pauseMedia(id);
    // Wznów: najpierw element, który już był odtwarzany, inaczej pierwszy na stronie.
    return this.inFrames(id, `(() => { const all = [...document.querySelectorAll('video, audio')];
      const m = all.find((x) => x.currentTime > 0) || all[0]; if (m) { m.play().catch(() => {}); return true; } return false; })()`);
  }

  layout() {
    const entry = this.views.get(this.activeId);
    if (!entry) return;
    const [w, h] = this.win.getContentSize();
    const top = entry.htmlFullscreen || this.getMode() === 'tv' ? 0 : BAR_HEIGHT;
    entry.view.setBounds({ x: 0, y: top, width: w, height: Math.max(0, h - top) });
  }

  show(id) {
    const entry = this.views.get(id);
    if (!entry) return;
    if (this.activeId && this.activeId !== id) {
      if (this.pauseOnLeave()) this.pauseMedia(this.activeId);
      this.detach(this.activeId);
    }
    this.activeId = id;
    this.win.contentView.addChildView(entry.view);
    this.layout();
    entry.view.webContents.focus();
    this.hooks.shown(entry.view.webContents);
    this.emitState();
  }

  detach(id) {
    const entry = this.views.get(id);
    if (entry) this.win.contentView.removeChildView(entry.view);
  }

  hide() {
    if (!this.activeId) return;
    if (this.pauseOnLeave()) this.pauseMedia(this.activeId);
    this.detach(this.activeId);
    this.activeId = null;
    this.win.webContents.focus();
    this.emitState();
  }

  close(id = this.activeId) {
    const entry = this.views.get(id);
    if (!entry) return;
    this.detach(id);
    this.hooks.closed(entry.view.webContents);
    entry.view.webContents.close();
    this.views.delete(id);
    if (this.activeId === id) this.activeId = null;
    this.win.webContents.focus();
    this.emitState();
  }

  nav(action) {
    const wc = this.views.get(this.activeId)?.view.webContents;
    if (!wc) return;
    const h = wc.navigationHistory;
    if (action === 'back' && h.canGoBack()) h.goBack();
    else if (action === 'forward' && h.canGoForward()) h.goForward();
    else if (action === 'reload') wc.reload();
    else if (action === 'home') wc.loadURL(this.views.get(this.activeId).service.home);
  }

  reload(id) {
    this.views.get(id)?.view.webContents.reload();
  }

  // Wylogowanie jednego serwisu: ciasteczka jego domeny + dane strony głównej.
  // homes: adresy, z których usuwamy dane (serwer domowy może mieć dwa: w domu i poza domem).
  async clearData(service, homes = [service.home]) {
    this.close(service.id);
    const ses = this.session;
    const bases = new Set(homes.map(baseDomain));
    const cookies = await ses.cookies.get({});
    await Promise.all(
      cookies
        .filter((c) => {
          const d = c.domain.replace(/^\./, '');
          return [...bases].some((b) => d === b || d.endsWith('.' + b));
        })
        .map((c) => ses.cookies.remove(`http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path}`, c.name)),
    );
    for (const h of homes) await ses.clearStorageData({ origin: new URL(h).origin });
  }

  emitState() {
    const active = this.views.get(this.activeId);
    const wc = active?.view.webContents;
    this.onState({
      activeId: this.activeId,
      activeTab: wc ? wc.id : null, // dla paska dodatków (atrybut tab)
      open: [...this.views.keys()],
      title: wc ? wc.getTitle() : null,
      loading: wc ? wc.isLoading() : false,
      canGoBack: wc ? wc.navigationHistory.canGoBack() : false,
      canGoForward: wc ? wc.navigationHistory.canGoForward() : false,
      media: [...this.views.entries()]
        .filter(([, e]) => e.media.has)
        .map(([mid, e]) => ({ id: mid, playing: e.media.playing, title: e.media.title, artist: e.media.artist })),
    });
  }
}

// Wykonywane w ramkach strony serwisu: miejsce w najdłuższym filmie + opis z Media Session / og:.
const PROGRESS_PROBE = `(() => {
  const vs = [...document.querySelectorAll('video')].filter((v) => isFinite(v.duration) && v.duration > 0);
  if (!vs.length) return null;
  const v = vs.sort((a, b) => b.duration - a.duration)[0];
  const m = navigator.mediaSession && navigator.mediaSession.metadata;
  const size = (a) => parseInt(String(a.sizes || '0').split('x')[0], 10) || 0;
  const art = m && m.artwork && m.artwork.length ? [...m.artwork].sort((a, b) => size(b) - size(a))[0].src : null;
  const meta = (p) => { const e = document.querySelector('meta[property="' + p + '"]'); return e ? e.content : null; };
  return { position: v.currentTime, duration: v.duration, title: (m && m.title) || '', artist: (m && m.artist) || '',
    art, poster: v.poster || null, ogTitle: meta('og:title'), ogImage: meta('og:image') };
})()`;

// „Ed Sheeran - Shape of You - YouTube” -> „Ed Sheeran - Shape of You”, „(3) YouTube” -> „”
function cleanTitle(title, serviceName) {
  let t = String(title || '').replace(/^\(\d+\)\s*/, '').trim();
  for (const suffix of [serviceName, 'YouTube', 'Netflix', 'Max', 'HBO Max', 'Disney+', 'Prime Video', 'Twitch']) {
    t = t.replace(new RegExp(`\\s*[-|–·]\\s*${suffix.replace(/[+]/g, '\\+')}$`, 'i'), '');
  }
  return t === serviceName ? '' : t;
}

module.exports = { ServiceViews, BAR_HEIGHT, chromeUserAgent, SERVICES_PARTITION, baseDomain, cleanTitle, isGoogleSignIn };
