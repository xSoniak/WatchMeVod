// SPDX-License-Identifier: GPL-3.0-or-later
// „Oglądaj dalej”: jedna lista z dwóch źródeł.
//  - history: to, co oglądasz w WatchMeVod (próbki postępu z odtwarzacza na stronie serwisu),
//  - account: lista „oglądaj dalej” pobrana z konta w serwisie (importery w continue-import.js).
// Każde źródło konta da się wyłączyć osobno (settings.continueWatching.accounts[id] === false).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const RANK_STEP = 10 * 60e3;
const MAX_HISTORY = 40;
const MIN_DURATION = 240; // krótsze to reklamy, zwiastuny i podglądy
const MIN_POSITION = 30; // ledwo włączone – nie zapisujemy
const FINISHED_RATIO = 0.95;
const FINISHED_LEFT = 90; // napisy końcowe

const DEFAULT_SETTINGS = Object.freeze({ history: true, accounts: {}, profiles: {} });

function continueSettings(s) {
  const c = s?.continueWatching || {};
  const n = Number(s?.continuePerService);
  return {
    history: c.history !== false,
    accounts: { ...(c.accounts || {}) },
    profiles: { ...(c.profiles || {}) },
    perService: Number.isInteger(n) && n >= 1 && n <= 5 ? n : 3,
  };
}

function accountEnabled(s, id) {
  return continueSettings(s).accounts[id] !== false;
}

// Klucz pozycji: serwis + ścieżka adresu (YouTube: identyfikator filmu).
function urlKey(serviceId, url) {
  try {
    const u = new URL(url);
    const v = u.searchParams.get('v');
    return `${serviceId}:${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${v ? '?v=' + v : ''}`;
  } catch {
    return `${serviceId}:${url}`;
  }
}

// Serial: kolejne odcinki to inne adresy, ale na liście ma być jedna pozycja na tytuł.
const titleKey = (it) => `${it.serviceId}|${String(it.title || '').trim().toLowerCase()}`;

function isFinished(position, duration) {
  if (!(duration > 0)) return false;
  return position / duration >= FINISHED_RATIO || duration - position <= FINISHED_LEFT;
}

// YouTube wznawia od sekundy podanej w adresie; pozostałe serwisy pamiętają miejsce na koncie.
function resumeUrl(it) {
  if (it.serviceId !== 'youtube' || !(it.position > 0)) return it.url;
  try {
    const u = new URL(it.url);
    u.searchParams.set('t', `${Math.floor(it.position)}s`);
    return u.toString();
  } catch {
    return it.url;
  }
}

const httpsOrNull = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null);

class ContinueStore {
  constructor({ dir, now = () => Date.now() }) {
    this.file = path.join(dir, 'continue.json');
    this.now = now;
    this.data = { history: [], accounts: {}, hidden: {} };
    this.library = {}; // id -> pozycje z własnego Plex/Jellyfin (tylko w pamięci, nie idą na serwer synchronizacji)
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { history: saved.history || [], accounts: saved.accounts || {}, hidden: saved.hidden || {} };
    } catch { /* pierwsze uruchomienie */ }
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  changed(persist = true) {
    if (persist) this.save();
    const ev = persist ? undefined : { libraryOnly: true };
    for (const fn of this.listeners) fn(ev);
  }

  // Próbka z odtwarzacza. Zwraca true, gdy lista się zmieniła.
  record(sample) {
    const url = httpsOrNull(sample.url);
    if (!url || !sample.serviceId) return false;
    const duration = Number(sample.duration) || 0;
    const position = Number(sample.position) || 0;
    if (duration < MIN_DURATION) return false;
    const key = urlKey(sample.serviceId, url);
    const title = String(sample.title || '').trim().slice(0, 200);
    const list = this.data.history;
    // Ten sam film albo inny odcinek tego samego serialu – stara pozycja znika.
    const sameTitle = (x) => title && titleKey(x) === titleKey({ serviceId: sample.serviceId, title });
    const before = list.length;
    this.data.history = list.filter((x) => x.key !== key && !sameTitle(x));
    if (isFinished(position, duration)) {
      if (this.data.history.length !== before) this.changed();
      return this.data.history.length !== before;
    }
    if (position < MIN_POSITION) {
      this.data.history = list; // nic nie zmieniamy
      return false;
    }
    this.data.history.unshift({
      key,
      source: 'history',
      serviceId: sample.serviceId,
      url,
      title: title || null,
      subtitle: String(sample.subtitle || '').trim().slice(0, 200) || null,
      image: httpsOrNull(sample.image),
      position: Math.round(position),
      duration: Math.round(duration),
      updatedAt: this.now(),
    });
    this.data.history.length = Math.min(this.data.history.length, MAX_HISTORY);
    delete this.data.hidden[key];
    this.changed();
    return true;
  }

  // Wynik importu z konta zastępuje poprzedni wynik tego serwisu.
  setAccount(serviceId, items) {
    const now = this.now();
    this.data.accounts[serviceId] = {
      at: now,
      items: (items || [])
        .map((it, i) => {
          const url = httpsOrNull(it.url);
          if (!url || !it.title) return null;
          return {
            key: urlKey(serviceId, url),
            source: 'account',
            serviceId,
            url,
            title: String(it.title).slice(0, 200),
            subtitle: it.subtitle ? String(it.subtitle).slice(0, 200) : null,
            image: httpsOrNull(it.image),
            position: Number(it.position) > 0 ? Math.round(it.position) : null,
            duration: Number(it.duration) > 0 ? Math.round(it.duration) : null,
            progress: Number(it.progress) >= 0 && Number(it.progress) <= 1 ? Number(it.progress) : null,
            // Serwisy podają kolejność, nie datę. Odstęp RANK_STEP na pozycję przeplata serwisy:
            // najpierw pierwsze pozycje z każdego, potem drugie itd.
            updatedAt: Number(it.updatedAt) > 0 ? Number(it.updatedAt) : now - i * RANK_STEP,
          };
        })
        .filter(Boolean)
        .slice(0, 30),
    };
    // Ukryte pozycje z konta: wpis znika, gdy serwis przestanie je pokazywać.
    const keep = new Set([...this.data.accounts[serviceId].items, ...this.data.history].map((x) => x.key));
    for (const key of Object.keys(this.data.hidden)) {
      if (key.startsWith(serviceId + ':') && !keep.has(key)) delete this.data.hidden[key];
    }
    this.changed();
  }

  // „Oglądaj dalej” z własnego serwera (library.js resume). Adresy http są tu w porządku – to Twój serwer.
  setLibrary(serviceId, items) {
    const list = (items || []).filter((it) => it && it.key && it.title && /^https?:\/\//i.test(it.url || '')).map((it) => ({
      ...it,
      source: 'library',
      serviceId,
      image: typeof it.image === 'string' && /^(https:\/\/|data:image\/)/.test(it.image) ? it.image : null,
    }));
    if (JSON.stringify(list) === JSON.stringify(this.library[serviceId] || [])) return;
    this.library[serviceId] = list;
    this.changed(false);
  }

  clearAccount(serviceId) {
    if (!this.data.accounts[serviceId]) return;
    delete this.data.accounts[serviceId];
    this.changed();
  }

  // Usunięcie z listy: pozycja nie wraca z importu, dopóki nie obejrzysz jej znowu.
  remove(key) {
    this.data.history = this.data.history.filter((x) => x.key !== key);
    this.data.hidden[key] = this.now();
    this.changed();
  }

  clearHistory() {
    this.data.history = [];
    this.changed();
  }

  importedAt(serviceId) {
    return this.data.accounts[serviceId]?.at || null;
  }

  // Lista do pokazania: tylko włączone źródła, bez ukrytych, bez powtórzeń tytułu, od najnowszych.
  list(settings, { limit = 30 } = {}) {
    const cfg = continueSettings(settings);
    const all = [];
    if (cfg.history) all.push(...this.data.history);
    for (const [id, acc] of Object.entries(this.data.accounts)) {
      if (cfg.accounts[id] === false) continue;
      all.push(...acc.items);
    }
    for (const [id, items] of Object.entries(this.library)) {
      if (cfg.accounts[id] === false) continue;
      all.push(...items);
    }
    all.sort((a, b) => b.updatedAt - a.updatedAt);
    const seenKey = new Set();
    const seenTitle = new Set();
    const perService = {};
    const out = [];
    for (const it of all) {
      const hiddenAt = this.data.hidden[it.key];
      // Z historii wraca, gdy obejrzysz ją znowu; z konta – dopóki serwis ją pokazuje, nie wraca.
      if (hiddenAt && (it.source === 'account' || it.updatedAt <= hiddenAt)) continue;
      if (seenKey.has(it.key)) continue;
      if (it.title && seenTitle.has(titleKey(it))) continue;
      // Najwyżej cfg.perService pozycji z jednego serwisu (np. YouTube nie zasłania reszty).
      if ((perService[it.serviceId] || 0) >= cfg.perService) continue;
      perService[it.serviceId] = (perService[it.serviceId] || 0) + 1;
      seenKey.add(it.key);
      if (it.title) seenTitle.add(titleKey(it));
      const progress = it.progress ?? (it.duration ? Math.min(1, (it.position || 0) / it.duration) : null);
      out.push({ ...it, progress, resumeUrl: resumeUrl(it) });
      if (out.length >= limit) break;
    }
    return out;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}

// Okładki dla okna programu: pobrane raz, trzymane na dysku, podawane jako data: (CSP okna
// nie wpuszcza dowolnych adresów).
class Covers {
  constructor({ dir, fetchImpl = globalThis.fetch }) {
    this.dir = dir;
    this.fetch = fetchImpl;
    this.mem = new Map();
  }

  async get(url) {
    if (/^data:image\//.test(url)) return url; // okładka z własnego serwera (library.js) – już pobrana
    if (!httpsOrNull(url)) return null;
    if (this.mem.has(url)) return this.mem.get(url);
    const name = crypto.createHash('sha1').update(url).digest('hex');
    const file = path.join(this.dir, name);
    let buf = null;
    let mime = 'image/jpeg';
    try {
      buf = fs.readFileSync(file);
      mime = fs.readFileSync(file + '.type', 'utf8') || mime;
    } catch {
      try {
        const r = await this.fetch(url, { signal: AbortSignal.timeout(8000) });
        const type = (r.headers.get('content-type') || '').split(';')[0];
        if (r.ok && /^image\//.test(type)) {
          buf = Buffer.from(await r.arrayBuffer());
          if (buf.length > 3 * 1024 * 1024) buf = null;
          mime = type;
          if (buf) {
            fs.mkdirSync(this.dir, { recursive: true });
            fs.writeFileSync(file, buf);
            fs.writeFileSync(file + '.type', mime);
          }
        }
      } catch { /* brak okładki – kafelek pokaże logo serwisu */ }
    }
    const out = buf ? `data:${mime};base64,${buf.toString('base64')}` : null;
    this.mem.set(url, out);
    return out;
  }
}

module.exports = {
  ContinueStore,
  Covers,
  continueSettings,
  accountEnabled,
  urlKey,
  resumeUrl,
  isFinished,
  DEFAULT_SETTINGS,
  MIN_DURATION,
};
