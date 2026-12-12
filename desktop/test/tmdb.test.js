// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadServices } = require('../src/main/services');
const { Tmdb, authFor } = require('../src/main/tmdb');

const services = loadServices(path.join(__dirname, '..', '..', 'shared', 'services.json'));

function fakeFetch(routes, log) {
  return async (url, opts) => {
    log.push({ url: String(url), opts });
    const u = new URL(url);
    const body = routes[u.pathname];
    if (!body) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => body };
  };
}

test('klucz v3 jako parametr, token v4 w nagłówku', () => {
  assert.deepEqual(authFor('abc123'), { param: 'abc123' });
  assert.deepEqual(authFor('eyJhbGciOi.x.y'), { header: 'Bearer eyJhbGciOi.x.y' });
  assert.throws(() => authFor(''), /Brak klucza/);
});

test('wyszukiwanie łączy wyniki z dostępnością w regionie', async () => {
  const log = [];
  const tmdb = new Tmdb({
    services,
    getSettings: () => ({ tmdbKey: 'k', region: 'PL', language: 'pl-PL' }),
    fetchImpl: fakeFetch({
      '/3/search/multi': { results: [
        { id: 1, media_type: 'movie', title: 'Diuna', original_title: 'Dune', release_date: '2021-09-15', poster_path: '/p.jpg' },
        { id: 2, media_type: 'person', name: 'Ktoś' },
        { id: 3, media_type: 'tv', name: 'Serial', first_air_date: '2020-01-01' },
      ] },
      '/3/movie/1/watch/providers': { results: { PL: { flatrate: [{ provider_name: 'HBO Max' }] }, US: { flatrate: [{ provider_name: 'Netflix' }] } } },
      '/3/tv/3/watch/providers': { results: {} },
    }, log),
  });
  const items = await tmdb.search('diuna');
  assert.equal(items.length, 2);
  assert.equal(items[0].year, '2021');
  assert.equal(items[0].poster, 'https://image.tmdb.org/t/p/w342/p.jpg');
  assert.equal(items[0].providers.flatrate[0].serviceId, 'max');
  assert.deepEqual(items[1].providers.flatrate, []);
  assert.match(log[0].url, /language=pl-PL/);
  assert.match(log[0].url, /api_key=k/);
  await tmdb.search('diuna');
  assert.equal(log.filter((l) => l.url.includes('/movie/1/watch')).length, 1, 'dostawcy z pamięci podręcznej');
});
