// SPDX-License-Identifier: GPL-3.0-or-later
// „Na wieczór” (shared/tonight.js): kryteria dla JustWatch, tylko moje platformy, talia i „dla dwojga”.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../../shared/tonight.js');

const prov = (serviceId, kind = 'flatrate') => {
  const p = { flatrate: [], free: [], ads: [], rent: [], buy: [], cinema: [] };
  p[kind].push({ serviceId, name: serviceId, url: `https://example.com/${serviceId}` });
  return p;
};
const title = (id, serviceId, extra = {}) => ({ id, title: id, type: 'movie', year: 2015, runtime: 100, providers: prov(serviceId), ...extra });
const mine = new Set(['netflix', 'max']);

test('normalizeFilter: domyślnie filmy, abonament; nieznane kody odrzucone', () => {
  assert.deepEqual(T.normalizeFilter({}), { type: 'MOVIE', genres: [], years: 'any', length: 'any', subscriptionOnly: true });
  const f = T.normalizeFilter({ type: 'X', genres: ['drm', 'zzz', 'act', 'drm'], years: 2010, length: '90', subscriptionOnly: false });
  assert.deepEqual(f, { type: 'MOVIE', genres: ['act', 'drm'], years: '2010', length: '90', subscriptionOnly: false });
});

test('filterJson: pakiety, gatunki, lata, długość tylko dla filmów', () => {
  const f = T.normalizeFilter({ genres: ['drm'], years: '2010', length: '90' });
  assert.deepEqual(T.filterJson(f, ['nfx', 'mxx', 'nfx'], true), {
    objectTypes: ['MOVIE'], packages: ['mxx', 'nfx'], monetizationTypes: ['FLATRATE', 'FREE', 'ADS'],
    genres: ['drm'], releaseYear: { min: 2010, max: 2019 }, runtime: { min: 1, max: 90 },
  });
  const both = T.filterJson(T.normalizeFilter({ type: 'BOTH', length: '90', subscriptionOnly: false }), ['nfx'], false);
  assert.deepEqual(both.objectTypes, ['MOVIE', 'SHOW']);
  assert.equal(both.runtime, undefined);
  assert.deepEqual(both.monetizationTypes, ['FLATRATE', 'FREE', 'ADS', 'RENT', 'BUY']);
});

test('deck: tylko moje platformy, bez już pokazanych, najwyżej 5', () => {
  const f = T.normalizeFilter({});
  const found = [title('a', 'netflix'), title('b', 'disneyplus'), title('c', 'max'), title('d', 'netflix', { type: 'tv' }),
    title('e', 'netflix', { providers: prov('netflix', 'rent') }), ...['f', 'g', 'h', 'i'].map((x) => title(x, 'max'))];
  const ids = T.deck(found, f, mine, 5, new Set(['a'])).map((c) => c.title.id);
  assert.deepEqual(ids, ['c', 'f', 'g', 'h', 'i']);
  assert.equal(T.deck(found, f, mine, 5, new Set(['a']))[0].offer.serviceId, 'max');
  // Wypożyczenie tylko gdy „Tylko w abonamencie” wyłączone.
  const paid = T.deck(found, T.normalizeFilter({ subscriptionOnly: false }), mine, 9).map((c) => c.title.id);
  assert.ok(paid.includes('e'));
});

test('pair: wspólne pierwsze (z oznaczeniem), potem na zmianę', () => {
  const f = T.normalizeFilter({});
  const a = ['a1', 'c2', 'c1', 'a2', 'a3', 'me'].map((x) => title(x, 'netflix'));
  const b = ['c1', 'b1', 'c2', 'b2', 'you'].map((x) => title(x, 'max'));
  const out = T.pair(a, b, f, mine, new Set(['me', 'you']));
  assert.deepEqual(out.map((c) => c.title.id), ['c1', 'c2', 'a1', 'b1', 'a2']);
  assert.deepEqual(out.map((c) => c.both), [true, true, false, false, false]);
});
