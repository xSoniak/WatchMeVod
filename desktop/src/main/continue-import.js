// SPDX-License-Identifier: GPL-3.0-or-later
// Import „oglądaj dalej” z kont w serwisach. Dla każdego serwisu: ukryta, wyciszona karta w tej samej
// sesji co serwisy (zalogowane konto), wczytanie strony i skrypt, który odczytuje listę tak, jak robi to
// sama strona serwisu. Nic nie jest wysyłane nigdzie indziej. Serwisy nie mają do tego oficjalnych
// interfejsów, więc skrypty trzeba poprawiać, gdy serwis zmieni stronę – dlatego każdy jest osobno,
// a jego błąd nie psuje pozostałych.
'use strict';

const { BrowserWindow } = require('electron');
const { accountEnabled, continueSettings } = require('./continue');
const IMPORTERS = require('./importers');

const EVERY_MS = 30 * 60e3;
const LOAD_TIMEOUT = 30e3;
const SCRIPT_TIMEOUT = 30e3;
const CAPTURE_WAIT = 20e3;
const RUN_TIMEOUT = 120e3; // cały jeden serwis

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

class AccountImport {
  constructor({ getSession, store, getSettings, onStatus = () => {} }) {
    this.getSession = getSession; // async () => sesja serwisów
    this.store = store;
    this.getSettings = getSettings;
    this.onStatus = onStatus;
    this.running = false;
    this.state = {}; // id -> { at, count, error }
    this.timer = null;
  }

  // Importery dla serwisów z „Moich platform” (na innych zwykle nie jesteś zalogowany).
  available() {
    const mine = new Set(this.getSettings().myPlatforms || []);
    return Object.keys(IMPORTERS).filter((id) => mine.has(id));
  }

  status() {
    return {
      running: this.running,
      importers: this.available().map((id) => ({
        id,
        at: this.state[id]?.at || this.store.importedAt(id),
        count: this.state[id]?.count ?? null,
        error: this.state[id]?.error || null,
        profiles: this.state[id]?.profiles || null,
        profile: continueSettings(this.getSettings()).profiles[id] || null,
      })),
    };
  }

  // Zmiana ustawień: włączony z powrotem serwis albo inny profil – pobierz od razu.
  settingsChanged(prev, next) {
    const a = continueSettings(prev);
    const b = continueSettings(next);
    let any = false;
    for (const id of Object.keys(IMPORTERS)) {
      const turnedOn = a.accounts[id] === false && b.accounts[id] !== false;
      if (turnedOn || a.profiles[id] !== b.profiles[id]) {
        delete this.state[id];
        this.store.clearAccount(id);
        any = true;
      }
    }
    if (any) this.runAll({ force: false }).catch(() => {});
  }

  start() {
    if (this.timer) return;
    setTimeout(() => this.runAll().catch(() => {}), 15e3); // po starcie programu, bez spowalniania okna
    this.timer = setInterval(() => this.runAll().catch(() => {}), EVERY_MS);
  }

  async runAll({ force = false } = {}) {
    if (this.running) return this.status();
    this.running = true;
    this.onStatus(this.status());
    try {
      const settings = this.getSettings();
      for (const id of Object.keys(IMPORTERS)) {
        if (!this.available().includes(id) || !accountEnabled(settings, id)) {
          // Wyłączony serwis: jego pozycje znikają z listy od razu.
          if (!accountEnabled(settings, id)) this.store.clearAccount(id);
          continue;
        }
        const last = this.state[id]?.at ?? this.store.importedAt(id) ?? 0;
        if (!force && Date.now() - last < EVERY_MS - 60e3) continue;
        const ac = new AbortController();
        let timer;
        try {
          await Promise.race([
            this.runOne(id, ac.signal),
            new Promise((resolve) => {
              timer = setTimeout(() => {
                ac.abort();
                this.state[id] = { at: Date.now(), count: 0, error: 'timed out', profiles: this.state[id]?.profiles };
                resolve();
              }, RUN_TIMEOUT);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      }
    } finally {
      this.running = false;
      this.onStatus(this.status());
    }
    return this.status();
  }

  async runOne(id, signal) {
    const imp = IMPORTERS[id];
    const opts = { profile: continueSettings(this.getSettings()).profiles[id] || null };
    const ses = await this.getSession();
    if (signal?.aborted) return;
    // Niewidoczne okno renderowane poza ekranem: strona musi mieć rozmiar, inaczej nie doczytuje rzędów
    // (wczytują się dopiero, gdy są „widoczne”).
    const win = new BrowserWindow({
      show: false, width: 1280, height: 800, skipTaskbar: true, focusable: false,
      webPreferences: { session: ses, offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    win.webContents.setFrameRate(5);
    const wc = win.webContents;
    wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    const closeWin = () => {
      try { if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach(); } catch { /* zamknięte */ }
      try { if (!win.isDestroyed()) win.destroy(); } catch { /* zamknięte */ }
    };
    signal?.addEventListener('abort', closeWin, { once: true });
    const captured = [];
    try {
      await this.load(wc, 'about:blank');
      if (signal?.aborted) return;
      if (imp.capture) await this.startCapture(wc, new RegExp(imp.capture), captured);
      let url = imp.url;
      let result = null;
      // Strona może poprosić o przejście dalej (np. wybór profilu), najwyżej dwa razy.
      for (let step = 0; step < 3; step++) {
        if (signal?.aborted) return;
        await this.load(wc, url);
        if (signal?.aborted) return;
        if (imp.wait) await delay(imp.wait);
        if (imp.capture) await this.waitCapture(captured, imp);
        if (signal?.aborted) return;
        result = imp.parse
          ? imp.parse(captured, opts)
          : await Promise.race([
              wc.executeJavaScript(`(async () => { const OPTS = ${JSON.stringify(opts)}; ${imp.script} })()`),
              delay(SCRIPT_TIMEOUT).then(() => ({ error: 'the service didn’t respond' })),
            ]);
        if (result?.navigate && /^https:\/\//.test(result.navigate)) {
          url = result.navigate;
          captured.length = 0;
          continue;
        }
        break;
      }
      if (signal?.aborted) return;
      const profiles = Array.isArray(result?.profiles) ? result.profiles.map(String).slice(0, 12) : this.state[id]?.profiles;
      if (result?.needProfile) {
        this.state[id] = { at: Date.now(), count: 0, error: 'choose a profile', profiles: result.needProfile.map(String).slice(0, 12) };
      } else if (!result || result.error || result.navigate) {
        this.state[id] = { at: Date.now(), count: 0, error: result?.error || 'brak danych', profiles };
      } else {
        const items = Array.isArray(result) ? result : result.items || [];
        this.store.setAccount(id, items);
        this.state[id] = { at: Date.now(), count: items.length, error: null, profiles };
      }
    } catch (e) {
      if (!signal?.aborted) this.state[id] = { at: Date.now(), count: 0, error: String(e.message || e).slice(0, 120) };
    } finally {
      signal?.removeEventListener('abort', closeWin);
      closeWin();
    }
  }

  load(wc, url) {
    const loaded = new Promise((resolve) => wc.once('did-finish-load', resolve));
    wc.loadURL(url).catch(() => {});
    return Promise.race([loaded, delay(LOAD_TIMEOUT)]);
  }

  // Odpowiedzi, które strona serwisu i tak pobiera (jej własne zapytania z jej nagłówkami),
  // odczytujemy przez debugger tej ukrytej karty.
  async startCapture(wc, re, captured) {
    const dbg = wc.debugger;
    dbg.attach('1.3');
    const urls = new Map();
    dbg.on('message', (_e, method, params) => {
      if (method === 'Network.responseReceived' && re.test(params.response.url)) urls.set(params.requestId, params.response.url);
      if (method === 'Network.loadingFinished' && urls.has(params.requestId)) {
        dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId })
          .then((r) => captured.push({ url: urls.get(params.requestId), body: r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body }))
          .catch(() => {});
      }
    });
    await Promise.race([
      dbg.sendCommand('Network.enable', { maxResourceBufferSize: 20e6, maxTotalBufferSize: 80e6 }),
      delay(5e3).then(() => { throw new Error('the debugger didn’t respond'); }),
    ]);
  }

  // Czekamy, aż przyjdzie odpowiedź z listą (imp.captureDone), najdłużej CAPTURE_WAIT.
  async waitCapture(captured, imp) {
    const done = imp.captureDone ? new RegExp(imp.captureDone) : null;
    const until = Date.now() + CAPTURE_WAIT;
    while (Date.now() < until) {
      if (done ? captured.some((c) => done.test(c.url)) : captured.length) break;
      await delay(500);
    }
    await delay(800); // ostatnie odpowiedzi w drodze
  }
}

module.exports = { AccountImport };
