// SPDX-License-Identifier: GPL-3.0-or-later
// Synchronizacja z serwerem WatchMeVod Sync (protokół 2, shared/sync-protocol-v2.md).
// Komputer ma pełną kopię u siebie i działa bez serwera; po połączeniu wysyła zmiany i pobiera cudze.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const R = require('./cloud-records');

const SYNC_EVERY_MS = 60e3;
const DEBOUNCE_MS = 2000;
const LOCAL_TIMEOUT_MS = 2500;
const REMOTE_TIMEOUT_MS = 10e3;
const FAILED_SKIP_MS = 5 * 60e3;
const SESSION_PUSH_EVERY_MS = 6 * 3600e3;
const PBKDF2_ITER = 600000;
const EXTRA_COOKIE_DOMAINS = { youtube: ['google.com'] }; // logowanie YouTube to konto Google

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

class CloudError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

// --- szyfrowanie logowań (zgodne z panelem www: PBKDF2-SHA256 + AES-256-GCM) ---
function deriveKek(password, salt, iter) {
  return new Promise((resolve, reject) =>
    crypto.pbkdf2(String(password).normalize('NFC'), salt, iter, 32, 'sha256', (e, k) => (e ? reject(e) : resolve(k))));
}

function seal(key, plain, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  return { iv: b64u(iv), ct: b64u(ct) };
}

function open(key, { iv, ct }, aad) {
  const buf = unb64u(ct);
  const d = crypto.createDecipheriv('aes-256-gcm', key, unb64u(iv));
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([d.update(buf.subarray(0, buf.length - 16)), d.final()]);
}

// Koperta z kluczem konta dla urządzenia łączonego kodem (protokół: shared/sync-protocol-v2.md, „Łączenie kodem”).
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const LINK_INFO = 'wmv-link-key v1';
const xPub = (raw) => crypto.createPublicKey({ key: Buffer.concat([X25519_SPKI, raw]), format: 'der', type: 'spki' });
const linkKek = (shared, epk, pub) => {
  if (shared.every((b) => b === 0)) throw new Error('bad_pub');
  return Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.concat([epk, pub]), LINK_INFO, 32));
};

function linkSeal(dek, pubB64, userCode) {
  const pub = unb64u(pubB64);
  if (pub.length !== 32) throw new Error('bad_pub');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('x25519');
  const epk = publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
  const kek = linkKek(crypto.diffieHellman({ privateKey, publicKey: xPub(pub) }), epk, pub);
  return { v: 1, epk: b64u(epk), ...seal(kek, dek, 'wmv-link-key:' + userCode) };
}

function linkOpen(privateKey, env, userCode) {
  const epk = unb64u(env.epk);
  const pub = crypto.createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).subarray(12);
  const kek = linkKek(crypto.diffieHellman({ privateKey, publicKey: xPub(epk) }), epk, pub);
  return open(kek, env, 'wmv-link-key:' + userCode);
}

async function wrapKey(dek, password) {
  const salt = crypto.randomBytes(16);
  const kek = await deriveKek(password, salt, PBKDF2_ITER);
  return { v: 1, salt: b64u(salt), iter: PBKDF2_ITER, ...seal(kek, dek, 'wmv-keyring') };
}

async function unwrapKey(ring, password) {
  const kek = await deriveKek(password, unb64u(ring.salt), ring.iter);
  return open(kek, ring, 'wmv-keyring');
}

class CloudSync {
  /**
   * settings: Settings, cont: ContinueStore, serviceIds: string[] | () => string[],
   * secrets: { load(): obj|null, save(obj) } – token i klucz (w Electronie przez safeStorage),
   * cookies: { export(serviceId) -> lista|null, import(serviceId, lista), has(serviceId) } – logowania do serwisów,
   * libraryAuth: async () => ({ jellyfin|plex: { kind, token, … } }) – logowanie do Plex/Jellyfin (library.js),
   *   idzie zaszyfrowane jako x:lib:<id>, żeby telefon, TV i panel mogły szukać w bibliotece,
   * onStatus(status)
   */
  constructor({ dir, settings, cont, serviceIds, secrets, cookies = null, libraryAuth = null, deviceName, onStatus = () => {}, fetchImpl = globalThis.fetch, now = Date.now }) {
    this.libraryAuth = libraryAuth;
    this.file = path.join(dir, 'cloud-state.json');
    this.settings = settings;
    this.cont = cont;
    this._serviceIds = serviceIds; // tablica albo funkcja (własne strony dochodzą w trakcie działania)
    this.secrets = secrets;
    this.cookies = cookies;
    this.deviceName = deviceName;
    this.onStatus = onStatus;
    this.fetch = fetchImpl;
    this.now = now;
    this.state = this.loadState();
    this.secret = secrets.load() || {};
    this.failedAt = new Map();
    this.running = null;
    this.again = false;
    this.timer = null;
    this.debounce = null;
    this.lastError = null;
    this.lastUrl = null;
    this.lastSync = this.state.lastSync || null;
    this.applying = false;
    settings.onChange(() => this.schedule());
    cont.onChange((ev) => { if (!ev?.libraryOnly) this.schedule(); });
  }

  // ---------- stan ----------
  loadState() {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { cursor: 0, offset: 0, shadow: {}, first: true, sessions: {}, ...s };
    } catch {
      return { cursor: 0, offset: 0, shadow: {}, first: true, sessions: {} };
    }
  }

  saveState() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  get cfg() {
    return this.settings.get().cloud || {};
  }

  get loggedIn() {
    return !!(this.secret.token && this.cfg.urls?.length);
  }

  status() {
    const c = this.cfg;
    return {
      loggedIn: this.loggedIn,
      urls: c.urls || [],
      serverName: c.serverName || null,
      user: c.user || null,
      sessions: c.sessions !== false,
      canSessions: !!this.secret.dek,
      usingUrl: this.lastUrl,
      lastSync: this.lastSync,
      error: this.lastError,
      syncing: !!this.running,
    };
  }

  emit() {
    this.onStatus(this.status());
  }

  // ---------- sieć ----------
  async request(url, method, p, body, { token = this.secret.token, timeout } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    let r;
    try {
      r = await this.fetch(url + p, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout || (R.isLocalUrl(url) ? LOCAL_TIMEOUT_MS : REMOTE_TIMEOUT_MS)),
      });
    } catch {
      throw new CloudError('network');
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new CloudError(data.error || `http_${r.status}`, r.status);
    return data;
  }

  // Ten sam serwer pod pierwszym działającym adresem (w domu – lokalny, poza domem – domena).
  async call(method, p, body, opts) {
    const urls = R.orderUrls(this.cfg.urls || [], {
      recentlyFailed: new Set([...this.failedAt].filter(([, t]) => this.now() - t < FAILED_SKIP_MS).map(([u]) => u)),
    });
    let last = new CloudError('no_address');
    for (const url of urls) {
      try {
        if (url !== this.lastUrl && this.cfg.serverId) {
          const info = await this.request(url, 'GET', '/v2/info', undefined, { token: null });
          if (info.serverId !== this.cfg.serverId) throw new CloudError('other_server');
        }
        const out = await this.request(url, method, p, body, opts);
        this.failedAt.delete(url);
        this.lastUrl = url;
        return out;
      } catch (e) {
        last = e;
        if (e.code !== 'network' && e.code !== 'other_server') throw e;
        this.failedAt.set(url, this.now());
      }
    }
    this.lastUrl = null;
    throw last;
  }

  // ---------- konto ----------
  // Sprawdza adres i zwraca informacje o serwerze (setup: brak kont).
  async probe(text) {
    const urls = String(text || '').split(/[\s,]+/).map(R.normalizeUrl).filter(Boolean);
    if (!urls.length) throw new CloudError('bad_address');
    let last;
    for (const url of urls) {
      try {
        const info = await this.request(url, 'GET', '/v2/info', undefined, { token: null, timeout: REMOTE_TIMEOUT_MS });
        if (info.app !== 'WatchMeVod-Sync') throw new CloudError('not_wmv');
        return { ...info, url, urls: [...new Set([...urls, ...(info.urls || []).map(R.normalizeUrl).filter(Boolean)])] };
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }

  async login(addressText, username, password) {
    const info = await this.probe(addressText);
    if (info.setup) throw new CloudError('needs_setup');
    const r = await this.request(info.url, 'POST', '/v2/login', { username, password, deviceName: this.deviceName, kind: 'pc' }, { token: null, timeout: REMOTE_TIMEOUT_MS });
    // Inny serwer albo inne konto niż poprzednio: zaczynamy uzgadnianie od zera (dane lokalne zostają).
    const prev = this.cfg;
    if (prev.serverId !== info.serverId || prev.user?.id !== r.user.id) {
      this.state = { cursor: 0, offset: 0, shadow: {}, first: true, sessions: {} };
      this.saveState();
    }
    this.secret = { token: r.token, deviceId: r.deviceId };
    this.lastUrl = info.url;
    this.settings.update({
      cloud: { ...prev, urls: info.urls, serverId: info.serverId, serverName: info.name, user: r.user, sessions: prev.sessions !== false },
    });
    try {
      this.secret.dek = b64u(await this.ensureKey(info.url, r.token, password));
    } catch {
      /* bez klucza: synchronizacja działa, tylko logowania do serwisów nie */
    }
    this.secrets.save(this.secret);
    this.lastError = null;
    this.start();
    await this.syncNow().catch(() => {});
    return this.status();
  }

  async ensureKey(url, token, password) {
    const { keyring } = await this.request(url, 'GET', '/v2/keyring', undefined, { token });
    if (keyring) return unwrapKey(keyring, password);
    const dek = crypto.randomBytes(32);
    try {
      await this.request(url, 'PUT', '/v2/keyring', { keyring: await wrapKey(dek, password) }, { token });
      return dek;
    } catch (e) {
      if (e.code !== 'keyring_exists') throw e;
      const again = await this.request(url, 'GET', '/v2/keyring', undefined, { token });
      return unwrapKey(again.keyring, password);
    }
  }

  async logout({ remote = true } = {}) {
    if (remote && this.secret.token) await this.call('POST', '/v2/logout', {}).catch(() => {});
    this.stop();
    this.secret = {};
    this.secrets.save(null);
    const c = this.cfg;
    this.settings.update({ cloud: { urls: c.urls || [], serverId: c.serverId, serverName: c.serverName, sessions: c.sessions } });
    this.lastError = null;
    this.emit();
    return this.status();
  }

  setUrls(text) {
    const urls = String(text || '').split(/[\s,]+/).map(R.normalizeUrl).filter(Boolean);
    if (!urls.length) throw new CloudError('bad_address');
    this.settings.update({ cloud: { ...this.cfg, urls: [...new Set(urls)] } });
    this.failedAt.clear();
    this.schedule(0);
    return this.status();
  }

  setSessions(on) {
    this.settings.update({ cloud: { ...this.cfg, sessions: !!on } });
    if (on) this.schedule(0);
    return this.status();
  }

  // Zatwierdzenie kodu z telewizora.
  async checkLink(userCode) {
    return this.call('POST', '/v2/link/check', { userCode });
  }

  // Gdy urządzenie podało klucz publiczny, a ten komputer zna klucz konta, przekazuje go w kopercie –
  // telewizor połączony kodem też otworzy wtedy logowania (własne strony, Plex/Jellyfin).
  async approveLink(userCode) {
    const c = await this.checkLink(userCode);
    const dek = this.dek;
    const key = c.pub && dek ? linkSeal(dek, c.pub, c.userCode || userCode) : undefined;
    return this.call('POST', '/v2/link/approve', { userCode, key });
  }

  // ---------- aktualizacje (pliki wgrane na serwer, shared/sync-protocol-v2.md) ----------
  async updateInfo(app) {
    return this.call('GET', `/v2/updates/${app}`);
  }

  // Pobiera plik do dest (przez .part) pod adresem, który właśnie odpowiedział; zwraca jego SHA-256.
  async downloadUpdate(app, version, dest, onProgress = () => {}) {
    const url = this.lastUrl || (this.cfg.urls || [])[0];
    if (!url) throw new CloudError('no_address');
    let r;
    try {
      r = await this.fetch(`${url}/v2/updates/${app}/${encodeURIComponent(version)}`, { headers: { authorization: `Bearer ${this.secret.token}` } });
    } catch {
      throw new CloudError('network');
    }
    if (!r.ok || !r.body) throw new CloudError(`http_${r.status}`, r.status);
    const total = Number(r.headers.get('content-length')) || 0;
    const part = dest + '.part';
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(part, { mode: 0o755 });
    let done = 0;
    try {
      for await (const chunk of r.body) {
        hash.update(chunk);
        done += chunk.length;
        if (!out.write(chunk)) await new Promise((res) => out.once('drain', res));
        onProgress(done, total);
      }
      await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
    } catch (e) {
      out.destroy();
      fs.rmSync(part, { force: true });
      throw e.code ? e : new CloudError('network');
    }
    fs.renameSync(part, dest);
    return hash.digest('hex');
  }

  // ---------- pętla ----------
  start() {
    if (!this.loggedIn || this.timer) return;
    this.timer = setInterval(() => this.syncNow().catch(() => {}), SYNC_EVERY_MS);
    this.timer.unref?.();
    this.schedule(0);
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.debounce);
    this.timer = null;
    this.debounce = null;
  }

  schedule(delay = DEBOUNCE_MS) {
    if (!this.loggedIn || this.applying) return;
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.syncNow().catch(() => {}), delay);
    this.debounce.unref?.();
  }

  async syncNow() {
    if (!this.loggedIn) return this.status();
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.cycle()
      .then(() => {
        this.lastError = null;
      })
      .catch((e) => {
        this.lastError = e.code || e.message;
        if (e.status === 401) return this.logout({ remote: false }).then(() => {
          this.lastError = 'unauthorized';
        });
      })
      .finally(() => {
        this.running = null;
        this.emit();
        if (this.again) {
          this.again = false;
          this.schedule(0);
        }
      });
    this.emit();
    await this.running;
    return this.status();
  }

  async cycle() {
    const st = this.state;
    const s = this.settings.get();
    const local = R.localRecords(s, this.cont.data, this.serviceIds);
    const now = this.now() + (st.offset || 0);
    const changes = R.diff(local, st.shadow, { now, first: st.first });
    const sentForget = new Set(st.forget || []);
    changes.push(...(await this.sessionChanges(now, sentForget)));

    const res = await this.call('POST', '/v2/sync', { cursor: st.first ? 0 : st.cursor, changes });
    st.offset = res.time - this.now();
    const me = this.secret.deviceId || res.deviceId;
    for (const c of changes) st.shadow[c.k] = shadowOf({ ...c, d: me });

    if (res.full) {
      // Serwer nie zna naszego kursora: jego zbiór jest pełny – reszta cienia jest nieaktualna.
      const keep = new Set([...res.changes.map((r) => r.k), ...changes.map((c) => c.k)]);
      for (const k of Object.keys(st.shadow)) if (!keep.has(k)) delete st.shadow[k];
    }
    const winners = res.changes.filter((r) => R.wins(r, st.shadow[r.k]));
    for (const r of winners) st.shadow[r.k] = shadowOf(r);
    st.cursor = res.cursor;
    st.first = false;
    st.forget = (st.forget || []).filter((id) => !sentForget.has(id));
    Object.assign(st.sessions, this.pendingMarks);
    this.lastSync = st.lastSync = this.now();
    this.saveState();
    this.applyWinners(winners);
    await this.restoreSessions();
  }

  applyWinners(winners) {
    if (!winners.length) return;
    const r = R.applyRemote(winners, { settings: this.settings.get(), cont: this.cont.data });
    this.applying = true;
    try {
      if (r.settingsPatch) this.settings.update(r.settingsPatch, { fromSync: true });
      if (r.contChanged) this.cont.changed();
    } finally {
      this.applying = false;
    }
  }

  get serviceIds() {
    return typeof this._serviceIds === 'function' ? this._serviceIds() : this._serviceIds;
  }

  // ---------- logowania do serwisów (x:) ----------
  get dek() {
    return this.secret.dek ? unb64u(this.secret.dek) : null;
  }

  async sessionChanges(now, sentForget = new Set(this.state.forget || [])) {
    const out = [];
    for (const id of sentForget) {
      out.push({ k: `x:${id}`, del: true, t: now });
      if (id === 'plex' || id === 'jellyfin') out.push({ k: `x:lib:${id}`, del: true, t: now });
    }
    this.pendingMarks = {};
    if (!this.cookies || !this.dek || this.cfg.sessions === false) return out;
    for (const id of this.serviceIds) {
      if (sentForget.has(id)) continue;
      let list;
      try {
        list = await this.cookies.export(id);
      } catch {
        continue;
      }
      const mark = this.state.sessions[id] || {};
      if (!list || !list.length) continue;
      const h = R.hash(list.map((c) => [c.domain, c.path, c.name, c.value]));
      if (h === mark.h) continue;
      if (mark.at && now - mark.at < SESSION_PUSH_EVERY_MS && mark.h) continue; // ciasteczka zmieniają się często
      const k = `x:${id}`;
      out.push({ k, v: { v: 1, at: now, ...seal(this.dek, Buffer.from(JSON.stringify(list)), k) }, t: now });
      this.pendingMarks[id] = { h, at: now };
    }
    if (this.libraryAuth) {
      let known = {};
      try {
        known = (await this.libraryAuth()) || {};
      } catch { /* serwer niedostępny – następnym razem */ }
      for (const [id, auth] of Object.entries(known)) {
        if (sentForget.has(id)) continue;
        const name = `lib:${id}`;
        const h = R.hash(auth);
        if (h === (this.state.sessions[name] || {}).h) continue;
        const k = `x:${name}`;
        out.push({ k, v: { v: 1, at: now, ...seal(this.dek, Buffer.from(JSON.stringify(auth)), k) }, t: now });
        this.pendingMarks[name] = { h, at: now };
      }
    }
    return out;
  }

  // Logowanie do Plex/Jellyfin z innego komputera (x:lib:<id>), gdy tutaj nikt się jeszcze nie zalogował.
  libraryLogin(id) {
    const k = `x:lib:${id}`;
    const sh = this.state.shadow[k];
    if (!this.dek || !sh || sh.del || !sh.v) return null;
    try {
      return JSON.parse(open(this.dek, sh.v, k).toString('utf8'));
    } catch {
      return null;
    }
  }

  // Wylogowanie z serwisu na tym komputerze: zapisane logowanie znika też z serwera
  // (inne komputery już zalogowane zostają zalogowane).
  forgetSession(id) {
    if (!this.loggedIn) return;
    delete this.state.sessions[id];
    delete this.state.sessions[`lib:${id}`];
    this.state.forget = [...new Set([...(this.state.forget || []), id])];
    this.saveState();
    this.schedule(0);
  }

  // Wgrywa logowanie z serwera tylko tam, gdzie ten komputer nie jest zalogowany.
  async restoreSessions() {
    if (!this.cookies || !this.dek || this.cfg.sessions === false) return;
    for (const [k, sh] of Object.entries(this.state.shadow)) {
      if (!k.startsWith('x:') || sh.del || !sh.v) continue;
      const id = k.slice(2);
      if (!this.serviceIds.includes(id)) continue;
      const mark = this.state.sessions[id] || {};
      if (mark.restored === sh.h) continue;
      try {
        const list = JSON.parse(open(this.dek, sh.v, k).toString('utf8'));
        if (await this.cookies.has(id, list)) {
          this.state.sessions[id] = { ...mark, restored: sh.h };
          this.saveState();
          continue;
        }
        await this.cookies.import(id, list);
        this.state.sessions[id] = { h: R.hash(list.map((c) => [c.domain, c.path, c.name, c.value])), at: this.now(), restored: sh.h };
      } catch {
        this.state.sessions[id] = { ...mark, restored: sh.h }; // inny klucz albo uszkodzone – nie próbujemy w kółko
      }
      this.saveState();
    }
  }
}

// Cień: skrót wartości i czas. Wartość trzymamy tylko dla logowań (potrzebna do wgrania) –
// reszta i tak jest w ustawieniach i w „Oglądaj dalej”.
function shadowOf(r) {
  const out = { t: r.t, d: r.d };
  if (r.del) out.del = true;
  else {
    out.h = R.hash(r.v);
    if (r.k.startsWith('x:')) out.v = r.v;
  }
  return out;
}

module.exports = { CloudSync, CloudError, wrapKey, unwrapKey, seal, open, linkSeal, linkOpen, EXTRA_COOKIE_DOMAINS };
