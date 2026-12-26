// SPDX-License-Identifier: GPL-3.0-or-later
// Dane o filmach i dostępności na platformach z publicznego interfejsu, z którego korzysta strona
// justwatch.com. Bez klucza i konta. To nieoficjalne API: może się zmienić, dlatego zapytania
// są tu w jednym miejscu, a wyniki trafiają do pamięci podręcznej, żeby nie obciążać serwisu.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { groupOffers } = require('./services');

// shared/*.js – w zbudowanej aplikacji w resources/shared, w trybie dev obok desktop/.
function loadShared(name) {
  const packaged = process.resourcesPath && path.join(process.resourcesPath, 'shared', name);
  return require(packaged && fs.existsSync(packaged) ? packaged : path.join(__dirname, '..', '..', '..', 'shared', name));
}
const tonight = loadShared('tonight.js');
const translate = loadShared('translate.js');

const API = 'https://apis.justwatch.com/graphql';
const IMG = 'https://images.justwatch.com';
const TTL = 6 * 3600e3;
const MAX_CACHE = 400;

const SEARCH = `query WmvSearch($filter: TitleFilter!, $country: Country!, $language: Language!, $first: Int!, $offers: OfferFilter!) {
  popularTitles(country: $country, filter: $filter, first: $first, sortBy: POPULAR, sortRandomSeed: 0) {
    edges { node {
      id objectType
      content(country: $country, language: $language) {
        title originalTitle originalReleaseYear fullPath posterUrl shortDescription runtime genres { shortName }
        scoring { imdbScore imdbVotes }
        externalIds { imdbId }
      }
      ... on Show { totalSeasonCount }
      ${translate.EN_DESC}
      offers(country: $country, platform: WEB, filter: $offers) {
        monetizationType presentationType standardWebURL
        package { technicalName clearName icon }
      }
    } }
  }
}`;

const EPISODES = `query WmvEpisodes($id: ID!, $country: Country!, $language: Language!) {
  node(id: $id) {
    ... on Show {
      seasons {
        content(country: $country, language: $language) { seasonNumber }
        episodes {
          content(country: $country, language: $language) {
            seasonNumber episodeNumber title
          }
        }
      }
    }
  }
}`;

const PACKAGES = `query WmvPackages($country: Country!) {
  packages(country: $country, platform: WEB) { technicalName clearName icon }
}`;

class JustWatchError extends Error {
  // message: angielski tekst (klucz tłumaczenia), vars: wartości do wstawienia ({status} itd.)
  constructor(message, code, vars) {
    super(message.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m)));
    this.key = message;
    this.vars = vars;
    this.code = code;
  }
}

// Ścieżki JustWatch mają postać /poster/123/{profile}/nazwa.{format}
function imageUrl(pathTemplate, profile, format = 'webp') {
  if (!pathTemplate) return null;
  return IMG + pathTemplate.replace('{profile}', profile).replace('{format}', format);
}

class JustWatch {
  constructor({ getSettings, services, fetchImpl = globalThis.fetch }) {
    this.getSettings = getSettings;
    this.services = services;
    this.fetch = fetchImpl;
    this.cache = new Map(); // klucz -> { at, data }
    this.translator = translate.createTranslator(fetchImpl);
  }

  // Opisy, których JustWatch nie ma w wybranym języku (shared/translate.js), przetłumaczone.
  localize(titles) {
    return this.translator.localize(titles, this.locale().language);
  }

  localizeCards(cards) {
    return this.translator.localizeCards(cards, this.locale().language);
  }

  locale() {
    const { region, language } = this.getSettings();
    return { country: region || 'PL', language: String(language || 'pl').split('-')[0] };
  }

  async gql(query, variables) {
    let res;
    try {
      res = await this.fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
      });
    } catch {
      throw new JustWatchError('No connection to JustWatch – check your internet.', 'NETWORK');
    }
    if (res.status === 429) throw new JustWatchError('JustWatch is limiting requests for now – try again in a minute.', 'RATE');
    if (!res.ok) throw new JustWatchError('JustWatch: error {status}', 'HTTP', { status: res.status });
    const json = await res.json();
    if (json.errors?.length) throw new JustWatchError('JustWatch changed its data format: {msg}', 'SCHEMA', { msg: json.errors[0].message });
    return json.data;
  }

  async cached(key, fn) {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;
    const data = await fn();
    this.cache.delete(key);
    if (this.cache.size >= MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  async search(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const { country, language } = this.locale();
    const found = await this.cached(`s:${country}:${language}:${q.toLowerCase()}`, async () => {
      const data = await this.gql(SEARCH, {
        filter: { searchQuery: q },
        country,
        language,
        first: 20,
        offers: { bestOnly: false },
      });
      return this.titles(data.popularTitles?.edges);
    });
    return this.localize(found);
  }

  titles(edges) {
    const { language } = this.locale();
    return (edges || [])
      .map((e) => e.node)
      .filter((n) => n && n.content && (n.objectType === 'MOVIE' || n.objectType === 'SHOW'))
      .map((n) => ({
        id: n.id,
        type: n.objectType === 'SHOW' ? 'tv' : 'movie',
        title: n.content.title,
        originalTitle: n.content.originalTitle,
        year: n.content.originalReleaseYear ? String(n.content.originalReleaseYear) : '',
        overview: n.content.shortDescription || '',
        overviewForeign: translate.foreign(n, language),
        poster: imageUrl(n.content.posterUrl, 's332'),
        link: n.content.fullPath ? `https://www.justwatch.com${n.content.fullPath}` : null,
        providers: withIcons(groupOffers(this.services, n.offers)),
        ...tonight.extras(n),
        imdb: Number(n.content.scoring?.imdbScore) > 0 ? Number(n.content.scoring.imdbScore) : null,
        imdbVotes: Number(n.content.scoring?.imdbVotes) > 0 ? Number(n.content.scoring.imdbVotes) : null,
        imdbId: typeof n.content.externalIds?.imdbId === 'string' && /^tt\d{5,10}$/i.test(n.content.externalIds.imdbId) ? n.content.externalIds.imdbId : null,
        seasons: n.objectType === 'SHOW' && Number(n.totalSeasonCount) > 0 ? Number(n.totalSeasonCount) : null,
      }));
  }

  async episodes(id) {
    const jwId = String(id || '').trim();
    if (!/^[a-z]{1,4}\d{1,12}$/i.test(jwId)) return [];
    const { country, language } = this.locale();
    return this.cached(`ep:${country}:${language}:${jwId}`, async () => {
      const data = await this.gql(EPISODES, { id: jwId, country, language });
      const out = [];
      for (const s of data?.node?.seasons || []) {
        const sNum = Number(s?.content?.seasonNumber);
        for (const ep of s?.episodes || []) {
          const c = ep?.content;
          const sn = Number(c?.seasonNumber) || sNum;
          const en = Number(c?.episodeNumber);
          if (sn > 0 && en > 0) out.push({ season: sn, episode: en, title: c?.title || '' });
        }
      }
      return out;
    });
  }

  // technicalName -> shortName (kod, po którym filtruje JustWatch, np. netflix -> nfx).
  async shortNames() {
    const { country } = this.locale();
    return this.cached(`sn:${country}`, async () => {
      const out = {};
      for (const c of [...new Set([country, 'US'])]) {
        const data = await this.gql(tonight.SHORT_NAMES, { country: c });
        for (const p of data.packages || []) if (!out[p.technicalName] && p.shortName) out[p.technicalName] = p.shortName;
      }
      return out;
    });
  }

  async codes(packages) {
    const short = await this.shortNames();
    return packages.map((p) => short[p]).filter(Boolean);
  }

  // „Na wieczór”: losowe tytuły z filtrem (packages = technicalName moich platform). Bez pamięci podręcznej.
  async discover(filter, packages, quality = null, first = 40) {
    const { country, language } = this.locale();
    const data = await this.gql(tonight.DISCOVER, {
      filter: tonight.filterJson(filter, await this.codes(packages), true, quality),
      country, language, first: Math.min(100, first),
      seed: Math.floor(Math.random() * 1e6) + 1,
      offers: { bestOnly: false },
    });
    return this.titles(data.popularTitles?.edges);
  }

  // Tytuły podobne do id (lista JustWatch „podobne”, do 100), z tym samym filtrem platform i progiem jakości.
  async similar(id, filter, packages, quality = null) {
    const { country, language } = this.locale();
    const key = `sim:${country}:${language}:${id}:${JSON.stringify(filter)}:${JSON.stringify(quality)}:${[...packages].sort()}`;
    return this.cached(key, async () => {
      const data = await this.gql(tonight.SIMILAR, {
        id: String(id),
        filter: tonight.filterJson(filter, await this.codes(packages), false, quality),
        country, language, first: 100,
        offers: { bestOnly: false },
      });
      return this.titles(data.node?.similarTitlesV2?.edges);
    });
  }

  // technicalName -> ścieżka ikony, z katalogu regionu i zapasowo US (np. YouTube, Twitch).
  async packageIcons() {
    const { country } = this.locale();
    return this.cached(`p:${country}`, async () => {
      const icons = {};
      for (const c of [...new Set([country, 'US'])]) {
        const data = await this.gql(PACKAGES, { country: c });
        for (const p of data.packages || []) if (!icons[p.technicalName] && p.icon) icons[p.technicalName] = p.icon;
      }
      return icons;
    });
  }
}

function withIcons(groups) {
  for (const list of Object.values(groups)) {
    for (const p of list) {
      p.icon = imageUrl(p.iconPath, 's100', 'png');
      delete p.iconPath;
    }
  }
  return groups;
}

module.exports = { JustWatch, JustWatchError, imageUrl, IMG, tonight };
