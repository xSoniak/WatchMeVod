// SPDX-License-Identifier: GPL-3.0-or-later
// Lista serwisów (shared/services.json) i dopasowanie ofert z JustWatch do naszych serwisów.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

function servicesFile() {
  // W zbudowanej aplikacji shared/ leży w resources/, w trybie dev obok desktop/.
  const packaged = process.resourcesPath && path.join(process.resourcesPath, 'shared', 'services.json');
  if (packaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, '..', '..', '..', 'shared', 'services.json');
}

function loadServices(file = servicesFile()) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return data.services.map((s) => ({
    ...s,
    justwatch: s.justwatch || [],
    _match: (s.match || []).map((re) => new RegExp(re, 'i')),
  }));
}

function publicService(s) {
  const { _match, ...rest } = s;
  return rest;
}

function buildSearchUrl(service, query) {
  if (!service.searchUrl || !service.home) return null;
  return service.searchUrl
    .replace('{home}', service.home.replace(/\/+$/, ''))
    .replace('{q}', encodeURIComponent(query.trim()));
}

// Adres serwera wpisany przez użytkownika (Plex, Jellyfin): dopuszczamy http(s), dopisujemy http://,
// gdy brak, i obcinamy część aplikacji webowej (/web/…, #…) – zostaje adres serwera.
function normalizeServerUrl(text) {
  let t = String(text || '').trim();
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) t = `http://${t}`;
  try {
    const u = new URL(t);
    if (!u.hostname) return null;
    const p = u.pathname.replace(/\/web(\/.*)?$/i, '').replace(/\/+$/, '');
    return `${u.protocol}//${u.host}${p}`;
  } catch {
    return null;
  }
}

// { local, remote } z ustawień (starsze wersje trzymały jeden adres jako tekst).
function serverUrls(service, serviceUrls = {}) {
  const v = serviceUrls[service.id];
  const o = typeof v === 'string' ? { local: v } : v || {};
  return { local: normalizeServerUrl(o.local), remote: normalizeServerUrl(o.remote) };
}

// Kopia serwisu z adresem serwera (base) albo bez niego: Plex wraca wtedy do app.plex.tv,
// a Jellyfin (needsUrl) nie ma strony głównej.
function withServer(service, base) {
  if (!service.server) return service;
  if (!base) return service.needsUrl ? { ...service, home: null } : service;
  return {
    ...service,
    home: base + service.server.webPath,
    searchUrl: base + service.server.searchPath,
    serverBase: base,
  };
}

// Bez sprawdzania sieci: adres w domu, a gdy go nie ma – poza domem.
function resolveService(service, serviceUrls = {}) {
  if (!service.server) return service;
  const { local, remote } = serverUrls(service, serviceUrls);
  return withServer(service, local || remote);
}

// Automatyczne przełączanie: gdy podano oba adresy, sprawdzamy, czy serwer w domu odpowiada
// (probe(url) -> bool), i jeśli nie – łączymy się z adresem publicznym.
async function pickServer(service, serviceUrls, probe) {
  if (!service.server) return { service, using: null };
  const { local, remote } = serverUrls(service, serviceUrls);
  let using = local ? 'local' : remote ? 'remote' : null;
  if (local && remote && !(await probe(local + service.server.probePath))) using = 'remote';
  return { service: withServer(service, using === 'local' ? local : using === 'remote' ? remote : null), using };
}

// Najpierw dokładny identyfikator pakietu JustWatch, potem zapasowo nazwa.
function matchProvider(services, technicalName, clearName) {
  if (technicalName) {
    const exact = services.find((s) => s.justwatch.includes(technicalName));
    if (exact) return exact.id;
  }
  const name = String(clearName || '').trim();
  if (!name) return null;
  for (const s of services) {
    if (s._match.some((re) => re.test(name))) return s.id;
  }
  return null;
}

// Rodzaje ofert JustWatch (monetizationType) -> nasze grupy.
const KIND_OF = { FLATRATE: 'flatrate', FREE: 'free', ADS: 'ads', RENT: 'rent', BUY: 'buy', CINEMA: 'cinema' };
const KINDS = ['flatrate', 'free', 'ads', 'rent', 'buy', 'cinema'];
const QUALITY_RANK = { _8K: 5, _4K: 4, HDR: 4, DOLBY_VISION: 4, HD: 3, SD: 2, CANVAS: 1 };
const QUALITY_LABEL = { _8K: '8K', _4K: '4K', HDR: 'HDR', DOLBY_VISION: 'Dolby Vision', HD: 'HD', SD: 'SD' };

function emptyGroups() {
  return Object.fromEntries(KINDS.map((k) => [k, []]));
}

// offers = tablica ofert z JustWatch. Zwraca { flatrate: [...], free, ads, rent, buy, cinema },
// element = { serviceId|null, name, url, iconPath, quality }. Jedna pozycja na pakiet i rodzaj
// (z najlepszą jakością).
function groupOffers(services, offers) {
  const out = emptyGroups();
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
      iconPath: pkg.icon || null,
      quality: QUALITY_LABEL[o.presentationType] || null,
      _rank: QUALITY_RANK[o.presentationType] || 0,
    };
    const prev = index.get(key);
    if (prev) {
      if (entry._rank > prev._rank) Object.assign(prev, entry);
      continue;
    }
    index.set(key, entry);
    out[kind].push(entry);
  }
  for (const k of KINDS) for (const e of out[k]) delete e._rank;
  return out;
}

// Czy tytuł jest w abonamencie / za darmo na którymś z moich serwisów.
function availableOnMine(grouped, myPlatforms) {
  const mine = new Set(myPlatforms);
  return ['flatrate', 'free', 'ads'].some((k) => grouped[k].some((p) => p.serviceId && mine.has(p.serviceId)));
}

module.exports = {
  loadServices, publicService, buildSearchUrl, normalizeServerUrl, serverUrls, resolveService, pickServer, matchProvider, groupOffers, emptyGroups, availableOnMine, servicesFile, KINDS,
};
