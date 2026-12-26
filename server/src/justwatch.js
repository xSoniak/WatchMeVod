// SPDX-License-Identifier: GPL-3.0-or-later
// Wyszukiwarka „gdzie obejrzeć” dla wersji w przeglądarce. Przeglądarka nie może pytać JustWatch
// bezpośrednio (CORS), więc serwer pośredniczy – tylko dla zalogowanych, z pamięcią podręczną.
// Ta sama logika co w aplikacji na komputer (desktop/src/main/justwatch.js i services.js).
// To nieoficjalne API strony justwatch.com: może się zmienić.
'use strict';

const fs = require('node:fs');

const API = 'https://apis.justwatch.com/graphql';
const IMG = 'https://images.justwatch.com';
const TTL = 6 * 3600e3;
const MAX_CACHE = 500;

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
      en: content(country: $country, language: "en") { shortDescription }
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

const KIND_OF = { FLATRATE: 'flatrate', FREE: 'free', ADS: 'ads', RENT: 'rent', BUY: 'buy', CINEMA: 'cinema' };
const KINDS = ['flatrate', 'free', 'ads', 'rent', 'buy', 'cinema'];
const QUALITY_RANK = { _8K: 5, _4K: 4, HDR: 4, DOLBY_VISION: 4, HD: 3, SD: 2, CANVAS: 1 };
const QUALITY_LABEL = { _8K: '8K', _4K: '4K', HDR: 'HDR', DOLBY_VISION: 'Dolby Vision', HD: 'HD', SD: 'SD' };

class JustWatchError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function imageUrl(pathTemplate, profile, format = 'webp') {
  if (!pathTemplate) return null;
  return IMG + pathTemplate.replace('{profile}', profile).replace('{format}', format);
}

function loadServices(file) {
  if (!file) return [];
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).services.map((s) => ({
      id: s.id,
      justwatch: s.justwatch || [],
      match: (s.match || []).map((re) => new RegExp(re, 'i')),
    }));
  } catch {
    return [];
  }
}

// Najpierw dokładny identyfikator pakietu JustWatch, potem zapasowo nazwa.
function matchProvider(services, technicalName, clearName) {
  if (technicalName) {
    const exact = services.find((s) => s.justwatch.includes(technicalName));
    if (exact) return exact.id;
  }
  const name = String(clearName || '').trim();
  if (!name) return null;
  for (const s of services) if (s.match.some((re) => re.test(name))) return s.id;
  return null;
}

// Jedna pozycja na pakiet i rodzaj oferty (z najlepszą jakością).
function groupOffers(services, offers) {
  const out = Object.fromEntries(KINDS.map((k) => [k, []]));
  const index = new Map();
  for (const o of offers || []) {
    const kind = KIND_OF[o.monetizationType];
    const pkg = o.package;
    if (!kind || !pkg) continue;
    const key = `${kind}:${pkg.technicalName}`;
    const entry = {
      serviceId: matchProvider(services, pkg.technicalName, pkg.clearName),
      name: pkg.clearName,
      url: /^https:\/\//i.test(o.standardWebURL || '') ? o.standardWebURL : null,
      icon: imageUrl(pkg.icon, 's100', 'png'),
      quality: QUALITY_LABEL[o.presentationType] || null,
      rank: QUALITY_RANK[o.presentationType] || 0,
    };
    const prev = index.get(key);
    if (prev) {
      if (entry.rank > prev.rank) Object.assign(prev, entry);
      continue;
    }
    index.set(key, entry);
    out[kind].push(entry);
  }
  for (const k of KINDS) for (const e of out[k]) delete e.rank;
  return out;
}

const COUNTRY_RE = /^[A-Z]{2}$/;
const LANG_RE = /^[a-z]{2}$/;

class JustWatch {
  constructor({ servicesFile, tonight = null, translate = null, fetchImpl = globalThis.fetch, now = Date.now }) {
    this.services = loadServices(servicesFile);
    this.tonight = tonight; // shared/tonight.js („Na wieczór”)
    // shared/translate.js – opisy, których JustWatch nie ma w wybranym języku, tłumaczone.
    this.translate = translate;
    this.translator = translate ? translate.createTranslator(fetchImpl) : null;
    this.fetch = fetchImpl;
    this.now = now;
    this.cache = new Map();
  }

  async gql(query, variables) {
    let res;
    try {
      res = await this.fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(10e3),
      });
    } catch {
      throw new JustWatchError('justwatch_network');
    }
    if (res.status === 429) throw new JustWatchError('justwatch_rate');
    if (!res.ok) throw new JustWatchError('justwatch_http');
    const json = await res.json().catch(() => null);
    if (!json || json.errors?.length) throw new JustWatchError('justwatch_schema');
    return json.data;
  }

  async cached(key, fn) {
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < TTL) return hit.data;
    const data = await fn();
    if (this.cache.size >= MAX_CACHE) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { at: this.now(), data });
    return data;
  }

  static locale(country, language) {
    const c = String(country || 'PL').toUpperCase();
    const l = String(language || 'pl').split('-')[0].toLowerCase();
    return { country: COUNTRY_RE.test(c) ? c : 'PL', language: LANG_RE.test(l) ? l : 'pl' };
  }

  async search(query, country, language) {
    const q = String(query || '').trim().slice(0, 100);
    if (!q) return [];
    const loc = JustWatch.locale(country, language);
    const found = await this.cached(`s:${loc.country}:${loc.language}:${q.toLowerCase()}`, async () => {
      const data = await this.gql(SEARCH, { filter: { searchQuery: q }, ...loc, first: 20, offers: { bestOnly: false } });
      return this.titles(data?.popularTitles?.edges, loc.language);
    });
    return this.translator ? this.translator.localize(found, loc.language) : found;
  }

  localizeCards(cards, language) {
    return this.translator ? this.translator.localizeCards(cards, JustWatch.locale(null, language).language) : cards;
  }

  titles(edges, language = 'pl') {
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
        overviewForeign: this.translate ? this.translate.foreign(n, language) : false,
        poster: imageUrl(n.content.posterUrl, 's332'),
        link: n.content.fullPath ? `https://www.justwatch.com${n.content.fullPath}` : null,
        providers: groupOffers(this.services, n.offers),
        ...(this.tonight ? this.tonight.extras(n) : {}),
        imdb: Number(n.content.scoring?.imdbScore) > 0 ? Number(n.content.scoring.imdbScore) : null,
        imdbVotes: Number(n.content.scoring?.imdbVotes) > 0 ? Number(n.content.scoring.imdbVotes) : null,
        imdbId: typeof n.content.externalIds?.imdbId === 'string' && /^tt\d{5,10}$/i.test(n.content.externalIds.imdbId) ? n.content.externalIds.imdbId : null,
        seasons: n.objectType === 'SHOW' && Number(n.totalSeasonCount) > 0 ? Number(n.totalSeasonCount) : null,
      }));
  }

  // Lista sezonów i tytułów odcinków serialu z JustWatch (w języku użytkownika).
  async episodes(id, country, language) {
    const jwId = String(id || '').trim();
    if (!/^[a-z]{1,4}\d{1,12}$/i.test(jwId)) return [];
    const loc = JustWatch.locale(country, language);
    return this.cached(`ep:${loc.country}:${loc.language}:${jwId}`, async () => {
      const data = await this.gql(EPISODES, { id: jwId, ...loc });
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

  // „Na wieczór”: identyfikatory serwisów -> nazwy pakietów JustWatch -> kody filtra (np. netflix -> nfx).
  packagesOf(serviceIds) {
    const ids = new Set(serviceIds);
    return [...new Set(this.services.filter((s) => ids.has(s.id)).flatMap((s) => s.justwatch))];
  }

  async codes(packages, country) {
    const short = await this.cached(`sn:${country}`, async () => {
      const out = {};
      for (const c of [...new Set([country, 'US'])]) {
        const data = await this.gql(this.tonight.SHORT_NAMES, { country: c });
        for (const p of data?.packages || []) if (!out[p.technicalName] && p.shortName) out[p.technicalName] = p.shortName;
      }
      return out;
    });
    return packages.map((p) => short[p]).filter(Boolean);
  }

  // Losowe tytuły z filtrem (bez pamięci podręcznej – za każdym razem inne).
  async discover(filter, packages, country, language, quality = null, first = 40) {
    const loc = JustWatch.locale(country, language);
    const data = await this.gql(this.tonight.DISCOVER, {
      filter: this.tonight.filterJson(filter, await this.codes(packages, loc.country), true, quality),
      ...loc, first: Math.min(100, first), seed: Math.floor(Math.random() * 1e6) + 1, offers: { bestOnly: false },
    });
    return this.titles(data?.popularTitles?.edges, loc.language);
  }

  // Podobne do tytułu (lista JustWatch, do 100), z tym samym filtrem platform i progiem jakości.
  async similar(id, filter, packages, country, language, quality = null) {
    const loc = JustWatch.locale(country, language);
    const key = `sim:${loc.country}:${loc.language}:${id}:${JSON.stringify(filter)}:${JSON.stringify(quality)}:${[...packages].sort()}`;
    return this.cached(key, async () => {
      const data = await this.gql(this.tonight.SIMILAR, {
        id: String(id),
        filter: this.tonight.filterJson(filter, await this.codes(packages, loc.country), false, quality),
        ...loc, first: 100, offers: { bestOnly: false },
      });
      return this.titles(data?.node?.similarTitlesV2?.edges, loc.language);
    });
  }

  // serviceId -> adres ikony (katalog regionu, zapasowo PL – serwisy z services.json – i US: YouTube, Twitch).
  async icons(country) {
    const { country: c } = JustWatch.locale(country);
    return this.cached(`p:${c}`, async () => {
      const out = {};
      for (const cc of [...new Set([c, 'PL', 'US'])]) {
        const data = await this.gql(PACKAGES, { country: cc });
        for (const p of data?.packages || []) {
          const id = matchProvider(this.services, p.technicalName, null);
          if (id && !out[id] && p.icon) out[id] = imageUrl(p.icon, 's100', 'png');
        }
      }
      return out;
    });
  }
}

module.exports = { JustWatch, JustWatchError, groupOffers, matchProvider, imageUrl };
