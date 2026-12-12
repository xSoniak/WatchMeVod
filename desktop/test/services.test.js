// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadServices, buildSearchUrl, matchProvider, groupProviders, availableOnMine } = require('../src/main/services');

const services = loadServices(path.join(__dirname, '..', '..', 'shared', 'services.json'));

test('services.json ma unikalne id i poprawne pola', () => {
  const ids = services.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of services) {
    assert.match(s.home, /^https:\/\//);
    assert.match(s.color, /^#[0-9a-f]{6}$/i);
    if (s.searchUrl) assert.ok(s.searchUrl.includes('{q}'), s.id);
  }
});

test('dopasowanie nazw dostawców TMDB', () => {
  const cases = {
    Netflix: 'netflix', 'Netflix basic with Ads': 'netflix', Max: 'max', 'HBO Max': 'max',
    'Disney Plus': 'disney', 'Amazon Prime Video': 'prime', 'Amazon Prime Video with Ads': 'prime',
    'Apple TV Plus': 'appletv', SkyShowtime: 'skyshowtime', Player: 'player', 'Polsat Box Go': 'polsatboxgo',
    'Canal+': 'canalplus', 'TVP VOD': 'tvpvod', 'CDA Premium': 'cda', 'Rakuten TV': null, 'Apple TV Store': null,
  };
  for (const [name, id] of Object.entries(cases)) assert.equal(matchProvider(services, name), id, name);
});

test('adres wyszukiwania koduje tytuł', () => {
  const nf = services.find((s) => s.id === 'netflix');
  assert.equal(buildSearchUrl(nf, ' Gra o tron & co '), 'https://www.netflix.com/search?q=Gra%20o%20tron%20%26%20co');
  assert.equal(buildSearchUrl(services.find((s) => s.id === 'player'), 'x'), null);
});

test('grupowanie usuwa duplikaty i filtr „moje platformy”', () => {
  const g = groupProviders(services, {
    link: 'https://www.themoviedb.org/movie/1/watch?locale=PL',
    flatrate: [{ provider_name: 'Netflix' }, { provider_name: 'Netflix basic with Ads' }, { provider_name: 'Rakuten TV' }],
    rent: [{ provider_name: 'Amazon Prime Video' }],
  });
  assert.equal(g.flatrate.length, 2);
  assert.equal(g.rent[0].serviceId, 'prime');
  assert.equal(availableOnMine(g, ['netflix']), true);
  assert.equal(availableOnMine(g, ['prime']), false, 'wypożyczenie nie liczy się jako abonament');
  assert.deepEqual(groupProviders(services, undefined).flatrate, []);
});
