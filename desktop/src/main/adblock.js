// SPDX-License-Identifier: GPL-3.0-or-later
// Wbudowane blokowanie reklam w wybranych serwisach (domyślnie YouTube).
//  1. Silnik Ghostery (MPL-2.0) z listami EasyList / uBlock Origin: blokowanie zapytań, ukrywanie
//     elementów i scriptlety (m.in. wycinanie reklam z danych odtwarzacza YouTube). Same scriptlety
//     nie wystarczają – YouTube dociąga reklamy osobnymi zapytaniami. Filtry sieciowe działają tylko
//     dla stron serwisów z włączoną blokadą i są podpięte tylko wtedy, gdy blokada jest gdzieś
//     włączona (Electron pozwala na jeden nasłuch webRequest, więc dodatki tracą wtedy chrome.webRequest).
//  2. Dla YouTube dodatkowo preload yt-skipper.js: jeśli reklama jednak się pojawi – wycisza ją,
//     przewija do końca i klika „Pomiń”.
// Listy filtrów są pobierane i odświeżane co 24 h, więc poprawki przychodzą bez aktualizacji programu.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');
const { ElectronBlocker, adsAndTrackingLists } = require('@ghostery/adblocker-electron');

// Skrypt Ghostery wstrzykujący filtry kosmetyczne i scriptlety (wymaga tylko modułu electron – działa w sandboksie).
const GHOSTERY_PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');
const SKIPPER = path.join(__dirname, '..', 'preload', 'yt-skipper.js');
const REFRESH_MS = 24 * 3600e3;

class AdBlock {
  // isEnabledFor(webContents) -> czy strona należy do serwisu z włączoną blokadą
  constructor({ dir, isEnabledFor, fetchImpl = globalThis.fetch }) {
    this.cacheFile = path.join(dir, 'adblock-engine-v2.bin');
    this.isEnabledFor = isEnabledFor;
    this.fetch = fetchImpl;
    this.engine = null;
    this.loading = null;
    this.state = { status: 'idle', updatedAt: null, error: null };
    this.sessions = new Set();
    this.networkOn = false;
  }

  // Preloady raz na sesję; o tym, czy działają, decyduje isEnabledFor w obsłudze IPC.
  install(session) {
    if (this.sessions.has(session)) return;
    if (!this.sessions.size) this.registerIpc();
    this.sessions.add(session);
    session.registerPreloadScript({ type: 'frame', filePath: GHOSTERY_PRELOAD });
    session.registerPreloadScript({ type: 'frame', filePath: SKIPPER });
  }

  registerIpc() {
    ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => {
      if (!this.engine || !this.isEnabledFor(event.sender)) return undefined;
      return this.engine.onInjectCosmeticFilters(event, url, msg);
    });
    ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (event) => {
      if (!this.engine || !this.isEnabledFor(event.sender)) return false;
      return this.engine.onIsMutationObserverEnabled(event);
    });
    ipcMain.handle('wmv/adblock-enabled', (event) => !!this.isEnabledFor(event.sender));
  }

  // Silnik z pamięci podręcznej (jeśli świeży), inaczej z list; przy braku sieci – stary plik.
  load({ force = false } = {}) {
    if (this.engine && !force) return Promise.resolve(this.engine);
    if (this.loading) return this.loading;
    this.state = { ...this.state, status: 'loading', error: null };
    this.loading = (async () => {
      let stat = null;
      try { stat = fs.statSync(this.cacheFile); } catch { /* brak */ }
      const isFresh = stat && Date.now() - stat.mtimeMs < REFRESH_MS;
      try {
        if (isFresh && !force) {
          this.engine = ElectronBlocker.deserialize(new Uint8Array(fs.readFileSync(this.cacheFile)));
          this.state = { status: 'ready', updatedAt: stat.mtimeMs, error: null };
        } else {
          const engine = await ElectronBlocker.fromLists(this.fetch, adsAndTrackingLists, {
            loadCosmeticFilters: true,
            loadNetworkFilters: true,
          });
          fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
          fs.writeFileSync(this.cacheFile, engine.serialize());
          this.engine = engine;
          this.state = { status: 'ready', updatedAt: Date.now(), error: null };
        }
      } catch (e) {
        if (!this.engine && stat) {
          this.engine = ElectronBlocker.deserialize(new Uint8Array(fs.readFileSync(this.cacheFile)));
          this.state = { status: 'ready', updatedAt: stat.mtimeMs, error: `nie udało się odświeżyć list: ${e.message}` };
        } else {
          this.state = { ...this.state, status: this.engine ? 'ready' : 'error', error: e.message };
        }
      } finally {
        this.loading = null;
      }
      return this.engine;
    })();
    return this.loading;
  }

  // Podpina/odpina filtry sieciowe zależnie od tego, czy blokada jest włączona w jakimkolwiek serwisie.
  setNetwork(anyEnabled) {
    const on = !!(anyEnabled && this.engine);
    if (on === this.networkOn) return;
    this.networkOn = on;
    for (const ses of this.sessions) {
      if (!on) {
        ses.webRequest.onBeforeRequest(null);
        ses.webRequest.onHeadersReceived(null);
        continue;
      }
      const applies = (d) => d.webContents && this.isEnabledFor(d.webContents);
      ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) =>
        applies(d) && this.engine ? this.engine.onBeforeRequest(d, cb) : cb({}));
      ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) =>
        applies(d) && this.engine ? this.engine.onHeadersReceived(d, cb) : cb({}));
    }
  }

  status() {
    return { ...this.state };
  }
}

module.exports = { AdBlock };
