// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadServices, buildSearchUrl, matchProvider, groupOffers, availableOnMine } = require('../src/main/services');

const services = loadServices(path.join(__dirname, '..', '..', 'shared', 'services.json'));
const offer = (type, tech, name, url, q = 'HD') => ({
  monetizationType: type, presentationType: q, standardWebURL: url, package: { technicalName: tech, clearName: name, icon: `/icon/1/{profile}/${tech}.{format}` },
});

test('services.json ma unikalne id, poprawne pola i nie dubluje pakietów JustWatch', () => {
  const ids = services.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  const pk = services.flatMap((s) => s.justwatch);
  assert.equal(new Set(pk).size, pk.length);
  for (const s of services) {
    assert.match(s.home, /^https:\/\//);
    assert.match(s.color, /^#[0-9a-f]{6}$/i);
    assert.ok(s.justwatch.length, `${s.id} bez pakietu JustWatch`);
    if (s.searchUrl) assert.ok(s.searchUrl.includes('{q}'), s.id);
  }
});

test('dopasowanie pakietów JustWatch (PL)', () => {
  const cases = {
    netflix: 'netflix', max: 'max', disneyplus: 'disney', amazonprimevideo: 'prime', amazon: 'prime',
    appletvplus: 'appletv', itunes: 'appletv', skyshowtime: 'skyshowtime', playerpl: 'player',
    polsatboxgo: 'polsatboxgo', tvp: 'tvpvod', canalpluspremiumpl: 'canalplus', premierycanalplus: 'canalplus',
    cdapremium: 'cda', rakuten: null, cinemacity: null,
  };
  for (const [tech, id] of Object.entries(cases)) assert.equal(matchProvider(services, tech, ''), id, tech);
  assert.equal(matchProvider(services, 'nieznany', 'Canal+ Sport'), 'canalplus', 'zapasowo po nazwie');
});

test('adres wyszukiwania koduje tytuł', () => {
  const nf = services.find((s) => s.id === 'netflix');
  assert.equal(buildSearchUrl(nf, ' Gra o tron & co '), 'https://www.netflix.com/search?q=Gra%20o%20tron%20%26%20co');
  assert.equal(buildSearchUrl(services.find((s) => s.id === 'player'), 'x'), null);
});

test('grupowanie ofert: jedna pozycja na pakiet, najlepsza jakość, tylko https', () => {
  const g = groupOffers(services, [
    offer('FLATRATE', 'max', 'HBO Max', 'https://play.hbomax.com/movie/1', 'HD'),
    offer('FLATRATE', 'max', 'HBO Max', 'https://play.hbomax.com/movie/1?4k', '_4K'),
    offer('RENT', 'amazon', 'Amazon Video', 'https://www.amazon.com/x'),
    offer('RENT', 'rakuten', 'Rakuten TV', 'javascript:alert(1)'),
    offer('CINEMA', 'multikino', 'MultiKino', 'https://www.multikino.pl/filmy/x', 'CANVAS'),
    offer('UNKNOWN', 'x', 'X', 'https://x'),
  ]);
  assert.equal(g.flatrate.length, 1);
  assert.equal(g.flatrate[0].quality, '4K');
  assert.equal(g.flatrate[0].url, 'https://play.hbomax.com/movie/1?4k');
  assert.equal(g.rent[0].serviceId, 'prime');
  assert.equal(g.rent[1].url, null, 'link spoza https odrzucony');
  assert.equal(g.cinema[0].name, 'MultiKino');
  assert.equal(availableOnMine(g, ['max']), true);
  assert.equal(availableOnMine(g, ['prime']), false, 'wypożyczenie nie liczy się jako abonament');
});

test('rozpoznawanie ID dodatku ze sklepu Chrome', () => {
  // Bez ładowania electron: wyciągamy samą funkcję z pliku.
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'src', 'main', 'extensions.js'), 'utf8');
  const fn = new Function(`${src.match(/function parseExtensionId[\s\S]*?\n}\n/)[0]}; return parseExtensionId;`)();
  const bw = 'nngceckbapebfimnlniiiahkandclblb';
  assert.equal(fn(bw), bw);
  assert.equal(fn(`https://chromewebstore.google.com/detail/bitwarden-password-manager/${bw}`), bw);
  assert.equal(fn(`https://chromewebstore.google.com/detail/${bw}?hl=pl`), bw);
  assert.equal(fn('https://example.com/'), null);
  assert.equal(fn('zzzz'), null);
});

test('tytuł do pastylki „Teraz odtwarzane” bez nazwy serwisu', () => {
  const Module = require('node:module');
  const orig = Module._load;
  Module._load = (req, ...a) => (req === 'electron' ? {} : orig(req, ...a));
  try {
    const { cleanTitle } = require('../src/main/views.js');
    assert.equal(cleanTitle('Ed Sheeran - Shape of You (Official Music Video) - YouTube', 'YouTube'), 'Ed Sheeran - Shape of You (Official Music Video)');
    assert.equal(cleanTitle('(3) YouTube', 'YouTube'), '');
    assert.equal(cleanTitle('Netflix', 'Netflix'), '');
    assert.equal(cleanTitle('Diuna | Disney+', 'Disney+'), 'Diuna');
  } finally {
    Module._load = orig;
  }
});
