// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');
const records = require('../src/records');

async function start(t, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-sync-'));
  const app = createApp({ dataDir: dir, version: '0.0.0', publicUrls: ['http://192.168.1.20:47800'], ...opts });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  t.after(() => {
    app.server.close();
    app.server.closeAllConnections();
    app.db.flush();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, p, body, token) => {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, body: text.startsWith('{') ? JSON.parse(text) : text };
  };
  return { ...app, dir, base, call };
}

test('pierwsze konto, logowanie, limit prób', async (t) => {
  const s = await start(t);
  const info = await s.call('GET', '/v2/info');
  assert.equal(info.body.protocol, 2);
  assert.equal(info.body.setup, true);
  assert.deepEqual(info.body.urls, ['http://192.168.1.20:47800']);

  assert.equal((await s.call('POST', '/v2/setup', { username: 'ola', password: 'krotkie' })).body.error, 'weak_password');
  const setup = await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1', deviceName: 'Laptop', kind: 'pc' });
  assert.equal(setup.status, 200);
  assert.equal(setup.body.user.admin, true);
  assert.equal((await s.call('POST', '/v2/setup', { username: 'x', password: 'tajnehaslo1' })).status, 409, 'drugi raz nie');
  assert.equal((await s.call('GET', '/v2/info')).body.setup, false);

  // Bez nagłówka JSON – odrzucone (formularz z obcej strony nie przejdzie).
  const raw = await fetch(s.base + '/v2/login', { method: 'POST', body: '{"username":"ola"}' });
  assert.equal(raw.status, 415);

  const login = await s.call('POST', '/v2/login', { username: 'OLA', password: 'tajnehaslo1', deviceName: 'Telefon', kind: 'phone' });
  assert.equal(login.status, 200, 'nazwa bez rozróżniania wielkości liter');
  const me = await s.call('GET', '/v2/me', undefined, login.body.token);
  assert.equal(me.body.devices.length, 2);
  assert.equal(me.body.devices.find((d) => d.current).kind, 'phone');
  assert.equal(JSON.stringify(me.body).includes('tokenHash'), false);

  for (let i = 0; i < 10; i++) assert.equal((await s.call('POST', '/v2/login', { username: 'ola', password: 'zlehaslo123' })).status, 403);
  assert.equal((await s.call('POST', '/v2/login', { username: 'ola', password: 'tajnehaslo1' })).status, 429, 'blokada po 10 próbach');

  // Wylogowanie unieważnia token.
  assert.equal((await s.call('POST', '/v2/logout', {}, login.body.token)).status, 200);
  assert.equal((await s.call('GET', '/v2/me', undefined, login.body.token)).status, 401);
});

test('synchronizacja: ostatni zapis wygrywa, kursor, usuwanie', async (t) => {
  const s = await start(t);
  const a = (await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1', deviceName: 'PC' })).body.token;
  const b = (await s.call('POST', '/v2/login', { username: 'ola', password: 'tajnehaslo1', deviceName: 'TV', kind: 'tv' })).body.token;

  const r1 = await s.call('POST', '/v2/sync', { cursor: 0, changes: [
    { k: 's:region', v: 'PL', t: 1000 },
    { k: 's:myPlatforms', v: ['netflix'], t: 1000 },
    { k: 'zly klucz', v: 1, t: 1000 },
    { k: 's:bez', t: 1000 },
  ] }, a);
  assert.equal(r1.body.accepted, 2);
  assert.equal(r1.body.cursor, 2);
  assert.equal(typeof r1.body.time, 'number');

  // TV: starsza zmiana przegrywa, nowsza wygrywa.
  const r2 = await s.call('POST', '/v2/sync', { cursor: 0, changes: [
    { k: 's:region', v: 'DE', t: 500 },
    { k: 's:myPlatforms', v: ['max'], t: 2000 },
  ] }, b);
  assert.equal(r2.body.accepted, 1);
  const m = Object.fromEntries(r2.body.changes.map((r) => [r.k, r.v]));
  assert.deepEqual(m, { 's:region': 'PL', 's:myPlatforms': ['max'] });

  // PC od swojego kursora dostaje tylko zmianę TV.
  const r3 = await s.call('POST', '/v2/sync', { cursor: r1.body.cursor, changes: [] }, a);
  assert.deepEqual(r3.body.changes.map((r) => [r.k, r.v]), [['s:myPlatforms', ['max']]]);

  // Usunięcie to znacznik z czasem.
  const r4 = await s.call('POST', '/v2/sync', { cursor: r3.body.cursor, changes: [{ k: 's:region', del: true, t: 3000 }] }, a);
  assert.equal(r4.body.changes.at(-1).del, true);

  // Zegar z przyszłości jest przycinany do czasu serwera.
  const far = Date.now() + 365 * 24 * 3600e3;
  const r5 = await s.call('POST', '/v2/sync', { cursor: 0, changes: [{ k: 'c:x', v: 1, t: far }] }, a);
  assert.ok(r5.body.changes.find((r) => r.k === 'c:x').t < far - 1e9);

  // Dane innego konta są osobno.
  await s.call('POST', '/v2/admin/users', { username: 'jan', password: 'innehaslo1' }, a);
  const k = (await s.call('POST', '/v2/login', { username: 'jan', password: 'innehaslo1' })).body.token;
  assert.deepEqual((await s.call('POST', '/v2/sync', { cursor: 0, changes: [] }, k)).body.changes, []);

  // Dane przetrwają restart (zapis na dysk).
  s.db.flush();
  const saved = JSON.parse(fs.readFileSync(path.join(s.dir, 'users', `${(await s.call('GET', '/v2/me', undefined, a)).body.user.id}.json`), 'utf8'));
  assert.equal(saved.records['s:myPlatforms'].v[0], 'max');
});

test('łączenie telewizora kodem', async (t) => {
  const s = await start(t);
  const pc = (await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1' })).body.token;
  const st = (await s.call('POST', '/v2/link/start', { deviceName: 'Living room TV', kind: 'tv' })).body;
  assert.match(st.userCode, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  assert.equal((await s.call('POST', '/v2/link/poll', { pollId: st.pollId })).body.pending, true);
  assert.equal((await s.call('POST', '/v2/link/approve', { userCode: 'AAAA-AAAA' }, pc)).status, 404);
  assert.equal((await s.call('POST', '/v2/link/approve', { userCode: st.userCode })).status, 401, 'tylko zalogowany');
  const chk = await s.call('POST', '/v2/link/check', { userCode: st.userCode.toLowerCase().replace('-', '') }, pc);
  assert.equal(chk.body.deviceName, 'Living room TV');
  assert.equal((await s.call('POST', '/v2/link/approve', { userCode: st.userCode }, pc)).status, 200);
  const done = await s.call('POST', '/v2/link/poll', { pollId: st.pollId });
  assert.equal(done.status, 200);
  assert.equal(done.body.user.name, 'ola');
  assert.equal((await s.call('GET', '/v2/me', undefined, done.body.token)).body.devices.find((d) => d.current).kind, 'tv');
  assert.equal((await s.call('POST', '/v2/link/poll', { pollId: st.pollId })).status, 410, 'token wydany raz');
});

test('łączenie kodem z kopertą klucza konta (serwer tylko przekazuje)', async (t) => {
  const s = await start(t);
  const pc = (await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1' })).body.token;
  const pub = 'A'.repeat(43);
  const st = (await s.call('POST', '/v2/link/start', { deviceName: 'TV', kind: 'tv', pub })).body;
  const chk = (await s.call('POST', '/v2/link/check', { userCode: st.userCode }, pc)).body;
  assert.equal(chk.pub, pub);
  assert.equal(chk.userCode, st.userCode);
  const key = { v: 1, epk: 'B'.repeat(43), iv: 'C'.repeat(16), ct: 'D'.repeat(64), extra: 'x' };
  assert.equal((await s.call('POST', '/v2/link/approve', { userCode: st.userCode, key }, pc)).body.keyed, true);
  const done = (await s.call('POST', '/v2/link/poll', { pollId: st.pollId })).body;
  assert.deepEqual(done.key, { v: 1, epk: key.epk, iv: key.iv, ct: key.ct });
  // bez pub (starszy TV) i ze złym pub koperta nie przechodzi
  for (const bad of [undefined, 'zly klucz']) {
    const o = (await s.call('POST', '/v2/link/start', { deviceName: 'TV', kind: 'tv', pub: bad })).body;
    assert.equal((await s.call('POST', '/v2/link/check', { userCode: o.userCode }, pc)).body.pub, null);
    await s.call('POST', '/v2/link/approve', { userCode: o.userCode, key }, pc);
    assert.equal((await s.call('POST', '/v2/link/poll', { pollId: o.pollId })).body.key, undefined);
  }
});

test('klucz i zaszyfrowane logowania; reset hasła przez administratora', async (t) => {
  const s = await start(t);
  const admin = (await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1' })).body.token;
  const jan = await s.call('POST', '/v2/admin/users', { username: 'jan', password: 'innehaslo1' }, admin);
  const k = (await s.call('POST', '/v2/login', { username: 'jan', password: 'innehaslo1' })).body.token;
  assert.equal((await s.call('GET', '/v2/admin/users', undefined, k)).status, 403);

  const ring = { v: 1, salt: 'c2FsdA', iter: 600000, iv: 'aXY', ct: 'Y3Q' };
  // Telefon/panel zakładają klucz z hasłem do sprawdzenia: złe hasło – bez klucza.
  assert.equal((await s.call('PUT', '/v2/keyring', { keyring: ring, password: 'zlehaslo1' }, k)).status, 403);
  assert.equal((await s.call('GET', '/v2/keyring', undefined, k)).body.keyring, null);
  assert.equal((await s.call('PUT', '/v2/keyring', { keyring: ring, password: 'innehaslo1' }, k)).status, 200);
  assert.equal((await s.call('PUT', '/v2/keyring', { keyring: ring }, k)).status, 409);
  await s.call('POST', '/v2/sync', { cursor: 0, changes: [{ k: 'x:netflix', v: { iv: 'a', ct: 'b' }, t: 10 }] }, k);

  // Zmiana własnego hasła z przepakowanym kluczem – logowania zostają.
  assert.equal((await s.call('POST', '/v2/password', { oldPassword: 'zle', newPassword: 'nowehaslo1' }, k)).status, 403);
  assert.equal((await s.call('POST', '/v2/password', { oldPassword: 'innehaslo1', newPassword: 'nowehaslo1', keyring: { ...ring, ct: 'bm93eQ' } }, k)).status, 200);
  assert.equal((await s.call('GET', '/v2/keyring', undefined, k)).body.keyring.ct, 'bm93eQ');

  // Reset przez administratora: klucz i zaszyfrowane dane przepadają.
  assert.equal((await s.call('POST', `/v2/admin/users/${jan.body.id}/password`, { password: 'resethaslo1' }, admin)).status, 200);
  assert.equal((await s.call('GET', '/v2/keyring', undefined, k)).body.keyring, null);
  const x = (await s.call('POST', '/v2/sync', { cursor: 0, changes: [] }, k)).body.changes.find((r) => r.k === 'x:netflix');
  assert.equal(x.del, true);

  assert.equal((await s.call('DELETE', `/v2/admin/users/${jan.body.id}`, undefined, admin)).status, 200);
  assert.equal((await s.call('GET', '/v2/me', undefined, k)).status, 401);
});

test('panel i pliki statyczne', async (t) => {
  const s = await start(t);
  const r = await fetch(s.base + '/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  // Skrypty i style z wersją w adresie (proxy z długim czasem pamięci nie poda starego pliku po aktualizacji).
  const html = await r.text();
  assert.match(html, /src="\/watch\.js\?v=[^"]+"/);
  assert.match(html, /href="\/style\.css\?v=[^"]+"/);
  assert.equal((await fetch(s.base + '/watch.js?v=1')).status, 200);
  const link = await fetch(s.base + '/link?code=ABCD-EFGH<x>', { redirect: 'manual' });
  assert.equal(link.headers.get('location'), '/#link=ABCD-EFGHx');
  assert.equal((await fetch(s.base + '/services.json')).status, 200);
  assert.equal((await fetch(s.base + '/../db.json')).status, 404);
});

test('rekordy: sprzątanie usuniętych i pełna synchronizacja', () => {
  const store = { seq: 0, records: {} };
  records.apply(store, [{ k: 'c:a', v: 1, t: 10 }, { k: 'c:b', v: 2, t: 10 }], { now: 100, deviceId: 'd1' });
  records.apply(store, [{ k: 'c:a', del: true, t: 20 }], { now: 100, deviceId: 'd1' });
  const old = records.since(store, 0).cursor;
  records.gc(store, 20 + records.TOMBSTONE_TTL_MS + 1);
  assert.equal(store.records['c:a'], undefined);
  assert.equal(records.since(store, 1).full, true, 'kursor sprzed sprzątania');
  assert.equal(records.since(store, old).full, false);
  assert.equal(records.since(store, 99).full, true, 'kursor z innego serwera');
  // Remis czasu: wygrywa większy identyfikator urządzenia – wszędzie tak samo.
  assert.equal(records.wins({ t: 5, d: 'b' }, { t: 5, d: 'a' }), true);
  assert.equal(records.wins({ t: 5, d: 'a' }, { t: 5, d: 'b' }), false);
});

test('wersja w przeglądarce: wyszukiwarka i ikony przez serwer', async (t) => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body.variables);
    const data = body.query.includes('WmvPackages')
      ? { packages: [{ technicalName: 'netflix', clearName: 'Netflix', icon: '/icon/1/{profile}/netflix.{format}' }] }
      : { popularTitles: { edges: [{ node: {
        id: 'tm1', objectType: 'MOVIE',
        content: { title: 'Film', originalTitle: 'Film', originalReleaseYear: 2020, fullPath: '/pl/film/film', posterUrl: '/poster/1/{profile}/film.{format}', shortDescription: 'Opis' },
        offers: [
          { monetizationType: 'FLATRATE', presentationType: 'HD', standardWebURL: 'https://www.netflix.com/title/1', package: { technicalName: 'netflix', clearName: 'Netflix', icon: '/icon/1/{profile}/n.{format}' } },
          { monetizationType: 'FLATRATE', presentationType: '_4K', standardWebURL: 'https://www.netflix.com/title/1', package: { technicalName: 'netflix', clearName: 'Netflix', icon: '/icon/1/{profile}/n.{format}' } },
          { monetizationType: 'RENT', presentationType: 'SD', standardWebURL: 'javascript:alert(1)', package: { technicalName: 'xyz', clearName: 'Inny', icon: null } },
        ],
      } }, { node: { id: 'p1', objectType: 'SHOW_SEASON', content: { title: 'x' }, offers: [] } }] } };
    return new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const s = await start(t, { fetchImpl: fakeFetch, sharedDir: path.join(__dirname, '..', '..', 'shared') });
  const { body: { token } } = await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1', kind: 'web' });

  assert.equal((await s.call('GET', '/v2/web/search?q=film')).status, 401, 'tylko dla zalogowanych');
  const r = await s.call('GET', '/v2/web/search?q=film&country=pl&language=pl-PL', undefined, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.results.length, 1, 'tylko filmy i seriale');
  const f = r.body.results[0];
  assert.equal(f.year, '2020');
  assert.equal(f.poster, 'https://images.justwatch.com/poster/1/s332/film.webp');
  assert.equal(f.providers.flatrate.length, 1, 'jedna pozycja na pakiet');
  assert.equal(f.providers.flatrate[0].serviceId, 'netflix');
  assert.equal(f.providers.flatrate[0].quality, '4K', 'najlepsza jakość');
  assert.equal(f.providers.rent[0].url, null, 'tylko adresy https');
  assert.deepEqual(calls[0], { filter: { searchQuery: 'film' }, country: 'PL', language: 'pl', first: 20, offers: { bestOnly: false } });

  await s.call('GET', '/v2/web/search?q=FILM&country=PL', undefined, token);
  assert.equal(calls.length, 1, 'pamięć podręczna');
  const bad = await s.call('GET', '/v2/web/search?q=a&country=%27x&language=..', undefined, token);
  assert.equal(bad.status, 200);
  assert.equal(calls[1].country, 'PL', 'niepoprawny region -> PL');

  const icons = await s.call('GET', '/v2/web/icons?country=PL', undefined, token);
  assert.equal(icons.body.icons.netflix, 'https://images.justwatch.com/icon/1/s100/netflix.png');

  for (let i = 0; i < 30; i++) await s.call('GET', `/v2/web/search?q=q${i}`, undefined, token);
  assert.equal((await s.call('GET', '/v2/web/search?q=jeszcze', undefined, token)).status, 429, 'limit na minutę');
});

test('Na wieczór: losowanie i „dla dwojga” tylko z moich platform', async (t) => {
  const calls = [];
  const node = (id, pkg, extra = {}) => ({
    id, objectType: 'MOVIE',
    content: { title: id, originalTitle: id, originalReleaseYear: 2015, fullPath: null, posterUrl: null, shortDescription: '', runtime: 100, genres: [{ shortName: 'drm' }], ...extra },
    offers: [{ monetizationType: 'FLATRATE', presentationType: 'HD', standardWebURL: `https://example.com/${id}`, package: { technicalName: pkg, clearName: pkg, icon: null } }],
  });
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    let data;
    if (body.query.includes('WmvPackageCodes')) data = { packages: [{ technicalName: 'netflix', shortName: 'nfx' }, { technicalName: 'disneyplus', shortName: 'dnp' }] };
    else if (body.query.includes('WmvTonight')) data = { popularTitles: { edges: ['tm1', 'tm2', 'tm3'].map((id) => ({ node: node(id, id === 'tm2' ? 'disneyplus' : 'netflix') })) } };
    else data = { node: { similarTitlesV2: { edges: (body.variables.id === 'tm10' ? ['tm5', 'tm6', 'tm20'] : ['tm6', 'tm7', 'tm10']).map((id) => ({ node: node(id, 'netflix') })) } } };
    return new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const s = await start(t, { fetchImpl: fakeFetch, sharedDir: path.join(__dirname, '..', '..', 'shared') });
  const { body: { token } } = await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1', kind: 'web' });

  assert.equal((await s.call('GET', '/v2/web/tonight?mine=netflix')).status, 401, 'tylko dla zalogowanych');
  assert.equal((await s.call('GET', '/v2/web/tonight?mine=', undefined, token)).body.error, 'no_platforms');
  const r = await s.call('GET', '/v2/web/tonight?mine=netflix&genres=drm,zzz&years=2010&length=120&country=PL', undefined, token);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.cards.map((c) => c.title.id), ['tm1', 'tm3'], 'Disney+ nie jest moje');
  assert.equal(r.body.cards[0].offer.serviceId, 'netflix');
  assert.deepEqual(r.body.cards[0].title.genres, ['drm']);
  // Najpierw dobrze oceniane (IMDb), potem łagodniej, na końcu bez progu – bo nowych było za mało.
  const qs = calls.filter((c) => c.query.includes('WmvTonight')).map((c) => c.variables.filter);
  const base = { objectTypes: ['MOVIE'], packages: ['nfx'], monetizationTypes: ['FLATRATE', 'FREE', 'ADS'], genres: ['drm'], releaseYear: { min: 2010, max: 2019 }, runtime: { min: 1, max: 120 } };
  assert.deepEqual(qs, [
    { ...base, imdbScore: { min: 6.5 }, imdbVotes: { min: 20000 } },
    { ...base, imdbScore: { min: 6 }, imdbVotes: { min: 3000 } },
    base,
  ]);
  assert.equal((await s.call('GET', '/v2/web/tonight?mine=netflix&n=3', undefined, token)).body.cards.length, 2, 'liczba kart z n (3/5/10/15)');
  calls.length = 0;
  await s.call('GET', '/v2/web/tonight?mine=netflix&pl=1&a=tm10&b=tm20', undefined, token);
  const sims = calls.filter((c) => c.query.includes('WmvSimilar'));
  assert.ok(sims.length && sims.every((c) => c.variables.filter.productionCountries?.[0] === 'PL'), 'pl=1: tylko polskie produkcje');

  const p = await s.call('GET', '/v2/web/tonight?mine=netflix&a=tm10&b=tm20', undefined, token);
  assert.deepEqual(p.body.cards.map((c) => [c.title.id, c.both]), [['tm6', true], ['tm5', false], ['tm7', false]], 'wspólne pierwsze, bez wpisanych');
  // „Pokaż inne propozycje”: te same tytuły – już pokazane idą na koniec (tu wszystkie, więc od nowa).
  const p2 = await s.call('GET', '/v2/web/tonight?mine=netflix&a=tm10&b=tm20', undefined, token);
  assert.equal(p2.body.cards.length, 3);
  assert.equal((await s.call('GET', '/v2/web/tonight?mine=netflix&a=tm10&b=x%27', undefined, token)).status, 400);
});

test('ikona własnej strony: ostry favicon, sieć lokalna zablokowana', async (t) => {
  const { isPrivate, publicUrl } = require('../src/net-guard');
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.20', '172.20.0.1', '169.254.1.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1', '0.0.0.0']) assert.ok(isPrivate(ip), ip);
  for (const ip of ['1.1.1.1', '151.101.1.1', '2a00:1450:4001::1']) assert.ok(!isPrivate(ip), ip);
  await assert.rejects(publicUrl('http://192.168.1.20/'), /private_address/);
  await assert.rejects(publicUrl('http://[::ffff:127.0.0.1]/'), /private_address/);
  await assert.rejects(publicUrl('http://[::ffff:192.168.1.1]:8080/'), /private_address/);
  await assert.rejects(publicUrl('https://x.example:22/'), /bad_port/);
  await assert.rejects(publicUrl('https://kino.example/', { lookup: async () => [{ address: '10.0.0.5' }] }), /private_address/);

  const png = (n) => {
    const b = Buffer.alloc(24);
    b.writeUInt32BE(0x89504e47, 0);
    b.writeUInt32BE(n, 16);
    b.writeUInt32BE(n, 20);
    return b;
  };
  const fetchImpl = async (url) => {
    if (url === 'https://kino.example/') return new Response('<link rel="icon" sizes="192x192" href="/i192.png">');
    if (url === 'https://kino.example/i192.png') return new Response(png(192));
    if (url === 'https://maly.example/favicon.ico') return new Response(png(32));
    return new Response('', { status: 404 });
  };
  const urlGuard = async (u) => {
    if (new URL(u).hostname === 'lan.example') throw new Error('private_address');
  };
  const s = await start(t, { fetchImpl, urlGuard });
  const { body: { token } } = await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1', kind: 'web' });
  assert.equal((await s.call('GET', '/v2/web/siteicon?url=https://kino.example/')).status, 401);
  assert.deepEqual((await s.call('GET', '/v2/web/siteicon?url=' + encodeURIComponent('https://kino.example/'), undefined, token)).body, { icon: 'https://kino.example/i192.png', size: 192 });
  assert.deepEqual((await s.call('GET', '/v2/web/siteicon?url=https://maly.example/', undefined, token)).body, { icon: null, size: null }, 'mała ikona = brak');
  assert.deepEqual((await s.call('GET', '/v2/web/siteicon?url=https://lan.example/', undefined, token)).body, { icon: null, size: null });
  assert.equal((await s.call('GET', '/v2/web/siteicon?url=file:///etc/passwd', undefined, token)).status, 400);
});

test('aktualizacje: najnowsza wersja z katalogu updates/, plik tylko dla zalogowanych', async (t) => {
  const { compareVersions } = require('../src/updates');
  assert.ok(compareVersions('26.9.0', '26.10.0') < 0);
  assert.ok(compareVersions('26.25.0', '26.24.3') > 0);
  assert.equal(compareVersions('26.20.0', '26.20.0'), 0);

  const s = await start(t);
  const up = path.join(s.dir, 'updates');
  fs.mkdirSync(up);
  fs.writeFileSync(path.join(up, 'WatchMeVod-TV-26.9.0.apk'), 'stara');
  fs.writeFileSync(path.join(up, 'WatchMeVod-TV-26.25.0.apk'), 'nowa wersja TV');
  fs.writeFileSync(path.join(up, 'WatchMeVod-26.21.0-x86_64.AppImage'), 'appimage');
  fs.writeFileSync(path.join(up, 'WatchMeVod-TV-evil.apk'), 'x');
  const { body: { token } } = await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1', kind: 'pc' });

  assert.equal((await s.call('GET', '/v2/updates/tv')).status, 401);
  const tv = (await s.call('GET', '/v2/updates/tv', undefined, token)).body;
  assert.equal(tv.version, '26.25.0');
  assert.equal(tv.size, 14);
  assert.equal(tv.sha256, require('node:crypto').createHash('sha256').update('nowa wersja TV').digest('hex'));
  assert.equal((await s.call('GET', '/v2/updates/pc', undefined, token)).body.version, '26.21.0');
  assert.equal((await s.call('GET', '/v2/updates/phone', undefined, token)).body.version, null, 'nic nie wgrano');

  const r = await fetch(`${s.base}/v2/updates/tv/26.25.0`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.equal(await r.text(), 'nowa wersja TV');
  assert.equal((await fetch(`${s.base}/v2/updates/tv/26.25.0`)).status, 401);
  assert.equal((await s.call('GET', '/v2/updates/tv/26.1.0', undefined, token)).status, 404);
  assert.deepEqual(fs.readdirSync(up).sort(), ['WatchMeVod-26.21.0-x86_64.AppImage', 'WatchMeVod-TV-26.25.0.apk', 'WatchMeVod-TV-evil.apk'],
    'starsza wersja TV usunięta, obce pliki zostają');
});

test('oceny odcinków IMDb: indeks binarny i łączenie z tytułami JustWatch', async (t) => {
  const zlib = require('node:zlib');
  const ratingsGz = zlib.gzipSync([
    'tconst\taverageRating\tnumVotes',
    'tt0959621\t9.1\t89000',
    'tt1054724\t8.6\t66000',
    'tt2301451\t10.0\t513000',
  ].join('\n'));
  const episodesGz = zlib.gzipSync([
    'tconst\tparentTconst\tseasonNumber\tepisodeNumber',
    'tt0959621\ttt0903747\t1\t1',
    'tt1054724\ttt0903747\t1\t2',
    'tt2301451\ttt0903747\t5\t14',
    'tt9999999\ttt0903747\t\\N\t\\N',
  ].join('\n'));
  const fetchImpl = async (url) => {
    if (url.includes('title.ratings.tsv.gz')) return new Response(ratingsGz);
    if (url.includes('title.episode.tsv.gz')) return new Response(episodesGz);
    if (url.includes('justwatch.com/graphql')) {
      return new Response(JSON.stringify({
        data: {
          node: {
            seasons: [
              { content: { seasonNumber: 1 }, episodes: [{ content: { seasonNumber: 1, episodeNumber: 1, title: 'Pilot' } }] },
              { content: { seasonNumber: 5 }, episodes: [{ content: { seasonNumber: 5, episodeNumber: 14, title: 'Ozymandias' } }] },
            ],
          },
        },
      }), { headers: { 'content-type': 'application/json' } });
    }
    return new Response('', { status: 404 });
  };
  const s = await start(t, { fetchImpl });
  const { body: { token } } = await s.call('POST', '/v2/setup', { username: 'ola', password: 'tajnehaslo1', kind: 'web' });
  assert.equal((await s.call('GET', '/v2/episodes?imdb=tt0903747')).status, 401);
  assert.equal((await s.call('GET', '/v2/episodes?imdb=bad', undefined, token)).status, 400);
  const res = await s.call('GET', '/v2/episodes?imdb=tt0903747&jw=ts4&country=PL&language=pl', undefined, token);
  assert.equal(res.status, 200);
  assert.equal(res.body.source, 'imdb');
  assert.equal(res.body.seasons.length, 2);
  assert.deepEqual(res.body.seasons[0], {
    season: 1,
    episodes: [
      { episode: 1, rating: 9.1, votes: 89000, title: 'Pilot' },
      { episode: 2, rating: 8.6, votes: 66000, title: '' },
    ],
  });
  assert.deepEqual(res.body.seasons[1], {
    season: 5,
    episodes: [{ episode: 14, rating: 10, votes: 513000, title: 'Ozymandias' }],
  });
  // Plik binarny jest zapisany i działa po ponownym załadowaniu indeksu bez ponownego pobierania.
  assert.ok(fs.existsSync(path.join(s.dir, 'imdb-episodes.bin')));
  const { ImdbEpisodes } = require('../src/imdb-episodes');
  const reloaded = new ImdbEpisodes({ dataDir: s.dir, fetchImpl: async () => { throw new Error('should not fetch'); } });
  const hit = await reloaded.get('tt0903747');
  assert.equal(hit.episodes.length, 3);
  assert.equal(hit.episodes[2].rating, 10);
});

test('ImdbEpisodes: zerwany strumień podczas pobierania zwraca błąd zamiast wywalać proces', async (t) => {
  const { Readable } = require('node:stream');
  const { ImdbEpisodes } = require('../src/imdb-episodes');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-imdb-err-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const broken = new Readable({
    read() {
      this.destroy(new Error('stream reset'));
    },
  });
  const db = new ImdbEpisodes({
    dataDir: dir,
    fetchImpl: async () => ({ ok: true, status: 200, body: broken }),
  });
  await assert.rejects(() => db.get('tt0903747'), /stream reset/);
  assert.equal(fs.readdirSync(dir).length, 0);
});
