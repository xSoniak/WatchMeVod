// SPDX-License-Identifier: GPL-3.0-or-later
// Dane o filmach i dostępności na platformach z publicznego interfejsu, z którego korzysta strona
// justwatch.com. Bez klucza i konta. To nieoficjalne API: może się zmienić, dlatego zapytania
// są tu w jednym miejscu, a wyniki trafiają do pamięci podręcznej, żeby nie obciążać serwisu.
'use strict';

const { groupOffers } = require('./services');

const API = 'https://apis.justwatch.com/graphql';
const IMG = 'https://images.justwatch.com';
const TTL = 6 * 3600e3;

const SEARCH = `query WmvSearch($filter: TitleFilter!, $country: Country!, $language: Language!, $first: Int!, $offers: OfferFilter!) {
  popularTitles(country: $country, filter: $filter, first: $first, sortBy: POPULAR, sortRandomSeed: 0) {
    edges { node {
      id objectType
      content(country: $country, language: $language) {
        title originalTitle originalReleaseYear fullPath posterUrl shortDescription
      }
      offers(country: $country, platform: WEB, filter: $offers) {
        monetizationType presentationType standardWebURL
        package { technicalName clearName icon }
      }
    } }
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
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  async search(query) {
    const q = String(query || '').trim();
    if (!q) return [];
    const { country, language } = this.locale();
    return this.cached(`s:${country}:${language}:${q.toLowerCase()}`, async () => {
      const data = await this.gql(SEARCH, {
        filter: { searchQuery: q },
        country,
        language,
        first: 20,
        offers: { bestOnly: false },
      });
      return (data.popularTitles?.edges || [])
        .map((e) => e.node)
        .filter((n) => n.objectType === 'MOVIE' || n.objectType === 'SHOW')
        .map((n) => ({
          id: n.id,
          type: n.objectType === 'SHOW' ? 'tv' : 'movie',
          title: n.content.title,
          originalTitle: n.content.originalTitle,
          year: n.content.originalReleaseYear ? String(n.content.originalReleaseYear) : '',
          overview: n.content.shortDescription || '',
          poster: imageUrl(n.content.posterUrl, 's332'),
          link: n.content.fullPath ? `https://www.justwatch.com${n.content.fullPath}` : null,
          providers: withIcons(groupOffers(this.services, n.offers)),
        }));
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

module.exports = { JustWatch, JustWatchError, imageUrl, IMG };
