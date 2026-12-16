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
  assert.deepEqual(T.normalizeFilter({}), { type: 'MOVIE', genres: [], years: 'any', length: 'any', subscriptionOnly: true, polish: false });
  const f = T.normalizeFilter({ type: 'X', genres: ['drm', 'zzz', 'act', 'drm'], years: 2010, length: '90', subscriptionOnly: false });
  assert.deepEqual(f, { type: 'MOVIE', genres: ['act', 'drm'], years: '2010', length: '90', subscriptionOnly: false, polish: false });
  assert.equal(T.normalizeFilter({ polish: 'yes' }).polish, false, 'tylko true włącza filtr');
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
  assert.equal(both.productionCountries, undefined);
  assert.deepEqual(T.filterJson(T.normalizeFilter({ polish: true }), ['nfx'], false).productionCountries, ['PL']);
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

test('sameSeries: części jednej serii, ale nie przypadkowo podobne tytuły', () => {
  const same = (a, b, oa, ob) => T.sameSeries({ title: a, originalTitle: oa }, { title: b, originalTitle: ob });
  assert.ok(same('Harry Potter i Kamień Filozoficzny', 'Harry Potter i Insygnia Śmierci: Część 1'));
  assert.ok(same('Igrzyska śmierci', 'Igrzyska śmierci: W pierścieniu ognia'));
  assert.ok(same('Shrek', 'Shrek 2'));
  assert.ok(same('Kosogłos. Część 1', 'Igrzyska śmierci', 'The Hunger Games: Mockingjay', 'The Hunger Games'));
  assert.ok(!same('The Lord of the Rings', 'Lord of War'));
  assert.ok(!same('Star Wars', 'Star Trek'));
  assert.ok(!same('Up', 'Up in the Air'));
  assert.ok(!same('Władca Pierścieni', 'Władca much'));
});

test('pair: bez kolejnych części wpisanych filmów, jeden tytuł z serii, gatunek z obu na początku', () => {
  const f = T.normalizeFilter({});
  const n = (id, name, original, genres = ['fnt']) => title(id, 'netflix', { title: name, originalTitle: original, genres });
  const hp = n('hp1', 'Harry Potter i Kamień Filozoficzny', 'Harry Potter and the Philosopher\'s Stone', ['fnt', 'fml']);
  const hg = n('hg1', 'Igrzyska śmierci', 'The Hunger Games', ['scf', 'act']);
  const a = [n('hp2', 'Harry Potter i Komnata Tajemnic', 'Harry Potter and the Chamber of Secrets'),
    n('lotr1', 'Władca Pierścieni: Drużyna Pierścienia', null, ['fnt', 'act']), n('lotr3', 'Władca Pierścieni: Powrót króla', null, ['fnt', 'act']),
    n('narnia', 'Opowieści z Narnii', null, ['fnt', 'fml'])];
  const b = [n('hg2', 'Igrzyska śmierci: W pierścieniu ognia', 'The Hunger Games: Catching Fire'),
    n('div', 'Niezgodna', 'Divergent', ['scf', 'act']), n('maze', 'Więzień labiryntu', 'The Maze Runner', ['scf', 'trl'])];
  const out = T.pair(a, b, f, mine, new Set(['hp1', 'hg1']), 5, [hp, hg]);
  assert.deepEqual(out.map((c) => c.title.id), ['lotr1', 'div', 'maze', 'narnia']);
  assert.deepEqual(out.map((c) => c.both), [true, false, false, false]);
});

test('pair: „Pokaż inne propozycje” – już pokazane na końcu; progi jakości po kolei', async () => {
  const f = T.normalizeFilter({});
  const n = (id, name, original, genres = ['fnt']) => title(id, 'netflix', { title: name, originalTitle: original, genres });
  const hp = n('hp1', 'Harry Potter i Kamień Filozoficzny', 'Harry Potter and the Philosopher\'s Stone', ['fnt', 'fml']);
  const hg = n('hg1', 'Igrzyska śmierci', 'The Hunger Games', ['scf', 'act']);
  const a = [n('lotr1', 'Władca Pierścieni: Drużyna Pierścienia', null, ['fnt', 'act']), n('lotr3', 'Władca Pierścieni: Powrót króla', null, ['fnt', 'act']),
    n('narnia', 'Opowieści z Narnii', null, ['fnt', 'fml'])];
  const b = [n('div', 'Niezgodna', 'Divergent', ['scf', 'act']), n('maze', 'Więzień labiryntu', 'The Maze Runner', ['scf', 'trl'])];
  const next = T.pair(a, b, f, mine, new Set(['hp1', 'hg1']), 2, [hp, hg], new Set(['lotr1', 'div']));
  assert.deepEqual(next.map((c) => c.title.id), ['lotr3', 'maze']);

  // pairTiered: trzy progi (dobrze oceniane, łagodniej, bez progu); kolejne wywołanie – inne propozycje.
  const asked = [];
  const similar = async (id, q) => { asked.push(q && q.score); return id === 'hp1' ? a : b; };
  const seen = new Set();
  const first = await T.pairTiered(similar, 'hp1', 'hg1', f, mine, 2, [hp, hg], seen);
  assert.deepEqual(first.map((c) => c.title.id), ['lotr1', 'div']);
  assert.deepEqual(asked, [6.5, 6.5]);
  const second = await T.pairTiered(similar, 'hp1', 'hg1', f, mine, 2, [hp, hg], seen);
  assert.deepEqual(second.map((c) => c.title.id), ['lotr3', 'maze']);

  const qf = T.filterJson(T.normalizeFilter({ type: 'SHOW' }), ['nfx'], true, T.QUALITY[0]);
  assert.deepEqual([qf.imdbScore, qf.imdbVotes], [{ min: 6.5 }, { min: 10000 }]);
  assert.equal(T.count('15'), 15);
  assert.equal(T.count('7'), 5);
});
