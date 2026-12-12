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

  popupWindow(url, width = 1000, height = 760) {
    const w = new BrowserWindow({
      width,
      height,
      parent: this.win,
      autoHideMenuBar: true,
      backgroundColor: '#111',
      webPreferences: { session: this.session, sandbox: true, contextIsolation: true },
    });
    w.webContents.setUserAgent(this.ua);
    this.api.addTab(w.webContents, w);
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
    }));
  }

  // Link ze sklepu (…/detail/nazwa/<id>) albo samo 32-znakowe ID.
  async install(idOrUrl) {
    const id = parseExtensionId(idOrUrl);
    if (!id) throw new Error('To nie wygląda na link ani ID dodatku ze sklepu Chrome.');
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

function iconOf(ext) {
  const icons = ext.manifest?.icons || {};
  const size = Object.keys(icons).map(Number).sort((a, b) => b - a).find((s) => s <= 128) || Object.keys(icons)[0];
  return size ? `crx://extension-icon/${ext.id}/${size}/2` : null;
}

module.exports = { Extensions, STORE_URL, parseExtensionId, pathFor: (userData) => path.join(userData, 'Extensions') };
