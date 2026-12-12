// SPDX-License-Identifier: GPL-3.0-or-later
// Lista serwisów (shared/services.json) i dopasowanie dostawców z TMDB.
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
    _match: (s.tmdbMatch || []).map((re) => new RegExp(re, 'i')),
  }));
}

function publicService(s) {
  const { _match, ...rest } = s;
  return rest;
}

function buildSearchUrl(service, query) {
  if (!service.searchUrl) return null;
  return service.searchUrl.replace('{q}', encodeURIComponent(query.trim()));
}

function matchProvider(services, providerName) {
  const name = String(providerName || '').trim();
  for (const s of services) {
    if (s._match.some((re) => re.test(name))) return s.id;
  }
  return null;
}

const KINDS = ['flatrate', 'free', 'ads', 'rent', 'buy'];

// region = obiekt results.PL z /watch/providers TMDB.
// Zwraca { flatrate: [...], free, ads, rent, buy, link } gdzie element = { serviceId|null, name, logo }.
function groupProviders(services, region) {
  const out = { link: region?.link || null };
  for (const kind of KINDS) {
    const seen = new Set();
    out[kind] = [];
    for (const p of region?.[kind] || []) {
      const serviceId = matchProvider(services, p.provider_name);
      const key = serviceId || p.provider_name;
      if (seen.has(key)) continue; // np. „Netflix” i „Netflix basic with Ads”
      seen.add(key);
      out[kind].push({ serviceId, name: p.provider_name, logo: p.logo_path || null });
    }
  }
  return out;
}

// Czy tytuł jest w abonamencie / za darmo na którymś z moich serwisów.
function availableOnMine(grouped, myPlatforms) {
  const mine = new Set(myPlatforms);
  return ['flatrate', 'free', 'ads'].some((k) => grouped[k].some((p) => p.serviceId && mine.has(p.serviceId)));
}

module.exports = { loadServices, publicService, buildSearchUrl, matchProvider, groupProviders, availableOnMine, servicesFile };
