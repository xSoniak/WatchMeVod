// SPDX-License-Identifier: GPL-3.0-or-later
// Serwisy VOD jako WebContentsView w oknie głównym. Każdy serwis ma własną trwałą sesję
// (osobne ciasteczka i logowanie), dzięki czemu można mieć np. dwa konta na różnych serwisach.
'use strict';

const { WebContentsView, session, shell } = require('electron');

const BAR_HEIGHT = 48; // pasek serwisu w trybie desktop (rysuje go renderer)

function chromeUserAgent() {
  const major = String(process.versions.chrome || '140').split('.')[0];
  // Bez „Electron/…” – część serwisów blokuje nieznane przeglądarki.
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function partitionFor(id) {
  return `persist:svc-${id}`;
}

class ServiceViews {
  constructor({ win, getMode, onState }) {
    this.win = win;
    this.getMode = getMode;
    this.onState = onState; // (state) => void, wysyłane do renderera
    this.views = new Map(); // id -> { view, service, htmlFullscreen }
    this.activeId = null;
    this.lastEsc = 0;
    this.ua = chromeUserAgent();
    win.on('resize', () => this.layout());
  }

  prepareSession(id) {
    const ses = session.fromPartition(partitionFor(id));
    ses.setUserAgent(this.ua);
    // Zgody: odtwarzanie chronione DRM i pełny ekran tak, resztę odmawiamy.
    ses.setPermissionRequestHandler((_wc, permission, cb) => {
      cb(['fullscreen', 'mediaKeySystem', 'clipboard-sanitized-write'].includes(permission));
    });
    return ses;
  }

  open(service, url) {
    let entry = this.views.get(service.id);
    if (!entry) {
      const ses = this.prepareSession(service.id);
      const view = new WebContentsView({
        webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      view.setBackgroundColor('#000000');
      entry = { view, service, htmlFullscreen: false };
      this.views.set(service.id, entry);
      this.wire(entry);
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
    wc.on('did-create-window', (child) => child.webContents.setUserAgent(this.ua));
    wc.on('will-navigate', (e, url) => {
      if (!/^https?:/i.test(url)) {
        e.preventDefault();
        shell.openExternal(url);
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
    wc.on('did-navigate', emit);
    wc.on('did-navigate-in-page', emit);
    wc.on('page-title-updated', emit);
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
    if (this.activeId && this.activeId !== id) this.detach(this.activeId);
    this.activeId = id;
    this.win.contentView.addChildView(entry.view);
    this.layout();
    entry.view.webContents.focus();
    this.emitState();
  }

  detach(id) {
    const entry = this.views.get(id);
    if (entry) this.win.contentView.removeChildView(entry.view);
  }

  hide() {
    if (!this.activeId) return;
    this.detach(this.activeId);
    this.activeId = null;
    this.win.webContents.focus();
    this.emitState();
  }

  close(id = this.activeId) {
    const entry = this.views.get(id);
    if (!entry) return;
    this.detach(id);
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

  async clearData(id) {
    this.close(id);
    await session.fromPartition(partitionFor(id)).clearStorageData();
  }

  emitState() {
    const active = this.views.get(this.activeId);
    const wc = active?.view.webContents;
    this.onState({
      activeId: this.activeId,
      open: [...this.views.keys()],
      title: wc ? wc.getTitle() : null,
      loading: wc ? wc.isLoading() : false,
      canGoBack: wc ? wc.navigationHistory.canGoBack() : false,
      canGoForward: wc ? wc.navigationHistory.canGoForward() : false,
    });
  }
}

module.exports = { ServiceViews, BAR_HEIGHT, chromeUserAgent, partitionFor };
