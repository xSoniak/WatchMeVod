// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Library, normTitle, sameTitle } = require('../src/main/library');

test('porównanie tytułów: polskie znaki, przedimki, rok ±1, rodzaj', () => {
  assert.equal(normTitle('Władca Pierścieni: Drużyna'), 'wladca pierscieni druzyna');
  assert.equal(normTitle('The Matrix'), 'matrix');
  assert.ok(sameTitle({ title: 'Incepcja', year: '2010', type: 'movie' }, { title: 'Incepcja', originalTitle: 'Inception', year: '2010', type: 'movie' }));
  assert.ok(sameTitle({ title: 'Inception', year: '2010' }, { title: 'Incepcja', originalTitle: 'Inception', year: '2011' }), 'oryginalny tytuł, rok ±1');
  assert.ok(!sameTitle({ title: 'Shrek', year: '2001' }, { title: 'Shrek', year: '2010' }), 'inny rok');
  assert.ok(!sameTitle({ title: 'Fargo', type: 'tv' }, { title: 'Fargo', type: 'movie' }), 'serial ≠ film');
});

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

function jellyfin({ token = 'tok-1', fail = {} } = {}) {
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push(url);
    const auth = init.headers.authorization || '';
    if (!auth.includes(`Token="${token}"`)) return new Response('', { status: 401 });
    const u = new URL(url);
    if (u.pathname === '/Items' && !fail.items) {
      assert.equal(u.searchParams.get('userId'), 'u1');
      assert.equal(u.searchParams.get('IncludeItemTypes'), 'Movie,Series');
      return Response.json({ Items: [
        { Id: 'a1', Name: 'Incepcja', OriginalTitle: 'Inception', ProductionYear: 2010, Type: 'Movie', ImageTags: { Primary: 'x' } },
        { Id: 'b2', Name: 'Domowe wideo', Type: 'Movie', ImageTags: {} },
      ] });
    }
    if (u.pathname === '/Users/u1/Items') return Response.json({ Items: [{ Id: 'c3', Name: 'Stary', Type: 'Series' }] });
    if (u.pathname.startsWith('/Items/a1/Images')) return new Response(PNG, { headers: { 'content-type': 'image/png' } });
    return new Response('', { status: 404 });
  };
  return { fetchImpl, asked };
}

const creds = (token, addr = 'http://192.168.1.10:8096') => JSON.stringify({ Servers: [{ Id: 'srv', ManualAddress: addr, AccessToken: token, UserId: 'u1' }] });

test('Jellyfin: token z sesji, wyniki z plakatem i linkiem do pozycji', async () => {
  const { fetchImpl } = jellyfin();
  const reads = [];
  const lib = new Library({
    servers: async () => [{ id: 'jellyfin', base: 'http://192.168.1.10:8096' }],
    readStorage: async (origin, key) => (reads.push([origin, key]), creds('tok-1')),
    fetchImpl,
  });
  const r = await lib.search('incepcja');
  assert.deepEqual(r.errors, []);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].title, 'Incepcja');
  assert.equal(r.items[0].year, '2010');
  assert.equal(r.items[0].url, 'http://192.168.1.10:8096/web/#/details?id=a1&serverId=srv');
  assert.match(r.items[0].poster, /^data:image\/png;base64,/);
  assert.equal(r.items[1].poster, null);
  assert.deepEqual(reads, [['http://192.168.1.10:8096', 'jellyfin_credentials']]);
  await lib.search('incepcja');
  assert.equal(reads.length, 1, 'token i wyniki w pamięci');
});

test('Jellyfin: niezalogowany, wygasły token i starszy serwer', async () => {
  let stored = null;
  const { fetchImpl } = jellyfin({ token: 'tok-2' });
  const lib = new Library({ servers: async () => [{ id: 'jellyfin', base: 'http://192.168.1.10:8096' }], readStorage: async () => stored, fetchImpl });
  assert.deepEqual((await lib.search('x')).errors, [{ serviceId: 'jellyfin', error: 'signed_out' }]);
  stored = creds('stary');
  assert.deepEqual((await lib.search('y')).errors, [{ serviceId: 'jellyfin', error: 'signed_out' }]);
  stored = creds('tok-2');
  assert.equal((await lib.search('z')).items.length, 2, 'nowy token z sesji po ponownym zalogowaniu');

  const old = jellyfin({ fail: { items: true } });
  const lib2 = new Library({ servers: async () => [{ id: 'jellyfin', base: 'http://192.168.1.10:8096' }], readStorage: async () => creds('tok-1'), fetchImpl: old.fetchImpl });
  const r = await lib2.search('stary');
  assert.equal(r.items[0].title, 'Stary');
  assert.equal(r.items[0].type, 'tv');
});

test('Plex: token konta, hubs/search, link do szczegółów; wyłączony serwer nie blokuje', async () => {
  const fetchImpl = async (url, init) => {
    if (url.startsWith('http://10.9.9.9')) throw new Error('ECONNREFUSED');
    assert.equal(init.headers['x-plex-token'], 'plexTok123');
    const u = new URL(url);
    if (u.pathname === '/identity') return Response.json({ MediaContainer: { machineIdentifier: 'm1' } });
    if (u.pathname === '/hubs/search') return Response.json({ MediaContainer: { Hub: [
      { type: 'movie', Metadata: [{ ratingKey: '42', title: 'Shrek', year: 2001, type: 'movie' }] },
      { type: 'artist', Metadata: [{ ratingKey: '7', title: 'Shrek band', type: 'artist' }] },
    ] } });
    return new Response('', { status: 404 });
  };
  const lib = new Library({
    servers: async () => [{ id: 'plex', base: 'http://192.168.1.11:32400' }, { id: 'jellyfin', base: 'http://10.9.9.9:8096' }],
    readStorage: async (origin, key) => (key === 'myPlexAccessToken' && origin === 'http://192.168.1.11:32400' ? 'plexTok123' : key === 'jellyfin_credentials' ? creds('t', 'http://10.9.9.9:8096') : null),
    fetchImpl,
  });
  const r = await lib.search('shrek');
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].url, 'http://192.168.1.11:32400/web/index.html#!/server/m1/details?key=%2Flibrary%2Fmetadata%2F42');
  assert.deepEqual(r.errors, [{ serviceId: 'jellyfin', error: 'unreachable' }]);
  assert.deepEqual(r.sources, ['plex', 'jellyfin']);
});

test('logowanie z innego komputera, gdy tu nikt się nie zalogował; knownAuth odsyła tylko własne', async () => {
  const { fetchImpl } = jellyfin({ token: 'z-serwera' });
  let local = null;
  const lib = new Library({
    servers: async () => [{ id: 'jellyfin', base: 'http://192.168.1.10:8096' }],
    readStorage: async () => local,
    synced: (id) => (id === 'jellyfin' ? { kind: 'jellyfin', token: 'z-serwera', userId: 'u1', serverId: 'srv' } : null),
    fetchImpl,
  });
  assert.equal((await lib.search('incepcja')).items.length, 2);
  assert.deepEqual(await lib.knownAuth(), {}, 'nie odsyłamy cudzego logowania');
  local = creds('z-serwera');
  lib.checked.clear();
  assert.deepEqual(await lib.knownAuth(), { jellyfin: { kind: 'jellyfin', token: 'z-serwera', userId: 'u1', serverId: 'srv' } });
});

test('„oglądaj dalej” z biblioteki: Jellyfin Resume i Plex On Deck', async () => {
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    if (u.port === '8096') {
      if (!(init.headers.authorization || '').includes('Token="tok-1"')) return new Response('', { status: 401 });
      if (u.pathname === '/UserItems/Resume') return new Response('', { status: 404 }); // starszy serwer
      if (u.pathname === '/Users/u1/Items/Resume') {
        return Response.json({ Items: [
          { Id: 'e1', Name: 'Pilot', Type: 'Episode', SeriesName: 'Fargo', SeriesId: 's9', SeriesPrimaryImageTag: 't', ParentIndexNumber: 1, IndexNumber: 1,
            RunTimeTicks: 36000000000, UserData: { PlaybackPositionTicks: 9000000000, PlayedPercentage: 25, LastPlayedDate: '2026-12-10T20:00:00Z' } },
          { Id: 'm1', Name: 'Incepcja', Type: 'Movie', ProductionYear: 2010, RunTimeTicks: 88800000000, UserData: { PlaybackPositionTicks: 44400000000 } },
        ] });
      }
      if (u.pathname === '/Items/s9/Images/Primary') return new Response(PNG, { headers: { 'content-type': 'image/png' } });
    }
    if (u.port === '32400') {
      if (init.headers['x-plex-token'] !== 'ptok') return new Response('', { status: 401 });
      if (u.pathname === '/library/onDeck') {
        return Response.json({ MediaContainer: { Metadata: [
          { type: 'episode', ratingKey: '77', title: 'Ep', grandparentTitle: 'Dark', parentIndex: 2, index: 3, viewOffset: 600000, duration: 3000000, lastViewedAt: 1797000000 },
          { type: 'track', ratingKey: '1', title: 'Muzyka' },
        ] } });
      }
    }
    return new Response('', { status: 404 });
  };
  const lib = new Library({
    servers: async () => [{ id: 'jellyfin', base: 'http://nas:8096' }, { id: 'plex', base: 'http://nas:32400' }],
    readStorage: async () => null,
    synced: (id) => (id === 'jellyfin' ? { kind: 'jellyfin', token: 'tok-1', userId: 'u1', serverId: 'srv' } : { kind: 'plex', token: 'ptok', machine: 'm9' }),
    fetchImpl,
  });
  const r = await lib.resume();
  assert.equal(r.jellyfin.length, 2);
  const ep = r.jellyfin[0];
  assert.equal(ep.key, 'jellyfin:e1');
  assert.equal(ep.title, 'Fargo');
  assert.equal(ep.subtitle, 'S1 · E1 · Pilot');
  assert.equal(ep.url, 'http://nas:8096/web/#/details?id=e1&serverId=srv');
  assert.match(ep.image, /^data:image\/png;base64,/);
  assert.equal(ep.progress, 0.25);
  assert.equal(ep.updatedAt, Date.parse('2026-12-10T20:00:00Z'));
  assert.equal(r.jellyfin[1].progress, 0.5);
  assert.deepEqual(r.plex.map((x) => [x.key, x.title, x.subtitle, x.progress, x.updatedAt]), [['plex:77', 'Dark', 'S2 · E3 · Ep', 0.2, 1797000000000]]);
  assert.equal(r.plex[0].url, 'http://nas:32400/web/index.html#!/server/m9/details?key=%2Flibrary%2Fmetadata%2F77');

  // Serwer nie odpowiada – brak wpisu (lista zostaje jak była).
  const off = new Library({ servers: async () => [{ id: 'jellyfin', base: 'http://nas:8096' }], readStorage: async () => null, synced: () => ({ kind: 'jellyfin', token: 'zly', userId: 'u1' }), fetchImpl });
  assert.deepEqual(await off.resume(), {});
});
