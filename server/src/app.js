// SPDX-License-Identifier: GPL-3.0-or-later
// Serwer synchronizacji WatchMeVod: konta, urządzenia, rekordy (protokół 2) i panel www.
// Protokół: shared/sync-protocol-v2.md. Serwer tylko przechowuje dane – nic nie odtwarza.
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Db } = require('./db');
const records = require('./records');
const A = require('./auth');
const { JustWatch, JustWatchError } = require('./justwatch');
const { findSiteIcon } = require('./site-icon');
const { publicUrl } = require('./net-guard');
const { Updates } = require('./updates');
const { ImdbEpisodes, parseImdbId } = require('./imdb-episodes');

const STREAM = Symbol('stream');

const MAX_BODY = 4 * 1024 * 1024;
const KINDS = new Set(['pc', 'tv', 'phone', 'web']);
const SEEN_EVERY_MS = 3600e3;
const GC_EVERY_MS = 24 * 3600e3;

const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/watch.js': ['watch.js', 'text/javascript; charset=utf-8'],
  '/i18n.js': ['i18n.js', 'text/javascript; charset=utf-8'],
  '/pl.js': ['pl.js', 'text/javascript; charset=utf-8'],
  '/wmv-crypto.js': ['wmv-crypto.js', 'text/javascript; charset=utf-8'],
};

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function createApp({ dataDir, updatesDir, version = '0.0.0', name = 'WatchMeVod', publicUrls = [], trustProxy = false, webDir, sharedDir, now = Date.now, fetchImpl = globalThis.fetch, urlGuard = publicUrl }) {
  const db = new Db(dataDir);
  const limiter = new A.Limiter({ now });
  const links = new A.Links({ now });
  webDir ||= path.join(__dirname, '..', 'web');
  const servicesFile = [sharedDir, path.join(__dirname, '..', 'shared'), path.join(__dirname, '..', '..', 'shared')]
    .filter(Boolean)
    .map((d) => path.join(d, 'services.json'))
    .find((f) => fs.existsSync(f));
  let lastGc = 0;
  // shared/tonight.js – ta sama logika „Na wieczór” co w aplikacji na komputer.
  const tonight = servicesFile && fs.existsSync(path.join(path.dirname(servicesFile), 'tonight.js'))
    ? require(path.join(path.dirname(servicesFile), 'tonight.js')) : null;
  const translateFile = servicesFile && path.join(path.dirname(servicesFile), 'translate.js');
  const translate = translateFile && fs.existsSync(translateFile) ? require(translateFile) : null;
  const jw = new JustWatch({ servicesFile, tonight, translate, fetchImpl, now });
  const tonightSeen = new Map(); // userId -> ostatnio pokazane tytuły (żeby kolejne losowanie dało inne)
  const pairSeen = new Map(); // userId|para|kryteria -> propozycje „dla dwojga” już pokazane
  const webCalls = new Map(); // userId -> czasy zapytań do JustWatch (ostatnia minuta)
  // Pliki aplikacji do aktualizacji (wgrywane przy wydaniu): <dane>/updates.
  const updates = new Updates(updatesDir || path.join(dataDir, 'updates'));
  const imdbEpisodes = new ImdbEpisodes({ dataDir, fetchImpl, now });

  // Wersja w przeglądarce: zapytania do JustWatch tylko dla zalogowanych, najwyżej 30 na minutę.
  async function viaJustWatch(req, fn) {
    const { user } = auth(req);
    const t = now();
    const recent = (webCalls.get(user.id) || []).filter((x) => t - x < 60e3);
    if (recent.length >= 30) throw new HttpError(429, 'too_many_requests');
    recent.push(t);
    webCalls.set(user.id, recent);
    try {
      return await fn(new URL(req.url, 'http://x').searchParams);
    } catch (e) {
      if (e instanceof JustWatchError) throw new HttpError(502, e.code);
      throw e;
    }
  }

  const clientIp = (req) => {
    if (trustProxy) {
      const cf = req.headers['cf-connecting-ip'];
      if (cf) return String(cf);
      const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (xff) return xff;
    }
    return req.socket.remoteAddress || '?';
  };

  function auth(req) {
    const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization || '');
    if (!m) throw new HttpError(401, 'unauthorized');
    const dev = db.deviceByTokenHash(A.sha256(m[1]));
    const user = dev && db.user(dev.userId);
    if (!user) throw new HttpError(401, 'unauthorized');
    if (now() - (dev.lastSeen || 0) > SEEN_EVERY_MS) db.putDevice({ ...dev, lastSeen: now(), ip: clientIp(req) });
    return { dev, user };
  }

  function admin(req) {
    const a = auth(req);
    if (!a.user.admin) throw new HttpError(403, 'forbidden');
    return a;
  }

  function issueDevice(user, { deviceName, kind }) {
    const token = A.newToken();
    const dev = {
      id: crypto.randomUUID(),
      userId: user.id,
      name: String(deviceName || 'Device').trim().slice(0, 60) || 'Device',
      kind: KINDS.has(kind) ? kind : 'pc',
      tokenHash: A.sha256(token),
      createdAt: now(),
      lastSeen: now(),
    };
    db.putDevice(dev);
    return { token, deviceId: dev.id, user: publicUser(user) };
  }

  const publicUser = (u) => ({ id: u.id, name: u.name, admin: !!u.admin });
  const publicDevice = (d, self) => ({ id: d.id, name: d.name, kind: d.kind, createdAt: d.createdAt, lastSeen: d.lastSeen || null, current: d.id === self });

  function newUser(username, password, isAdmin) {
    if (!A.validUsername(username)) throw new HttpError(400, 'bad_username');
    if (!A.validPassword(password)) throw new HttpError(400, 'weak_password');
    if (db.userByName(username)) throw new HttpError(409, 'user_exists');
    const u = { id: crypto.randomUUID(), name: username.trim(), pw: A.hashPassword(password), admin: !!isAdmin, createdAt: now() };
    db.putUser(u);
    return u;
  }

  // Bez starego hasła nie da się odszyfrować kluczy: zapisane logowania do serwisów przepadają.
  function dropEncrypted(userId) {
    const store = db.records(userId);
    store.keyring = null;
    for (const r of Object.values(store.records)) {
      if (r.k.startsWith('x:') && !r.del) store.records[r.k] = { k: r.k, t: now(), d: 'server', del: true, s: ++store.seq };
    }
    db.touchUser(userId);
  }

  const routes = [
    ['GET', /^\/v2\/info$/, () => ({
      app: 'WatchMeVod-Sync',
      protocol: 2,
      version,
      serverId: db.serverId,
      name,
      setup: db.users().length === 0,
      urls: publicUrls,
      time: now(),
    })],

    // Pierwsze uruchomienie: pierwsze konto jest administratorem.
    ['POST', /^\/v2\/setup$/, (req, body) => {
      if (db.users().length) throw new HttpError(409, 'already_setup');
      const u = newUser(body.username, body.password, true);
      return issueDevice(u, body);
    }],

    ['POST', /^\/v2\/login$/, (req, body) => {
      const ip = clientIp(req);
      const nameKey = 'u:' + String(body.username || '').toLowerCase();
      if (limiter.blocked('ip:' + ip, nameKey)) throw new HttpError(429, 'too_many_attempts');
      const u = db.userByName(body.username);
      const ok = A.verifyPassword(String(body.password || ''), u ? u.pw : A.DUMMY) && !!u;
      if (!ok) {
        limiter.fail('ip:' + ip, nameKey);
        throw new HttpError(403, 'bad_credentials');
      }
      limiter.reset(nameKey);
      return issueDevice(u, body);
    }],

    ['POST', /^\/v2\/logout$/, (req) => {
      const { dev } = auth(req);
      db.deleteDevice(dev.id);
      return { ok: true };
    }],

    ['GET', /^\/v2\/me$/, (req) => {
      const { dev, user } = auth(req);
      return { user: publicUser(user), deviceId: dev.id, devices: db.devices(user.id).map((d) => publicDevice(d, dev.id)) };
    }],

    ['DELETE', /^\/v2\/devices\/([0-9a-f-]{36})$/, (req, _b, [id]) => {
      const { user } = auth(req);
      const d = db.device(id);
      if (!d || d.userId !== user.id) throw new HttpError(404, 'not_found');
      db.deleteDevice(id);
      return { ok: true };
    }],

    ['POST', /^\/v2\/password$/, (req, body) => {
      const { user } = auth(req);
      if (!A.verifyPassword(String(body.oldPassword || ''), user.pw)) throw new HttpError(403, 'bad_credentials');
      if (!A.validPassword(body.newPassword)) throw new HttpError(400, 'weak_password');
      db.putUser({ ...user, pw: A.hashPassword(body.newPassword) });
      const store = db.records(user.id);
      // Klient przepakowuje klucz nowym hasłem; bez tego zaszyfrowane dane przepadają.
      if (validKeyring(body.keyring)) store.keyring = body.keyring;
      else if (store.keyring) dropEncrypted(user.id);
      db.touchUser(user.id);
      return { ok: true };
    }],

    // Klucz do szyfrowania logowań, zapakowany hasłem użytkownika (serwer go nie odczyta).
    ['GET', /^\/v2\/keyring$/, (req) => {
      const { user } = auth(req);
      return { keyring: db.records(user.id).keyring || null };
    }],

    ['PUT', /^\/v2\/keyring$/, (req, body) => {
      const { user } = auth(req);
      const store = db.records(user.id);
      if (!validKeyring(body.keyring)) throw new HttpError(400, 'bad_keyring');
      // Telefon i panel zakładają klucz hasłem wpisanym w tej chwili – serwer sprawdza, że to hasło konta
      // (inaczej klucz byłby zapakowany złym hasłem i nikt by go nie otworzył).
      if (body.password !== undefined && !A.verifyPassword(String(body.password), user.pw)) throw new HttpError(403, 'bad_credentials');
      if (store.keyring && !body.replace) throw new HttpError(409, 'keyring_exists');
      store.keyring = body.keyring;
      db.touchUser(user.id);
      return { keyring: store.keyring };
    }],

    // --- łączenie telewizora kodem ---
    ['POST', /^\/v2\/link\/start$/, (req, body) => {
      // pub: jednorazowy klucz publiczny X25519 urządzenia (32 B, base64url) – zatwierdzający może pod nim
      // przekazać klucz konta (koperta „key” w odpowiedzi poll); serwer jej nie otworzy.
      const pub = typeof body.pub === 'string' && /^[A-Za-z0-9_-]{43}$/.test(body.pub) ? body.pub : null;
      const l = links.start({ deviceName: body.deviceName, kind: body.kind || 'tv', pub });
      if (!l) throw new HttpError(503, 'busy');
      return l;
    }],

    ['POST', /^\/v2\/link\/poll$/, (req, body) => {
      const r = links.poll(String(body.pollId || ''));
      if (r.state === 'gone') throw new HttpError(410, 'expired');
      if (r.state === 'pending') return { pending: true };
      return r.result;
    }],

    ['POST', /^\/v2\/link\/check$/, (req, body) => {
      auth(req);
      const l = links.find(body.userCode);
      if (!l) throw new HttpError(404, 'bad_code');
      return { deviceName: l.deviceName, kind: l.kind, userCode: l.userCode, pub: l.pub };
    }],

    ['POST', /^\/v2\/link\/approve$/, (req, body) => {
      const { user } = auth(req);
      const l = links.find(body.userCode);
      if (!l) throw new HttpError(404, 'bad_code');
      const k = body.key;
      const key = l.pub && k && typeof k === 'object' && k.v === 1 &&
        [k.epk, k.iv, k.ct].every((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(x))
        ? { v: 1, epk: k.epk, iv: k.iv, ct: k.ct } : undefined;
      l.result = { ...issueDevice(user, l), ...(key ? { key } : {}) };
      return { ok: true, deviceName: l.deviceName, keyed: !!key };
    }],

    // --- synchronizacja ---
    ['POST', /^\/v2\/sync$/, (req, body) => {
      const { dev, user } = auth(req);
      const store = db.records(user.id);
      const t = now();
      if (t - lastGc > GC_EVERY_MS) {
        lastGc = t;
        for (const u of db.users()) records.gc(db.records(u.id), t);
      }
      const changes = Array.isArray(body.changes) ? body.changes : [];
      const accepted = records.apply(store, changes, { now: t, deviceId: dev.id });
      if (accepted) db.touchUser(user.id);
      return { ...records.since(store, body.cursor), accepted, time: t, deviceId: dev.id };
    }],

    // --- aktualizacje aplikacji (tv | phone | pc) ---
    ['GET', /^\/v2\/updates\/(tv|phone|pc)$/, async (req, _b, [app]) => {
      auth(req);
      const u = await updates.latest(app);
      return u ? { app, version: u.version, size: u.size, sha256: u.sha256, name: u.name } : { app, version: null };
    }],
    ['GET', /^\/v2\/updates\/(tv|phone|pc)\/(\d{1,4}\.\d{1,4}\.\d{1,4})$/, (req, _b, [app, ver]) => {
      auth(req);
      const f = updates.file(app, ver);
      if (!f) throw new HttpError(404, 'not_found');
      return { [STREAM]: f };
    }],

    // --- administracja ---
    ['GET', /^\/v2\/admin\/users$/, (req) => {
      admin(req);
      return { users: db.users().map((u) => ({ ...publicUser(u), createdAt: u.createdAt, devices: db.devices(u.id).length })) };
    }],

    ['POST', /^\/v2\/admin\/users$/, (req, body) => {
      admin(req);
      return publicUser(newUser(body.username, body.password, !!body.admin));
    }],

    ['POST', /^\/v2\/admin\/users\/([0-9a-f-]{36})\/password$/, (req, body, [id]) => {
      admin(req);
      const u = db.user(id);
      if (!u) throw new HttpError(404, 'not_found');
      if (!A.validPassword(body.password)) throw new HttpError(400, 'weak_password');
      db.putUser({ ...u, pw: A.hashPassword(body.password) });
      dropEncrypted(id);
      return { ok: true };
    }],

    ['GET', /^\/v2\/web\/search$/, (req) => viaJustWatch(req, async (q) => ({
      results: await jw.search(q.get('q'), q.get('country'), q.get('language')),
    }))],

    // Oceny wszystkich odcinków serialu z oficjalnych zbiorów IMDb + opcjonalne tytuły odcinków z JustWatch.
    ['GET', /^\/v2\/episodes$/, (req) => viaJustWatch(req, async (q) => {
      const imdbId = String(q.get('imdb') || '').trim();
      if (!parseImdbId(imdbId)) throw new HttpError(400, 'bad_imdb');
      const jwId = String(q.get('jw') || '').trim();
      const country = q.get('country');
      const language = q.get('language');
      const [imdbRes, jwEps] = await Promise.all([
        imdbEpisodes.get(imdbId).catch(() => { throw new HttpError(502, 'episodes_unavailable'); }),
        /^[a-z]{1,4}\d{1,12}$/i.test(jwId) ? jw.episodes(jwId, country, language).catch(() => []) : Promise.resolve([]),
      ]);
      const titles = new Map();
      for (const e of jwEps) {
        if (e.title) titles.set(`${e.season}:${e.episode}`, e.title);
      }
      const bySeason = new Map();
      const put = (s, epObj) => {
        let list = bySeason.get(s);
        if (!list) { list = new Map(); bySeason.set(s, list); }
        list.set(epObj.episode, epObj);
      };
      for (const e of imdbRes.episodes) {
        put(e.season, {
          episode: e.episode,
          rating: e.rating,
          votes: e.votes,
          title: titles.get(`${e.season}:${e.episode}`) || '',
        });
      }
      // Dołóż nieocenione odcinki z JustWatch tylko w sezonach (lub gdy serial ma jakiekolwiek odcinki).
      for (const e of jwEps) {
        const list = bySeason.get(e.season);
        if (!list || !list.has(e.episode)) {
          put(e.season, { episode: e.episode, rating: null, votes: 0, title: e.title || '' });
        }
      }
      const seasons = [...bySeason.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([season, map]) => ({
          season,
          episodes: [...map.values()].sort((a, b) => a.episode - b.episode),
        }));
      return { source: 'imdb', imdbId, updatedAt: imdbRes.updatedAt, seasons };
    })],

    // „Na wieczór”: mine = moje platformy (panel zna je z ustawień), a+b = „dla dwojga”, reszta to kryteria.
    ['GET', /^\/v2\/web\/tonight\/options$/, (req) => {
      auth(req);
      if (!tonight) throw new HttpError(404, 'not_found');
      return { genres: tonight.GENRES, types: tonight.TYPES, years: tonight.YEARS, lengths: tonight.LENGTHS };
    }],
    ['GET', /^\/v2\/web\/tonight$/, (req) => viaJustWatch(req, async (q) => {
      if (!tonight) throw new HttpError(404, 'not_found');
      const list = (k) => String(q.get(k) || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 60);
      const mine = new Set(list('mine'));
      const packages = jw.packagesOf(mine);
      if (!packages.length) throw new HttpError(400, 'no_platforms');
      const f = tonight.normalizeFilter({
        type: q.get('type'), genres: list('genres'), years: q.get('years'), length: q.get('length'), subscriptionOnly: q.get('sub') !== '0',
        polish: q.get('pl') === '1',
      });
      const country = q.get('country');
      const language = q.get('language');
      const n = tonight.count(q.get('n'));
      const [a, b] = [q.get('a'), q.get('b')].map((x) => (x && /^[a-z]{1,4}\d{1,12}$/i.test(x) ? x : null));
      if (q.get('a') || q.get('b')) {
        if (!a || !b) throw new HttpError(400, 'bad_title');
        // Wpisane tytuły (ta/oa/ga, tb/ob/gb) – żeby nie proponować kolejnych części tych samych serii.
        const seed = (s) => ({ title: String(q.get('t' + s) || '').slice(0, 200), originalTitle: String(q.get('o' + s) || '').slice(0, 200), genres: list('g' + s).slice(0, 20) });
        // Już pokazane propozycje tej pary (i kryteriów) – kolejne zapytanie daje inne.
        const { user } = auth(req);
        const key = `${user.id}|${[a, b].sort().join('|')}|${JSON.stringify(f)}`;
        if (!pairSeen.has(key)) pairSeen.set(key, new Set());
        while (pairSeen.size > 500) pairSeen.delete(pairSeen.keys().next().value);
        const cards = await tonight.pairTiered((id, qq) => jw.similar(id, f, packages, country, language, qq), a, b, f, mine, n, [seed('a'), seed('b')], pairSeen.get(key));
        return { cards: await jw.localizeCards(cards, language) };
      }
      const { user } = auth(req);
      const seen = tonightSeen.get(user.id) || new Set();
      tonightSeen.set(user.id, seen);
      const cards = await tonight.drawTiered((qq) => jw.discover(f, packages, country, language, qq, Math.max(40, n * 4)), f, mine, n, seen);
      return { cards: await jw.localizeCards(cards, language) };
    })],

    ['GET', /^\/v2\/web\/icons$/, (req) => viaJustWatch(req, async (q) => ({ icons: await jw.icons(q.get('country')) }))],

    // Ikona własnej strony (panel www i telefon): favicon ≥ 96 px albo null. Tylko adresy w publicznym internecie.
    ['GET', /^\/v2\/web\/siteicon$/, (req) => viaJustWatch(req, async (q) => {
      const url = String(q.get('url') || '');
      if (!/^https?:\/\//i.test(url) || url.length > 2000) throw new HttpError(400, 'bad_url');
      const found = await findSiteIcon(url, { fetch: fetchImpl, guard: (u) => urlGuard(u), timeout: 5000 }).catch(() => null);
      return { icon: found ? found.url : null, size: found ? Math.min(found.w, found.h) : null };
    })],

    ['DELETE', /^\/v2\/admin\/users\/([0-9a-f-]{36})$/, (req, _b, [id]) => {
      const { user } = admin(req);
      if (id === user.id) throw new HttpError(400, 'cannot_delete_self');
      if (!db.user(id)) throw new HttpError(404, 'not_found');
      db.deleteUser(id);
      return { ok: true };
    }],
  ];

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;

    if (req.method === 'GET' && (STATIC[p] || p === '/services.json' || p === '/link' || p === '/health')) return serveStatic(req, res, url);

    const route = routes.find(([m, re]) => m === req.method && re.test(p));
    if (!route) {
      if (routes.some(([, re]) => re.test(p))) throw new HttpError(405, 'method_not_allowed');
      throw new HttpError(404, 'not_found');
    }
    if (req.method !== 'GET' && req.method !== 'DELETE' && !/^application\/json\b/i.test(req.headers['content-type'] || '')) {
      throw new HttpError(415, 'json_required'); // także ochrona panelu przed formularzami z innych stron
    }
    const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readJson(req);
    const params = p.match(route[1]).slice(1);
    const out = await route[2](req, body, params);
    if (out && out[STREAM]) return sendFile(res, out[STREAM]);
    return send(res, 200, out);
  }

  // Plik aktualizacji strumieniem (AppImage ma ok. 150 MB – nie do pamięci).
  function sendFile(res, f) {
    res.writeHead(200, {
      'content-type': f.type,
      'content-length': f.size,
      'content-disposition': `attachment; filename="${f.name}"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    const s = fs.createReadStream(f.file);
    s.on('error', () => res.destroy());
    s.pipe(res);
  }

  function serveStatic(req, res, url) {
    const p = url.pathname;
    if (p === '/health') return send(res, 200, { ok: true });
    if (p === '/link') {
      const code = String(url.searchParams.get('code') || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 12);
      res.writeHead(302, { location: `/#link=${code}`, 'cache-control': 'no-store' });
      return res.end();
    }
    let file;
    let type;
    if (p === '/services.json') {
      if (!servicesFile) throw new HttpError(404, 'not_found');
      file = servicesFile;
      type = 'application/json; charset=utf-8';
    } else {
      file = path.join(webDir, STATIC[p][0]);
      type = STATIC[p][1];
    }
    let buf = fs.readFileSync(file);
    // Wersja w adresach skryptów i stylów: proxy (np. Cloudflare z własnym czasem pamięci przeglądarki) nie poda
    // po aktualizacji starego pliku, bo nowy index.html wskazuje nowy adres.
    if (p === '/' || p === '/index.html') buf = Buffer.from(buf.toString('utf8').replace(/(src|href)="\/([\w-]+\.(?:js|css))"/g, `$1="/$2?v=${encodeURIComponent(version)}"`));
    res.writeHead(200, {
      'content-type': type,
      'content-length': buf.length,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
      // connect-src/img-src http(s): wyszukiwarka pyta Plex/Jellyfin użytkownika prosto z przeglądarki (adres z jego
      // ustawień, często http w sieci domowej). Skrypty dalej tylko z tego serwera.
      'content-security-policy': "default-src 'self'; img-src 'self' http: https: data:; style-src 'self'; script-src 'self'; connect-src 'self' http: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    });
    res.end(buf);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (e instanceof HttpError) return send(res, e.status, { error: e.code });
      if (e.message === 'body_too_large') return send(res, 413, { error: 'body_too_large' });
      if (e.message === 'bad_json') return send(res, 400, { error: 'bad_json' });
      console.error(new Date().toISOString(), req.method, req.url, e);
      return send(res, 500, { error: 'internal' });
    });
  });
  server.requestTimeout = 30e3;
  server.headersTimeout = 15e3;

  return { server, db, links, limiter, imdbEpisodes };
}

function validKeyring(k) {
  return !!k && typeof k === 'object' && JSON.stringify(k).length <= 4096 && typeof k.ct === 'string' && typeof k.iv === 'string' && typeof k.salt === 'string';
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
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
        const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch {
        reject(new Error('bad_json'));
      }
    });
    req.on('error', reject);
  });
}

module.exports = { createApp };
