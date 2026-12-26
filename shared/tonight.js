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

// Ile kart w talii (ustawienie telefonu; komputer i panel – domyślnie 5).
const COUNTS = [3, 5, 10, 15];
const DEFAULT_COUNT = 5;

// Progi jakości po kolei: najpierw dobrze oceniane i znane (IMDb ≥ 6,5, ≥ 20 tys. głosów), gdy to za mało –
// łagodniej (≥ 6,0, ≥ 3 tys.), na końcu bez progu – żeby nie podsuwać tytułów, których nikt nie zna.
const QUALITY = [{ score: 6.5, votes: 20000 }, { score: 6.0, votes: 3000 }, null];

const YEAR_RANGE = { 2020: [2020, 2100], 2010: [2010, 2019], 2000: [2000, 2009], 1990: [1990, 1999], old: [1880, 1989] };
const RUNTIME_RANGE = { 90: [1, 90], 120: [1, 120], long: [121, 1000] };

// Rodzaje ofert „w cenie” i z wypożyczeniem/kupnem (kolejność = kolejność wyboru oferty do otwarcia).
const INCLUDED = ['flatrate', 'free', 'ads'];
const PAID = ['rent', 'buy'];
const MONETIZATION = { flatrate: 'FLATRATE', free: 'FREE', ads: 'ADS', rent: 'RENT', buy: 'BUY' };

const NODE = `id objectType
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
    polish: f.polish === true, // tylko polskie produkcje; przełącznik widać tylko w polskim interfejsie
  };
}

function kinds(subscriptionOnly) {
  return subscriptionOnly ? INCLUDED : [...INCLUDED, ...PAID];
}

// TitleFilter dla JustWatch. shortNames – kody pakietów moich platform (np. nfx); quality – próg z QUALITY.
function filterJson(f, shortNames, withGenres, quality = null) {
  const out = {
    objectTypes: f.type === 'SHOW' ? ['SHOW'] : f.type === 'BOTH' ? ['MOVIE', 'SHOW'] : ['MOVIE'],
    packages: [...new Set(shortNames)].sort(),
    monetizationTypes: kinds(f.subscriptionOnly).map((k) => MONETIZATION[k]),
  };
  if (withGenres && f.genres.length) out.genres = [...f.genres].sort();
  const y = YEAR_RANGE[f.years];
  if (y) out.releaseYear = { min: y[0], max: y[1] };
  if (f.polish) out.productionCountries = ['PL'];
  const r = RUNTIME_RANGE[f.length];
  if (f.type === 'MOVIE' && r) out.runtime = { min: r[0], max: r[1] };
  if (quality) {
    out.imdbScore = { min: quality.score };
    out.imdbVotes = { min: f.type === 'SHOW' ? Math.floor(quality.votes / 2) : quality.votes };
  }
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
  if (f.type === 'MOVIE' && t.type === 'movie' && r && t.runtime && (t.runtime < r[0] || t.runtime > r[1])) return false;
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

// Słowa, które nie wyróżniają serii (przedimki i spójniki w kilku językach).
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'i', 'w', 'na', 'z', 'do', 'der', 'die', 'das', 'le', 'la', 'de', 'el']);

// Tytuł jako słowa: małe litery, bez polskich znaków i interpunkcji, bez przedimka na początku.
function words(title) {
  if (!title) return [];
  const plain = String(title).toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/ł/g, 'l');
  const w = plain.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return w.length > 1 && ['the', 'a', 'an'].includes(w[0]) ? w.slice(1) : w;
}

// Części jednej serii: wspólny początek z co najmniej dwoma znaczącymi słowami („Harry Potter i …”)
// albo cały krótszy tytuł jest początkiem dłuższego („Shrek” i „Shrek 2”).
function sameWords(x, y) {
  if (!x.length || !y.length) return false;
  let k = 0;
  while (k < x.length && k < y.length && x[k] === y[k]) k++;
  if (!k) return false;
  if (x.slice(0, k).filter((w) => !STOP.has(w) && w.length >= 3).length >= 2) return true;
  return (k === x.length || k === y.length) && x[0].length >= 4 && !STOP.has(x[0]);
}

const names = (t) => [words(t.title), words(t.originalTitle)].filter((w) => w.length);
const sameSeries = (a, b) => names(a).some((x) => names(b).some((y) => sameWords(x, y)));

// Dla dwojga: bez innych części serii wpisanych filmów (seeds) i najwyżej jeden tytuł z serii. Kolejność:
// 1) z obu list „podobne” (wyżej te wysoko na obu), 2) z gatunkiem wspólnym z każdym z wpisanych filmów,
// 3) reszta na zmianę z każdej listy. Grupy 1 i 2 mają znak „Pasuje obojgu”. Tytuły ze skip (już pokazane
// przy tej parze) idą dopiero wtedy, gdy nowych jest za mało – kolejne „Pokaż inne” daje inne propozycje.
function pair(a, b, f, mine, exclude, n = 5, seeds = [], skip = new Set()) {
  const clean = (list) => {
    const s = new Set();
    return list.filter((t) => !exclude.has(t.id) && keep(t, f, mine) && !seeds.some((x) => sameSeries(t, x)) && !s.has(t.id) && s.add(t.id));
  };
  const okA = clean(a);
  const okB = clean(b);
  const posA = new Map(okA.map((t, i) => [t.id, i]));
  const posB = new Map(okB.map((t, i) => [t.id, i]));
  const gA = new Set(seeds[0]?.genres || []);
  const gB = new Set(seeds[1]?.genres || []);
  const fitsBoth = (t) => gA.size > 0 && gB.size > 0 && (t.genres || []).some((g) => gA.has(g)) && (t.genres || []).some((g) => gB.has(g));
  const inBoth = okA.filter((t) => posB.has(t.id)).sort((x, y) => (posA.get(x.id) + posB.get(x.id)) - (posA.get(y.id) + posB.get(y.id)));
  const alternating = [];
  for (let ia = 0, ib = 0, turnA = true; ia < okA.length || ib < okB.length; turnA = !turnA) {
    alternating.push((turnA && ia < okA.length) || ib >= okB.length ? okA[ia++] : okB[ib++]);
  }
  const out = new Map();
  const take = (list, both) => {
    for (const t of list) {
      if (out.size >= n) return;
      if (out.has(t.id) || [...out.values()].some((c) => sameSeries(c.title, t))) continue;
      out.set(t.id, card(t, f, mine, both));
    }
  };
  for (const fresh of [true, false]) {
    const pass = (list) => (fresh ? list.filter((t) => !skip.has(t.id)) : list);
    take(pass(inBoth), true);
    take(pass(alternating.filter(fitsBoth)), true);
    take(pass(alternating), false);
  }
  return [...out.values()];
}

const uniq = (list) => {
  const s = new Set();
  return list.filter((t) => !s.has(t.id) && s.add(t.id));
};

// Losowanie z progami jakości: discover(quality) daje tytuły; łagodniejszy próg tylko, gdy nowych jest za mało.
// seen – tytuły już pokazane (uzupełniane, najwyżej 300).
async function drawTiered(discover, f, mine, n, seen) {
  let found = [];
  for (const q of QUALITY) {
    found = uniq([...found, ...(await discover(q))]);
    if (deck(found, f, mine, n, seen).filter((c) => !seen.has(c.title.id)).length >= n) break;
  }
  const cards = deck(found, f, mine, n, seen);
  for (const c of cards) seen.add(c.title.id);
  while (seen.size > 300) seen.delete(seen.values().next().value);
  return cards;
}

// Dla dwojga z progami jakości: similar(id, quality) daje „podobne”; seen – już pokazane przy tej parze
// (gdy pokazano wszystko, zaczyna od nowa).
async function pairTiered(similar, a, b, f, mine, n, seeds, seen) {
  let la = [];
  let lb = [];
  let cards = [];
  for (const q of QUALITY) {
    const [xa, xb] = await Promise.all([similar(a, q), similar(b, q)]);
    la = uniq([...la, ...xa]);
    lb = uniq([...lb, ...xb]);
    cards = pair(la, lb, f, mine, new Set([a, b]), n, seeds, seen);
    if (cards.filter((c) => !seen.has(c.title.id)).length >= n) break;
  }
  if (!cards.some((c) => !seen.has(c.title.id))) seen.clear();
  for (const c of cards) seen.add(c.title.id);
  return cards;
}

const count = (v) => (COUNTS.includes(Number(v)) ? Number(v) : DEFAULT_COUNT);

// Pola „Na wieczór” z węzła JustWatch (dokłada je do tytułu w formacie wyszukiwarki).
function extras(node) {
  const c = node?.content || {};
  return {
    genres: (c.genres || []).map((g) => g?.shortName).filter(Boolean),
    runtime: Number(c.runtime) > 0 ? Number(c.runtime) : null,
    imdb: Number(c.scoring?.imdbScore) > 0 ? Number(c.scoring.imdbScore) : null,
  };
}

module.exports = {
  GENRES, TYPES, YEARS, LENGTHS, COUNTS, DEFAULT_COUNT, QUALITY, DISCOVER, SIMILAR, SHORT_NAMES,
  normalizeFilter, sameSeries, filterJson, bestOffer, keep, deck, pair, extras, kinds, drawTiered, pairTiered, count,
};
