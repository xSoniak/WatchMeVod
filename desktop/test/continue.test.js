// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ContinueStore, resumeUrl, isFinished, urlKey, accountEnabled } = require('../src/main/continue');

function store(t, start = 1_000_000_000_000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-cont-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  let now = start;
  const s = new ContinueStore({ dir, now: () => now });
  s.tick = (ms) => (now += ms);
  s.dir = dir;
  return s;
}

const sample = (over = {}) => ({
  serviceId: 'netflix', url: 'https://www.netflix.com/watch/1', title: 'Film', position: 600, duration: 3600, ...over,
});

test('historia: krótkie, ledwo zaczęte i obejrzane nie trafiają na listę', (t) => {
  const s = store(t);
  assert.equal(s.record(sample({ duration: 60 })), false, 'zwiastun');
  assert.equal(s.record(sample({ position: 10 })), false, 'ledwo włączone');
  assert.equal(s.record(sample({ url: 'http://x.pl/1' })), false, 'tylko https');
  assert.equal(s.record(sample()), true);
  assert.equal(s.list({}).length, 1);
  assert.equal(s.record(sample({ position: 3550 })), true, 'napisy końcowe = obejrzane');
  assert.equal(s.list({}).length, 0);
  assert.ok(isFinished(3420, 3600) && !isFinished(1000, 3600));
});

test('historia: jeden wpis na serial, najnowszy odcinek na górze', (t) => {
  const s = store(t);
  s.record(sample({ url: 'https://www.netflix.com/watch/1', title: 'Serial', subtitle: 'O1' }));
  s.tick(1000);
  s.record(sample({ url: 'https://www.netflix.com/watch/2', title: 'Serial', subtitle: 'O2' }));
  s.tick(1000);
  s.record(sample({ serviceId: 'max', url: 'https://play.hbomax.com/video/watch/9', title: 'Inny' }));
  const l = s.list({});
  assert.deepEqual(l.map((x) => x.title), ['Inny', 'Serial']);
  assert.equal(l[1].subtitle, 'O2');
  assert.equal(l[1].progress, 600 / 3600);
});

test('konta: wyłączony serwis znika, serwisy przeplatają się', (t) => {
  const s = store(t);
  s.setAccount('disney', [1, 2, 3].map((i) => ({ title: `D${i}`, url: `https://www.disneyplus.com/play/${i}` })));
  s.tick(5000);
  s.setAccount('max', [1, 2].map((i) => ({ title: `M${i}`, url: `https://play.hbomax.com/video/watch/${i}` })));
  assert.deepEqual(s.list({}).map((x) => x.title), ['M1', 'D1', 'M2', 'D2', 'D3']);
  const off = { continueWatching: { accounts: { disney: false } } };
  assert.equal(accountEnabled(off, 'disney'), false);
  assert.equal(accountEnabled(off, 'max'), true);
  assert.deepEqual(s.list(off).map((x) => x.title), ['M1', 'M2']);
  const noHistory = { continueWatching: { history: false } };
  s.record(sample());
  assert.ok(!s.list(noHistory).some((x) => x.source === 'history'));
});

test('konta: odrzucone adresy i limit pozycji', (t) => {
  const s = store(t);
  s.setAccount('youtube', [
    { title: 'ok', url: 'https://www.youtube.com/watch?v=a', image: 'javascript:alert(1)' },
    { title: 'zły', url: 'javascript:alert(1)' },
    { url: 'https://www.youtube.com/watch?v=b' },
  ]);
  const l = s.list({});
  assert.equal(l.length, 1);
  assert.equal(l[0].image, null);
  s.setAccount('youtube', Array.from({ length: 50 }, (_, i) => ({ title: `v${i}`, url: `https://www.youtube.com/watch?v=${i}` })));
  assert.equal(s.data.accounts.youtube.items.length, 30, 'z konta trzymamy najwyżej 30');
});

test('usunięte z listy: z konta nie wraca przy imporcie, z historii wraca po ponownym oglądaniu', (t) => {
  const s = store(t);
  const items = [{ title: 'A', url: 'https://www.disneyplus.com/play/a' }, { title: 'B', url: 'https://www.disneyplus.com/play/b' }];
  s.setAccount('disney', items);
  s.remove(urlKey('disney', items[0].url));
  s.tick(60e3);
  s.setAccount('disney', items);
  assert.deepEqual(s.list({}).map((x) => x.title), ['B']);
  s.setAccount('disney', items.slice(1));
  assert.deepEqual(s.data.hidden, {}, 'ukrycie znika, gdy serwis przestał pokazywać pozycję');

  s.record(sample());
  s.remove(urlKey('netflix', sample().url));
  assert.ok(!s.list({}).some((x) => x.title === 'Film'));
  s.tick(1000);
  s.record(sample({ position: 900 }));
  assert.ok(s.list({}).some((x) => x.title === 'Film'));
});

test('zapis na dysku i adres wznowienia', (t) => {
  const s = store(t);
  s.record(sample({ serviceId: 'youtube', url: 'https://www.youtube.com/watch?v=abc&list=x', title: 'Wideo', position: 125.4 }));
  const again = new ContinueStore({ dir: s.dir });
  const it = again.list({})[0];
  assert.equal(it.title, 'Wideo');
  assert.equal(it.key, 'youtube:youtube.com/watch?v=abc');
  assert.match(it.resumeUrl, /[?&]t=125s/);
  assert.equal(resumeUrl({ serviceId: 'netflix', url: 'https://www.netflix.com/watch/1', position: 50 }), 'https://www.netflix.com/watch/1');
  assert.equal((fs.statSync(path.join(s.dir, 'continue.json')).mode & 0o777).toString(8), '600');
});

test('limit pozycji z jednego serwisu (domyślnie 3, ustawienie 1–5)', (t) => {
  const s = store(t);
  s.setAccount('youtube', Array.from({ length: 15 }, (_, i) => ({ title: `v${i}`, url: `https://www.youtube.com/watch?v=${i}` })));
  s.setAccount('max', [1, 2].map((i) => ({ title: `M${i}`, url: `https://play.hbomax.com/video/watch/${i}` })));
  const count = (l, id) => l.filter((x) => x.serviceId === id).length;
  assert.equal(count(s.list({}), 'youtube'), 3);
  assert.equal(count(s.list({ continuePerService: 1 }), 'youtube'), 1);
  assert.equal(count(s.list({ continuePerService: 5 }), 'youtube'), 5);
  assert.equal(count(s.list({ continuePerService: 9 }), 'youtube'), 3, 'spoza zakresu = domyślnie');
  assert.equal(count(s.list({ continuePerService: 1 }), 'max'), 1);
});

test('biblioteka: pozycje z Plex/Jellyfin (http, okładka data:), wyłączenie i ukrycie', (t) => {
  const s = store(t);
  const now = 1_000_000_000_000;
  s.record(sample({ updatedAt: now }));
  s.setLibrary('jellyfin', [
    { key: 'jellyfin:e1', url: 'http://nas:8096/web/#/details?id=e1', title: 'Fargo', subtitle: 'S1 · E1', image: 'data:image/png;base64,AA', progress: 0.25, updatedAt: now - 5 },
    { key: 'jellyfin:x', url: 'javascript:alert(1)', title: 'Zły' },
  ]);
  let list = s.list({});
  assert.deepEqual(list.map((x) => x.key), ['netflix:netflix.com/watch/1', 'jellyfin:e1']);
  assert.equal(list[1].image, 'data:image/png;base64,AA');
  assert.equal(list[1].resumeUrl, 'http://nas:8096/web/#/details?id=e1');
  assert.equal(s.list({ continueWatching: { accounts: { jellyfin: false } } }).length, 1);
  // Ukryta wraca dopiero, gdy obejrzysz ją znowu (nowsza data z serwera).
  s.remove('jellyfin:e1');
  assert.equal(s.list({}).length, 1);
  s.tick(1000);
  s.setLibrary('jellyfin', [{ key: 'jellyfin:e1', url: 'http://nas:8096/web/#/details?id=e1', title: 'Fargo', updatedAt: now + 10_000 }]);
  assert.equal(s.list({})[0].key, 'jellyfin:e1');
  // Nie idzie do pliku ani na serwer synchronizacji.
  s.save();
  assert.ok(!fs.readFileSync(path.join(s.dir, 'continue.json'), 'utf8').includes('Fargo'));
});
