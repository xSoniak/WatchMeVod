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
const { parse: parseTld } = require('tldts-experimental');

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
      return this.injectCosmetics(event, url, msg);
    });
    ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (event) => {
      if (!this.engine || !this.isEnabledFor(event.sender)) return false;
      return this.engine.onIsMutationObserverEnabled(event);
    });
    ipcMain.handle('wmv/adblock-enabled', (event) => !!this.isEnabledFor(event.sender));
    ipcMain.handle('wmv/ui-lang', () => require('../i18n/i18n').lang());
  }

  // Odpowiednik ElectronBlocker.onInjectCosmeticFilters, ale scriptlety idą jednym pakietem
  // (patrz bundleScriptlets) – oryginał wykonuje je osobno i na YouTube psuje to odtwarzacz.
  injectCosmetics(event, url, msg) {
    const { hostname = '', domain = '' } = parseHost(url);
    const first = msg === undefined; // pierwsze wywołanie po załadowaniu strony, potem aktualizacje z DOM
    const { active, styles, scripts } = this.engine.getCosmeticsFilters({
      domain,
      hostname,
      url,
      classes: msg?.classes,
      hrefs: msg?.hrefs,
      ids: msg?.ids,
      getBaseRules: first,
      getInjectionRules: first,
      getExtendedRules: false,
      getRulesFromHostname: first,
      getRulesFromDOM: !first,
      callerContext: { frameId: event.frameId, processId: event.processId, lifecycle: msg?.lifecycle },
    });
    if (active === false) return;
    if (styles.length) event.sender.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {});
    if (scripts.length) event.sender.executeJavaScript(bundleScriptlets(scripts), true).catch(() => {});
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
          const tmp = this.cacheFile + '.tmp';
          fs.writeFileSync(tmp, engine.serialize());
          fs.renameSync(tmp, this.cacheFile);
          this.engine = engine;
          this.state = { status: 'ready', updatedAt: Date.now(), error: null };
        }
      } catch (e) {
        if (!this.engine && stat) {
          try {
            this.engine = ElectronBlocker.deserialize(new Uint8Array(fs.readFileSync(this.cacheFile)));
            this.state = { status: 'ready', updatedAt: stat.mtimeMs, error: `${require('../i18n/i18n').t('couldn’t refresh the lists')}: ${e.message}` };
          } catch {
            try { fs.rmSync(this.cacheFile, { force: true }); } catch { /* brak pliku */ }
            this.state = { ...this.state, status: 'error', error: e.message };
          }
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

// Scriptlety Ghostery zaczynają się od „var scriptletGlobals” i deklarują pomocnicze funkcje i klasy
// (safeSelf, JSONPath…) na poziomie globalnym. Wykonywane osobno nadpisują sobie nawzajem te funkcje,
// a powtórna deklaracja „class JSONPath” to SyntaxError – na YouTube kończyło się to zapętleniem
// pułapek („Maximum call stack size exceeded”) i brakiem odtwarzacza po przejściu do filmu.
// Tu, jak w uBlock Origin: każdy scriptlet we własnej funkcji, wspólny tylko obiekt scriptletGlobals.
const GLOBALS_PRELUDE = "if (typeof scriptletGlobals === 'undefined') { var scriptletGlobals = {}; }";
function bundleScriptlets(scripts) {
  const parts = scripts.map((s) => {
    const body = s.startsWith(GLOBALS_PRELUDE) ? s.slice(GLOBALS_PRELUDE.length) : s;
    return `try { (function () {\n${body}\n})(); } catch (e) { }`;
  });
  return `(function () { const scriptletGlobals = {};\n${parts.join('\n')}\n})();`;
}

// Ta sama biblioteka domen co w Ghostery (zależność @ghostery/adblocker).
function parseHost(url) {
  const p = parseTld(url);
  return { hostname: p.hostname || '', domain: p.domain || '' };
}

module.exports = { AdBlock, bundleScriptlets };
