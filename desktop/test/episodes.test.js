// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Episodes } = require('../src/main/episodes');

test('Episodes: pobiera oceny IMDb z serwera synchronizacji, gdy zalogowany', async () => {
  const calls = [];
  const cloud = {
    loggedIn: true,
    async call(method, p) {
      calls.push([method, p]);
      return { source: 'imdb', imdbId: 'tt0903747', seasons: [{ season: 1, episodes: [{ episode: 1, rating: 9.1, votes: 89000, title: 'Pilot' }] }] };
    },
  };
  const ep = new Episodes({ cloud, justwatch: null, getSettings: () => ({ region: 'PL', language: 'pl-PL' }) });
  const r = await ep.get({ imdbId: 'tt0903747', jwId: 'ts4' });
  assert.equal(r.source, 'imdb');
  assert.equal(r.seasons[0].episodes[0].rating, 9.1);
  assert.equal(calls.length, 1);
  assert.match(calls[0][1], /^\/v2\/episodes\?imdb=tt0903747&country=PL&language=pl&jw=ts4$/);
  // Kolejne wywołanie z cache:
  await ep.get({ imdbId: 'tt0903747', jwId: 'ts4' });
  assert.equal(calls.length, 1);
});

test('Episodes: bez serwera używa TVMaze i polskich tytułów z JustWatch', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('/lookup/shows?imdb=tt0903747')) return new Response(JSON.stringify({ id: 169 }));
    if (url.includes('/shows/169/episodes')) {
      return new Response(JSON.stringify([
        { season: 1, number: 1, name: 'Pilot', rating: { average: 8.2 } },
        { season: 1, number: 2, name: 'Cat in the Bag', rating: { average: 7.9 } },
      ]));
    }
    return new Response('', { status: 404 });
  };
  const justwatch = {
    async episodes() {
      return [{ season: 1, episode: 2, title: 'Kotek w worku' }];
    },
  };
  const ep = new Episodes({ cloud: { loggedIn: false }, justwatch, getSettings: () => ({ region: 'PL', language: 'pl-PL' }), fetchImpl });
  const r = await ep.get({ imdbId: 'tt0903747', jwId: 'ts4' });
  assert.equal(r.source, 'tvmaze');
  assert.deepEqual(r.seasons, [{
    season: 1,
    episodes: [
      { episode: 1, rating: 8.2, votes: 0, title: 'Pilot' },
      { episode: 2, rating: 7.9, votes: 0, title: 'Kotek w worku' },
    ],
  }]);
});

test('Episodes: pamięć podręczna nie rośnie powyżej limitu 200 wpisów', async () => {
  const cloud = {
    loggedIn: true,
    async call() {
      return { source: 'imdb', imdbId: 'tt0000001', seasons: [] };
    },
  };
  const ep = new Episodes({ cloud, justwatch: null, getSettings: () => ({ region: 'PL', language: 'pl-PL' }) });
  for (let i = 1; i <= 215; i++) {
    await ep.get({ imdbId: `tt${String(i).padStart(7, '0')}` });
  }
  assert.equal(ep.cache.size, 200);
});
