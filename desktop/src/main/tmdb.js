// SPDX-License-Identifier: GPL-3.0-or-later
// Klient TMDB: wyszukiwanie tytułów i dostępność na platformach (dane JustWatch przez TMDB).
'use strict';

const { groupProviders } = require('./services');

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';

class TmdbError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

function authFor(key) {
  const k = String(key || '').trim();
  if (!k) throw new TmdbError('Brak klucza TMDB – dodaj go w Ustawieniach.', 'NO_KEY');
  // Token v4 (JWT) idzie w nagłówku, klucz v3 jako parametr.
  return k.startsWith('eyJ') ? { header: `Bearer ${k}` } : { param: k };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const n = i++;
      out[n] = await fn(items[n], n);
    }
  });
  await Promise.all(workers);
  return out;
}

class Tmdb {
  constructor({ getSettings, services, fetchImpl = globalThis.fetch }) {
    this.getSettings = getSettings;
    this.services = services;
    this.fetch = fetchImpl;
    this.providerCache = new Map(); // `${type}:${id}:${region}` -> { at, data }
  }

  async get(pathname, params = {}) {
    const auth = authFor(this.getSettings().tmdbKey);
    const url = new URL(API + pathname);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    if (auth.param) url.searchParams.set('api_key', auth.param);
    const headers = { accept: 'application/json' };
    if (auth.header) headers.authorization = auth.header;
    const res = await this.fetch(url, { headers });
    if (res.status === 401) throw new TmdbError('TMDB odrzuciło klucz – sprawdź go w Ustawieniach.', 'BAD_KEY');
    if (!res.ok) throw new TmdbError(`TMDB: błąd ${res.status}`, 'HTTP');
    return res.json();
  }

  async providers(type, id) {
    const { region } = this.getSettings();
    const key = `${type}:${id}:${region}`;
    const hit = this.providerCache.get(key);
    if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.data;
    const json = await this.get(`/${type}/${id}/watch/providers`);
    const data = groupProviders(this.services, json.results?.[region]);
    this.providerCache.set(key, { at: Date.now(), data });
    return data;
  }

  async search(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const { language } = this.getSettings();
    const json = await this.get('/search/multi', { query: q, language, include_adult: 'false', page: '1' });
    const items = (json.results || [])
      .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
      .slice(0, 20);
    return mapLimit(items, 6, async (r) => ({
      id: r.id,
      type: r.media_type,
      title: r.title || r.name,
      originalTitle: r.original_title || r.original_name,
      year: (r.release_date || r.first_air_date || '').slice(0, 4),
      overview: r.overview,
      poster: r.poster_path ? `${IMG}/w342${r.poster_path}` : null,
      providers: await this.providers(r.media_type, r.id).catch(() => groupProviders(this.services, null)),
    }));
  }
}

module.exports = { Tmdb, TmdbError, authFor, IMG };
