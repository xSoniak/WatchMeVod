// SPDX-License-Identifier: GPL-3.0-or-later
// „Na wieczór” (Tonight): losowanie filmów z moich platform i „dla dwojga” (podobne do dwóch tytułów).
// Wspólne dla komputera (desktop/src/main) i serwera (server/src) – bez zależności, sam Node.
// Odpowiednik na Androida: android-tv/core/.../data/Tonight.kt (te same kody i zasady).
'use strict';

// Gatunki JustWatch (shortName) z angielską nazwą – klucz tłumaczenia.
const GENRES = [
  ['act', 'Action'], ['cmy', 'Comedy'], ['drm', 'Drama'], ['trl', 'Thriller'], ['crm', 'Crime'],
  ['scf', 'Sci-fi'], ['fnt', 'Fantasy'], ['hrr', 'Horror'], ['rma', 'Romance'], ['ani', 'Animation'],
  ['fml', 'Family'], ['doc', 'Documentary'], ['hst', 'History'], ['war', 'War'], ['msc', 'Music'],
  ['spt', 'Sport'], ['wsn', 'Western'],
];
const TYPES = [['MOVIE', 'Movies'], ['SHOW', 'TV series'], ['BOTH', 'Movies and series']];
const YEARS = [
  ['any', 'Any year'], ['2020', '2020 and newer'], ['2010', '2010–2019'], ['2000', '2000–2009'],
  ['1990', '1990–1999'], ['old', 'Before 1990'],
];
const LENGTHS = [['any', 'Any length'], ['90', 'Up to 90 min'], ['120', 'Up to 2 h'], ['long', 'Over 2 h']];

const YEAR_RANGE = { 2020: [2020, 2100], 2010: [2010, 2019], 2000: [2000, 2009], 1990: [1990, 1999], old: [1880, 1989] };
const RUNTIME_RANGE = { 90: [1, 90], 120: [1, 120], long: [121, 1000] };

// Rodzaje ofert „w cenie” i z wypożyczeniem/kupnem (kolejność = kolejność wyboru oferty do otwarcia).
const INCLUDED = ['flatrate', 'free', 'ads'];
const PAID = ['rent', 'buy'];
const MONETIZATION = { flatrate: 'FLATRATE', free: 'FREE', ads: 'ADS', rent: 'RENT', buy: 'BUY' };

const NODE = `id objectType
      content(country: $country, language: $language) {
        title originalTitle originalReleaseYear fullPath posterUrl shortDescription runtime genres { shortName }
      }
      offers(country: $country, platform: WEB, filter: $offers) {
        monetizationType presentationType standardWebURL
        package { technicalName clearName icon }
      }`;

const DISCOVER = `query WmvTonight($filter: TitleFilter!, $country: Country!, $language: Language!, $first: Int!, $seed: Int!, $offers: OfferFilter!) {
  popularTitles(country: $country, filter: $filter, first: $first, sortBy: RANDOM, sortRandomSeed: $seed) {
    edges { node { ${NODE} } }
  }
}`;

const SIMILAR = `query WmvSimilar($id: ID!, $filter: TitleFilter, $country: Country!, $language: Language!, $first: Int!, $offers: OfferFilter!) {
  node(id: $id) { ... on MovieOrShow {
    similarTitlesV2(country: $country, filter: $filter, first: $first) { edges { node { ${NODE} } } }
  } }
}`;

const SHORT_NAMES = `query WmvPackageCodes($country: Country!) {
  packages(country: $country, platform: WEB) { technicalName shortName }
}`;

const pick = (list, v, dflt) => (list.some(([k]) => k === v) ? v : dflt);

// Kryteria z sieci/IPC: tylko znane kody (reszta – wartości domyślne).
function normalizeFilter(f = {}) {
  const genres = Array.isArray(f.genres) ? [...new Set(f.genres.filter((g) => GENRES.some(([k]) => k === g)))].sort() : [];
  return {
    type: pick(TYPES, f.type, 'MOVIE'),
    genres,
    years: pick(YEARS, String(f.years ?? 'any'), 'any'),
    length: pick(LENGTHS, String(f.length ?? 'any'), 'any'),
    subscriptionOnly: f.subscriptionOnly !== false,
  };
}

function kinds(subscriptionOnly) {
  return subscriptionOnly ? INCLUDED : [...INCLUDED, ...PAID];
}

// TitleFilter dla JustWatch. shortNames – kody pakietów moich platform (np. nfx).
function filterJson(f, shortNames, withGenres) {
  const out = {
    objectTypes: f.type === 'SHOW' ? ['SHOW'] : f.type === 'BOTH' ? ['MOVIE', 'SHOW'] : ['MOVIE'],
    packages: [...new Set(shortNames)].sort(),
    monetizationTypes: kinds(f.subscriptionOnly).map((k) => MONETIZATION[k]),
  };
  if (withGenres && f.genres.length) out.genres = [...f.genres].sort();
  const y = YEAR_RANGE[f.years];
  if (y) out.releaseYear = { min: y[0], max: y[1] };
  const r = RUNTIME_RANGE[f.length];
  if (f.type === 'MOVIE' && r) out.runtime = { min: r[0], max: r[1] };
  return out;
}

// Najlepsza oferta na moich platformach (abonament, za darmo, z reklamami, potem wypożyczenie i kupno).
function bestOffer(t, mine, subscriptionOnly) {
  for (const k of kinds(subscriptionOnly)) {
    const p = (t.providers?.[k] || []).find((x) => x.serviceId && mine.has(x.serviceId));
    if (p) return { ...p, kind: k };
  }
  return null;
}

function keep(t, f, mine) {
  if (!bestOffer(t, mine, f.subscriptionOnly)) return false;
  if (f.type === 'MOVIE' && t.type !== 'movie') return false;
  if (f.type === 'SHOW' && t.type !== 'tv') return false;
  const r = RUNTIME_RANGE[f.length];
  if (t.type === 'movie' && r && t.runtime && (t.runtime < r[0] || t.runtime > r[1])) return false;
  const y = YEAR_RANGE[f.years];
  const year = Number(t.year);
  if (y && year && (year < y[0] || year > y[1])) return false;
  return true;
}

const card = (t, f, mine, both = false) => ({ title: t, both, offer: bestOffer(t, mine, f.subscriptionOnly) });

// Talia z losowania: najwyżej n kart, najpierw tytuły spoza skip (już pokazanych).
function deck(found, f, mine, n = 5, skip = new Set()) {
  const ok = found.filter((t) => keep(t, f, mine));
  const seen = new Set();
  const out = [];
  for (const pass of [ok.filter((t) => !skip.has(t.id)), ok]) {
    for (const t of pass) {
      if (out.length >= n || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(card(t, f, mine));
    }
  }
  return out;
}

// Dla dwojga: najpierw podobne do obu (wyżej te wysoko na obu listach), potem na zmianę z każdej listy.
function pair(a, b, f, mine, exclude, n = 5) {
  const clean = (list) => {
    const s = new Set();
    return list.filter((t) => !exclude.has(t.id) && keep(t, f, mine) && !s.has(t.id) && s.add(t.id));
  };
  const okA = clean(a);
  const okB = clean(b);
  const posA = new Map(okA.map((t, i) => [t.id, i]));
  const posB = new Map(okB.map((t, i) => [t.id, i]));
  const both = okA.filter((t) => posB.has(t.id)).sort((x, y) => (posA.get(x.id) + posB.get(x.id)) - (posA.get(y.id) + posB.get(y.id)));
  const out = new Map();
  for (const t of both) if (out.size < n) out.set(t.id, card(t, f, mine, true));
  let ia = 0;
  let ib = 0;
  let turnA = true;
  while (out.size < n && (ia < okA.length || ib < okB.length)) {
    const fromA = (turnA && ia < okA.length) || ib >= okB.length;
    const t = fromA ? okA[ia++] : okB[ib++];
    turnA = !turnA;
    if (!out.has(t.id)) out.set(t.id, card(t, f, mine));
  }
  return [...out.values()];
}

// Pola „Na wieczór” z węzła JustWatch (dokłada je do tytułu w formacie wyszukiwarki).
function extras(node) {
  const c = node?.content || {};
  return {
    genres: (c.genres || []).map((g) => g?.shortName).filter(Boolean),
    runtime: Number(c.runtime) > 0 ? Number(c.runtime) : null,
  };
}

module.exports = {
  GENRES, TYPES, YEARS, LENGTHS, DISCOVER, SIMILAR, SHORT_NAMES,
  normalizeFilter, filterJson, bestOffer, keep, deck, pair, extras, kinds,
};
