// SPDX-License-Identifier: GPL-3.0-or-later
// Oceny wszystkich odcinków serialu:
// 1) gdy aplikacja jest połączona z serwerem WatchMeVod Sync – pobiera oficjalne oceny IMDb (/v2/episodes),
// 2) bez serwera (lub gdy serwer nie obsługuje /v2/episodes) – awaryjnie z publicznego TVMaze API
//    i opcjonalnie uzupełnia tytuły odcinków z JustWatch w języku użytkownika.
'use strict';

const TTL = 6 * 3600e3;
const MAX_CACHE = 200;
const TVMAZE = 'https://api.tvmaze.com';
const IMDB_RE = /^tt\d{5,10}$/i;

class Episodes {
  constructor({ cloud, justwatch, getSettings, fetchImpl = globalThis.fetch }) {
    this.cloud = cloud;
    this.justwatch = justwatch;
    this.getSettings = getSettings;
    this.fetch = fetchImpl;
    this.cache = new Map();
  }

  async get({ imdbId, jwId } = {}) {
    const id = String(imdbId || '').trim();
    if (!IMDB_RE.test(id)) throw new Error('No IMDb identifier for this series.');
    const s = this.getSettings();
    const country = s.region || 'PL';
    const language = String(s.language || 'pl').split('-')[0];
    const mode = this.cloud?.loggedIn ? 'cloud' : 'tvmaze';
    const key = `${mode}:${country}:${language}:${id}:${jwId || ''}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;

    let data = null;
    if (this.cloud?.loggedIn) {
      try {
        const qs = new URLSearchParams({ imdb: id, country, language });
        if (jwId) qs.set('jw', jwId);
        const res = await this.cloud.call('GET', `/v2/episodes?${qs}`, undefined, { timeout: 25e3 });
        if (res && Array.isArray(res.seasons)) data = res;
      } catch {
        // Starszy serwer lub brak łączności z serwerem – przechodzimy na awaryjne źródło TVMaze.
      }
    }
    if (!data) data = await this.fromTvMaze(id, jwId);
    this.cache.delete(key);
    if (this.cache.size >= MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  async fromTvMaze(imdbId, jwId) {
    const [showRes, jwEps] = await Promise.all([
      this.fetch(`${TVMAZE}/lookup/shows?imdb=${encodeURIComponent(imdbId)}`, { signal: AbortSignal.timeout(10e3) }).catch(() => null),
      jwId && this.justwatch ? this.justwatch.episodes(jwId).catch(() => []) : Promise.resolve([]),
    ]);
    if (!showRes || (showRes.status !== 200 && showRes.status !== 404)) {
      throw new Error('Couldn’t load episode ratings – try again shortly.');
    }
    const titles = new Map();
    for (const e of jwEps) if (e.title) titles.set(`${e.season}:${e.episode}`, e.title);

    let eps = [];
    if (showRes.status === 200) {
      const show = await showRes.json().catch(() => null);
      if (show?.id) {
        const epRes = await this.fetch(`${TVMAZE}/shows/${show.id}/episodes`, { signal: AbortSignal.timeout(10e3) }).catch(() => null);
        if (epRes?.ok) eps = await epRes.json().catch(() => []);
      }
    }

    const bySeason = new Map();
    for (const e of Array.isArray(eps) ? eps : []) {
      const sn = Number(e?.season);
      const en = Number(e?.number);
      if (!(sn > 0 && en > 0)) continue;
      const rating = Number(e?.rating?.average) > 0 ? Number(e.rating.average) : null;
      let list = bySeason.get(sn);
      if (!list) { list = []; bySeason.set(sn, list); }
      list.push({
        episode: en,
        rating,
        votes: 0,
        title: titles.get(`${sn}:${en}`) || e?.name || '',
      });
    }
    const seasons = [...bySeason.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([season, episodes]) => ({
        season,
        episodes: episodes.sort((a, b) => a.episode - b.episode),
      }));
    return { source: 'tvmaze', imdbId, seasons };
  }
}

module.exports = { Episodes };
