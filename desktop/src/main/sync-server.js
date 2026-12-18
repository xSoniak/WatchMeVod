// SPDX-License-Identifier: GPL-3.0-or-later
// Synchronizacja PC <-> Android TV w sieci lokalnej. Protokół: shared/sync-protocol.md
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const os = require('node:os');
const { SYNCED } = require('./settings');
const { cleanSites } = require('./sites');

const PAIR_TTL_MS = 10 * 60e3;
const MAX_PAIR_FAILS = 5;
const MAX_BODY = 64 * 1024;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

// Ostatni zapis wygrywa: zwraca łatkę do zastosowania lokalnie albo null.
const validPerService = (n) => Number.isInteger(n) && n >= 1 && n <= 5;

function mergeState(local, incoming) {
  if (!incoming || typeof incoming.updatedAt !== 'number') return null;
  if (incoming.updatedAt <= (local.updatedAt || 0)) return null;
  const patch = { updatedAt: incoming.updatedAt };
  for (const k of SYNCED) if (k in incoming) patch[k] = incoming[k];
  if (patch.myPlatforms && !Array.isArray(patch.myPlatforms)) return null;
  if ('continuePerService' in patch && !validPerService(patch.continuePerService)) delete patch.continuePerService;
  return patch;
}

class SyncServer {
  constructor({ settings, appVersion, onPaired, getContinue = () => [] }) {
    this.settings = settings;
    this.getContinue = getContinue;
    this.appVersion = appVersion;
    this.onPaired = onPaired || (() => {});
    this.server = null;
    this.pairing = null; // { code, expires, fails }
  }

  status() {
    const s = this.settings.get().sync;
    return {
      running: !!this.server,
      port: s.port,
      addresses: lanAddresses(),
      pairingCode: this.pairing && Date.now() < this.pairing.expires ? this.pairing.code : null,
      pairingExpires: this.pairing?.expires || null,
      devices: s.devices.map(({ name, pairedAt, id }) => ({ id, name, pairedAt })),
    };
  }

  newPairingCode() {
    this.pairing = {
      code: String(crypto.randomInt(0, 1e6)).padStart(6, '0'),
      expires: Date.now() + PAIR_TTL_MS,
      fails: 0,
    };
    return this.status();
  }

  removeDevice(id) {
    const s = this.settings.get().sync;
    this.settings.update({ sync: { devices: s.devices.filter((d) => d.id !== id) } });
  }

  async start() {
    if (this.server) return this.status();
    const { port } = this.settings.get().sync;
    this.server = http.createServer((req, res) => this.handle(req, res).catch((e) => send(res, 500, { error: e.message })));
    await new Promise((resolve, reject) => {
      this.server.once('error', (e) => {
        this.server = null;
        reject(e);
      });
      this.server.listen(port, '0.0.0.0', resolve);
    });
    return this.status();
  }

  async stop() {
    if (!this.server) return;
    const srv = this.server;
    this.server = null;
    const closed = new Promise((r) => srv.close(r));
    srv.closeAllConnections(); // keep-alive z klientów nie blokuje zamknięcia
    await closed;
    this.pairing = null;
  }

  authorized(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return false;
    const h = sha256(m[1]);
    return this.settings.get().sync.devices.some((d) => crypto.timingSafeEqual(Buffer.from(d.tokenHash), Buffer.from(h)));
  }

  stateForClient() {
    const s = this.settings.get();
    const out = { version: 1, updatedAt: s.updatedAt };
    for (const k of SYNCED) out[k] = s[k];
    return out;
  }

  async handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/v1/info') {
      return send(res, 200, { app: 'WatchMeVod', version: this.appVersion, host: os.hostname(), protocol: 1 });
    }
    if (req.method === 'POST' && url.pathname === '/v1/pair') {
      const body = await readJson(req);
      const p = this.pairing;
      if (!p || Date.now() > p.expires) return send(res, 403, { error: 'pairing_closed' });
      if (String(body.code) !== p.code) {
        if (++p.fails >= MAX_PAIR_FAILS) this.pairing = null;
        return send(res, 403, { error: 'bad_code' });
      }
      this.pairing = null;
      const token = crypto.randomBytes(32).toString('base64url');
      const device = {
        id: crypto.randomUUID(),
        name: String(body.deviceName || 'Device').slice(0, 60),
        tokenHash: sha256(token),
        pairedAt: Date.now(),
      };
      const s = this.settings.get().sync;
      this.settings.update({ sync: { devices: [...s.devices, device] } });
      this.onPaired(device);
      return send(res, 200, { token, state: this.stateForClient() });
    }
    // „Oglądaj dalej” dla TV (tylko odczyt). Bez okładek w data: – TV pobiera je sam z adresów https.
    if (req.method === 'GET' && url.pathname === '/v1/continue') {
      if (!this.authorized(req)) return send(res, 401, { error: 'unauthorized' });
      const items = this.getContinue().map((it) => ({
        key: it.key,
        serviceId: it.serviceId,
        title: it.title,
        subtitle: it.subtitle,
        image: it.image,
        url: it.resumeUrl || it.url,
        progress: it.progress,
        updatedAt: it.updatedAt,
      }));
      return send(res, 200, { items });
    }
    // Własne strony z kafelka „+” (tylko odczyt): TV i telefon bez serwera synchronizacji pokazują je u siebie.
    if (req.method === 'GET' && url.pathname === '/v1/sites') {
      if (!this.authorized(req)) return send(res, 401, { error: 'unauthorized' });
      const items = cleanSites(this.settings.get().customSites).map(({ id, name, url: u, color, icon }) => ({ id, name, url: u, color, icon: icon || null }));
      return send(res, 200, { items });
    }
    if (url.pathname === '/v1/state') {
      if (!this.authorized(req)) return send(res, 401, { error: 'unauthorized' });
      if (req.method === 'GET') return send(res, 200, this.stateForClient());
      if (req.method === 'PUT') {
        const patch = mergeState(this.settings.get(), await readJson(req));
        if (patch) this.settings.update(patch, { fromSync: true });
        return send(res, 200, this.stateForClient());
      }
    }
    return send(res, 404, { error: 'not_found' });
  }
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('body_too_large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('bad_json'));
      }
    });
    req.on('error', reject);
  });
}

module.exports = { SyncServer, mergeState, lanAddresses };
