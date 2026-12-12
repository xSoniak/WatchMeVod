// SPDX-License-Identifier: GPL-3.0-or-later
// Dodatki Chrome (np. Bitwarden, uBlock Origin Lite) w serwisach VOD.
//  - electron-chrome-extensions (MIT): API chrome.* i pasek dodatków <browser-action-list>,
//  - electron-chrome-web-store (MIT): instalacja ze sklepu Chrome i automatyczne aktualizacje.
// Dodatki działają we wspólnej sesji serwisów (SERVICES_PARTITION), więc instaluje się je raz.
'use strict';

const path = require('node:path');
const { BrowserWindow, session: electronSession } = require('electron');
const { ElectronChromeExtensions } = require('electron-chrome-extensions');
const { installChromeWebStore, installExtension, uninstallExtension } = require('electron-chrome-web-store');

const STORE_URL = 'https://chromewebstore.google.com/';
const SERVICES_PARTITION = 'persist:wmv-services'; // jak w views.js (bez importu, żeby uniknąć cyklu)

class Extensions {
  constructor({ session, win, extensionsPath, userAgent }) {
    this.session = session;
    this.win = win;
    this.extensionsPath = extensionsPath;
    this.ua = userAgent;
    this.storeWin = null;
    this.ready = null;
  }

  init() {
    if (this.ready) return this.ready;
    this.api = new ElectronChromeExtensions({
      session: this.session,
      // Dodatek otwiera kartę (np. sejf Bitwardena) – pokazujemy ją w osobnym oknie tej samej sesji.
      createTab: async (details) => {
        const w = this.popupWindow(details.url);
        return [w.webContents, w];
      },
      createWindow: async (details) => this.popupWindow(details.url, details.width, details.height),
      selectTab: (wc) => wc.focus(),
      removeTab: (wc, w) => (w && w !== this.win && !w.isDestroyed() ? w.close() : undefined),
      removeWindow: (w) => (w && w !== this.win && !w.isDestroyed() ? w.close() : undefined),
    });
    // Ikony dodatków (crx://) w pasku okna głównego, które ma domyślną sesję.
    ElectronChromeExtensions.handleCRXProtocol(electronSession.defaultSession);
    this.ready = installChromeWebStore({
      session: this.session,
      extensionsPath: this.extensionsPath,
      loadExtensions: true,
      autoUpdate: true,
    });
    return this.ready;
  }

  popupWindow(url, width = 1000, height = 760, { asTab = true } = {}) {
    const w = new BrowserWindow({
      width,
      height,
      parent: this.win,
      autoHideMenuBar: true,
      backgroundColor: '#111',
      webPreferences: { session: this.session, sandbox: true, contextIsolation: true },
    });
    w.webContents.setUserAgent(this.ua);
    if (asTab) this.api.addTab(w.webContents, w);
    if (url) w.loadURL(url);
    return w;
  }

  addTab(wc) {
    this.api?.addTab(wc, this.win);
  }

  selectTab(wc) {
    this.api?.selectTab(wc);
  }

  removeTab(wc) {
    this.api?.removeTab?.(wc);
  }

  // Sklep Chrome w osobnym oknie – przycisk „Dodaj do Chrome” instaluje dodatek w sesji serwisów.
  async openStore() {
    await this.init();
    if (this.storeWin && !this.storeWin.isDestroyed()) {
      this.storeWin.focus();
      return;
    }
    this.storeWin = this.popupWindow(STORE_URL, 1200, 820);
    this.storeWin.setTitle('Dodatki – sklep Chrome');
    this.storeWin.on('closed', () => (this.storeWin = null));
  }

  list() {
    return this.session.extensions.getAllExtensions().map((e) => ({
      id: e.id,
      name: e.name,
      version: e.version,
      icon: iconOf(e),
      hasPopup: !!pageOf(e, 'popup'),
      hasOptions: !!pageOf(e, 'options'),
    }));
  }

  // Okno dodatku (popup, np. logowanie do Bitwardena) albo jego ustawienia – bez szukania ikony na pasku.
  // Popup nie jest rejestrowany jako karta, żeby dodatek nadal widział stronę serwisu jako aktywną.
  async openPage(id, kind) {
    await this.init();
    const ext = this.session.extensions.getExtension(id);
    const page = ext && pageOf(ext, kind);
    if (!page) throw new Error('This extension has no such page.');
    const url = `chrome-extension://${id}/${page.replace(/^\//, '')}`;
    const w = kind === 'popup'
      ? this.popupWindow(url, 420, 640, { asTab: false })
      : this.popupWindow(url, 1000, 760, { asTab: false });
    w.setTitle(ext.name);
  }

  contextMenuItems(wc, params) {
    try {
      return this.api ? this.api.getContextMenuItems(wc, params) : [];
    } catch {
      return [];
    }
  }

  // Link ze sklepu (…/detail/nazwa/<id>) albo samo 32-znakowe ID.
  async install(idOrUrl) {
    const id = parseExtensionId(idOrUrl);
    if (!id) throw new Error('That doesn’t look like a Chrome Web Store link or extension ID.');
    await this.init();
    await installExtension(id, { session: this.session, extensionsPath: this.extensionsPath });
    return this.list();
  }

  async remove(id) {
    await this.init();
    await uninstallExtension(id, { session: this.session, extensionsPath: this.extensionsPath });
    return this.list();
  }
}

function parseExtensionId(text) {
  const m = String(text || '').match(/(?:^|[/?=])([a-p]{32})(?:$|[/?#&])/);
  return m ? m[1] : null;
}

function pageOf(ext, kind) {
  const m = ext.manifest || {};
  if (kind === 'popup') return (m.action || m.browser_action || {}).default_popup || null;
  return (m.options_ui || {}).page || m.options_page || null;
}

function iconOf(ext) {
  const icons = ext.manifest?.icons || {};
  const size = Object.keys(icons).map(Number).sort((a, b) => b - a).find((s) => s <= 128) || Object.keys(icons)[0];
  return size ? `crx://extension-icon/${ext.id}/${size}/2?partition=${encodeURIComponent(SERVICES_PARTITION)}` : null;
}

module.exports = { Extensions, STORE_URL, parseExtensionId, pathFor: (userData) => path.join(userData, 'Extensions') };
