// SPDX-License-Identifier: GPL-3.0-or-later
// Synchronizacja z serwerem (protokół 2): dwa komputery i prawdziwy serwer z katalogu server/.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Settings } = require('../src/main/settings');
const { ContinueStore } = require('../src/main/continue');
const { CloudSync, wrapKey, unwrapKey, linkOpen } = require('../src/main/cloud-sync');
const crypto = require('node:crypto');
const R = require('../src/main/cloud-records');
const { createApp } = require('../../server/src/app');

const IDS = ['netflix', 'youtube', 'max'];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-cloud-'));

async function server(t) {
  const dir = tmp();
  const app = createApp({ dataDir: dir });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  t.after(() => {
    app.server.close();
    app.server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${app.server.address().port}`;
  await fetch(url + '/v2/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'ola', password: 'tajnehaslo1' }) });
  return { ...app, url };
}

function fakeCookies(initial = {}) {
  const jar = { ...initial };
  return {
    jar,
    export: async (id) => jar[id] || null,
    import: async (id, list) => {
      jar[id] = list;
    },
    has: async (id) => !!(jar[id] && jar[id].length),
  };
}

function pc(t, name, cookies, libraryAuth = null) {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const settings = new Settings(dir);
  const cont = new ContinueStore({ dir });
  let secret = null;
  const cloud = new CloudSync({
    dir,
    settings,
    cont,
    serviceIds: IDS,
    deviceName: name,
    cookies,
    libraryAuth,
    secrets: { load: () => secret, save: (s) => (secret = s) },
  });
  t.after(() => cloud.stop());
  return { settings, cont, cloud };
}

test('rekordy: stan komputera tam i z powrotem', () => {
  const s = { myPlatforms: ['netflix'], region: 'PL', language: 'pl-PL', continuePerService: 4, updatedAt: 50,
    continueWatching: { history: false, accounts: { youtube: false } }, adblock: { youtube: true }, serviceUrls: { jellyfin: { local: 'http://a', remote: '' } } };
  const cont = { history: [{ key: 'netflix:netflix.com/watch/1', source: 'history', serviceId: 'netflix', url: 'https://www.netflix.com/watch/1', title: 'A', updatedAt: 7 }], accounts: { max: { at: 9, items: [] } }, hidden: { 'x:y': 3 } };
  const local = R.localRecords(s, cont, IDS);
  assert.deepEqual(local['s:myPlatforms'], { v: ['netflix'], t: 50 });
  assert.equal(local['s:adblock:max'].t, 1, 'ustawienia bez znacznika przegrywają z serwerem');
  assert.equal(local['c:netflix:netflix.com/watch/1'].v.source, undefined);
  assert.equal(local['s:continueAccount:youtube'].v, false);

  // To samo w drugą stronę na pustym komputerze daje ten sam stan (bez echa).
  const recs = Object.entries(local).map(([k, { v, t }]) => ({ k, v, t, d: 'a' }));
  const s2 = { myPlatforms: [], updatedAt: 0, continueWatching: { history: true, accounts: {} }, adblock: {}, serviceUrls: {} };
  const c2 = { history: [], accounts: {}, hidden: {} };
  const out = R.applyRemote(recs, { settings: s2, cont: c2 });
  const merged = { ...s2, ...out.settingsPatch };
  assert.equal(merged.updatedAt, 50, 'TV ze starym protokołem dostanie zmianę');
  const back = R.localRecords(merged, c2, IDS);
  for (const [k, { v }] of Object.entries(local)) assert.equal(R.hash(back[k].v), R.hash(v), k);

  assert.deepEqual(R.applyRemote([{ k: 's:continuePerService', v: 9, t: 1 }], { settings: s2, cont: c2 }).settingsPatch, null, 'zła wartość pominięta');
  assert.equal(R.stable({ b: 1, a: [1, { d: 2, c: 3 }] }), '{"a":[1,{"c":3,"d":2}],"b":1}');
});

test('adresy: najpierw lokalny, potem domena', () => {
  assert.equal(R.normalizeUrl('192.168.1.20'), 'http://192.168.1.20:47800');
  assert.equal(R.normalizeUrl('https://wmv.example.com/'), 'https://wmv.example.com');
  assert.equal(R.normalizeUrl('http://x/sciezka'), null);
  const urls = ['https://wmv.example.com', '192.168.1.20'];
  assert.deepEqual(R.orderUrls(urls), ['http://192.168.1.20:47800', 'https://wmv.example.com']);
  assert.deepEqual(R.orderUrls(urls, { recentlyFailed: new Set(['http://192.168.1.20:47800']) }), ['https://wmv.example.com', 'http://192.168.1.20:47800']);
});

test('klucz logowań: pakowanie hasłem', async () => {
  const dek = Buffer.alloc(32, 7);
  const ring = await wrapKey(dek, 'tajnehaslo1');
  assert.deepEqual(await unwrapKey(ring, 'tajnehaslo1'), dek);
  await assert.rejects(unwrapKey(ring, 'zlehaslo'));
});

test('dwa komputery przez serwer: ustawienia, Oglądaj dalej, logowania', async (t) => {
  const srv = await server(t);
  const cookiesA = fakeCookies({ netflix: [{ domain: '.netflix.com', path: '/', name: 'NetflixId', value: 'abc', secure: true }] });
  const A = pc(t, 'Komputer A', cookiesA);
  const B = pc(t, 'Komputer B', fakeCookies());

  // A miał dane, zanim powstał serwer.
  A.settings.update({ myPlatforms: ['netflix', 'max'], continuePerService: 2 });
  A.cont.record({ serviceId: 'netflix', url: 'https://www.netflix.com/watch/1', title: 'Film', position: 600, duration: 3600 });

  // Zły adres pierwszy na liście: klient przechodzi do działającego.
  await assert.rejects(A.cloud.login('http://127.0.0.1:1', 'ola', 'tajnehaslo1'));
  const st = await A.cloud.login(`http://127.0.0.1:1, ${srv.url}`, 'ola', 'tajnehaslo1');
  assert.equal(st.loggedIn, true);
  assert.equal(st.canSessions, true);
  assert.equal(st.error, null);

  // B: nowy komputer z domyślnymi ustawieniami – nie nadpisuje danych A.
  await B.cloud.login(srv.url, 'ola', 'tajnehaslo1');
  assert.deepEqual(B.settings.get().myPlatforms, ['netflix', 'max']);
  assert.equal(B.settings.get().continuePerService, 2);
  assert.equal(B.cont.list(B.settings.get())[0].title, 'Film');
  assert.deepEqual(cookiesA.jar.netflix, (await B.cloud.cookies.export('netflix')), 'logowanie Netflix trafiło na B');

  // Zmiana na B wraca do A; usunięcie z listy też.
  B.settings.update({ region: 'DE' });
  B.cont.remove('netflix:netflix.com/watch/1');
  await B.cloud.syncNow();
  await A.cloud.syncNow();
  assert.equal(A.settings.get().region, 'DE');
  assert.equal(A.cont.list(A.settings.get()).length, 0);

  // Drugi cykl bez zmian nic nie wysyła.
  const before = Object.keys(srv.db.records(st.user.id).records).length;
  const seq = srv.db.records(st.user.id).seq;
  await A.cloud.syncNow();
  await B.cloud.syncNow();
  assert.equal(srv.db.records(st.user.id).seq, seq, 'brak echa');
  assert.equal(Object.keys(srv.db.records(st.user.id).records).length, before);

  // Na serwerze ciasteczka są zaszyfrowane.
  assert.equal(JSON.stringify(srv.db.records(st.user.id).records['x:netflix']).includes('NetflixId'), false);

  // Unieważnione urządzenie: wylogowane, dane lokalne zostają.
  srv.db.deleteDevice(srv.db.devices(st.user.id).find((d) => d.name === 'Komputer B').id);
  await B.cloud.syncNow();
  assert.equal(B.cloud.status().loggedIn, false);
  assert.equal(B.cloud.status().error, 'unauthorized');
  assert.equal(B.settings.get().region, 'DE');
});

test('logowanie do Jellyfin idzie zaszyfrowane jako x:lib:jellyfin i drugi komputer może go użyć', async (t) => {
  const srv = await server(t);
  let auth = { jellyfin: { kind: 'jellyfin', token: 'jf-token-secret', userId: 'u1', serverId: 's1' } };
  const A = pc(t, 'A', fakeCookies(), async () => auth);
  const B = pc(t, 'B', fakeCookies());
  const st = await A.cloud.login(srv.url, 'ola', 'tajnehaslo1');
  await B.cloud.login(srv.url, 'ola', 'tajnehaslo1');
  const rec = srv.db.records(st.user.id).records['x:lib:jellyfin'];
  assert.ok(rec && !rec.del);
  assert.equal(JSON.stringify(rec).includes('jf-token-secret'), false, 'serwer nie widzi tokenu');
  assert.deepEqual(B.cloud.libraryLogin('jellyfin'), auth.jellyfin);
  assert.equal(B.cloud.libraryLogin('plex'), null);
  const seq = srv.db.records(st.user.id).seq;
  await A.cloud.syncNow();
  assert.equal(srv.db.records(st.user.id).seq, seq, 'bez zmian – bez wysyłki');
  auth = { jellyfin: { ...auth.jellyfin, token: 'nowy' } };
  await A.cloud.syncNow();
  await B.cloud.syncNow();
  assert.equal(B.cloud.libraryLogin('jellyfin').token, 'nowy');
});

test('zatwierdzenie kodu TV przekazuje klucz konta w kopercie, której serwer nie otworzy', async (t) => {
  const srv = await server(t);
  const A = pc(t, 'A', fakeCookies());
  await A.cloud.login(srv.url, 'ola', 'tajnehaslo1');
  const tv = crypto.generateKeyPairSync('x25519');
  const pub = tv.publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64url');
  const post = async (p, body) => (await fetch(srv.url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const st = await post('/v2/link/start', { deviceName: 'TV', kind: 'tv', pub });
  assert.equal((await A.cloud.approveLink(st.userCode.toLowerCase())).keyed, true);
  const done = await post('/v2/link/poll', { pollId: st.pollId });
  assert.equal(linkOpen(tv.privateKey, done.key, st.userCode).toString('hex'), A.cloud.dek.toString('hex'));
});
