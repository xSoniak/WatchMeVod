// SPDX-License-Identifier: GPL-3.0-or-later
// Ustawienia w pliku JSON w katalogu danych aplikacji.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = Object.freeze({
  region: 'PL',
  language: 'pl-PL',
  logoSource: 'justwatch', // 'justwatch' | 'custom' | 'off'
  logoCustom: '', // folder albo adres z {id}
  myPlatforms: [],
  uiMode: 'desktop', // 'desktop' | 'tv'
  uiLanguage: 'system', // 'system' | 'pl' | 'en' – język interfejsu tego komputera (nie synchronizowany)
  adblock: { youtube: true }, // serviceId -> blokowanie reklam
  pauseOnLeave: true, // zatrzymaj film po powrocie z serwisu na ekran główny
  remoteOverlay: true, // tryb TV: nakładka pilota na stronach serwisów (strzałki + Enter)
  // „Oglądaj dalej”: własna historia + import z kont; accounts[id] === false wyłącza import z danego serwisu
  continueWatching: { history: true, accounts: {} },
  continuePerService: 3, // „Oglądaj dalej”: najwyżej tyle pozycji z jednego serwisu (1–5), wspólne z TV
  serviceUrls: {}, // serviceId -> adres własnego serwera (Jellyfin)
  searchLibrary: true, // wyszukiwarka pyta też Plex/Jellyfin z adresem w ustawieniach (library.js)
  customSites: [], // własne strony z kafelkiem „+”: [{ id, name, url, color, at }] (sites.js)
  updatedAt: 0, // znacznik zmian synchronizowanych (pola SYNCED)
  sync: { enabled: false, port: 47800, devices: [] }, // protokół 1: ten komputer jako serwer dla TV
  cloud: { urls: [], sessions: true }, // protokół 2: serwer WatchMeVod Sync (token i klucz w cloud-secret)
});

// Pola, które przechodzą przez synchronizację PC <-> TV.
const SYNCED = ['myPlatforms', 'region', 'language', 'continuePerService'];

class Settings {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    this.data = structuredClone(DEFAULTS);
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...this.data, ...saved, sync: { ...this.data.sync, ...(saved.sync || {}) } };
      this.data.adblock = { ...DEFAULTS.adblock, ...(saved.adblock || {}) };
      delete this.data.tmdbKey; // pozostałość po wersji próbnej
      delete this.data.sync.shareTmdbKey;
    } catch {
      /* pierwsze uruchomienie */
    }
    this.listeners = new Set();
  }

  get() {
    return structuredClone(this.data);
  }

  update(patch, { fromSync = false } = {}) {
    const touchesSynced = SYNCED.some((k) => k in patch);
    const prevSync = this.data.sync;
    this.data = { ...this.data, ...patch };
    if (patch.sync) this.data.sync = { ...prevSync, ...patch.sync };
    if (touchesSynced && !fromSync) this.data.updatedAt = Date.now();
    this.save();
    for (const fn of this.listeners) fn(this.get());
    return this.get();
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Settings, DEFAULTS, SYNCED };
