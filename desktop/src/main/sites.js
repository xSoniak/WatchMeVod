// SPDX-License-Identifier: GPL-3.0-or-later
// Własne strony użytkownika („+ Add website”): kafelek jak serwis, z trwałym logowaniem w sesji WatchMeVod
// i tą samą zaszyfrowaną synchronizacją logowania co serwisy z services.json. Bez Electrona – testy w test/sites.test.js.
'use strict';

const crypto = require('node:crypto');

const MAX_SITES = 50;
const MAX_NAME = 40;
const ID_RE = /^site-[a-z0-9]{6,16}$/;
const PALETTE = ['#7C4DFF', '#00A8E1', '#E50914', '#1DB954', '#F47521', '#E6007E', '#0B3D91', '#FFB300', '#00897B', '#8E24AA'];

// Adres wpisany przez użytkownika: bez schematu dopisujemy https://. Dopuszczamy http(s), bez loginu i hasła w adresie.
function normalizeSiteUrl(text) {
  let t = String(text || '').trim();
  if (!t || /\s/.test(t)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t}`;
  try {
    const u = new URL(t);
    if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return null;
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    return u.href;
  } catch {
    return null;
  }
}

// Nazwa z adresu: www.example.com -> Example
function nameFromUrl(url) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const main = host.split('.').slice(-2, -1)[0] || host;
  return main.charAt(0).toUpperCase() + main.slice(1);
}

function colorFor(url) {
  const n = crypto.createHash('sha1').update(new URL(url).hostname).digest()[0];
  return PALETTE[n % PALETTE.length];
}

function cleanName(name) {
  return String(name || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NAME);
}

// Nowa strona. Zwraca { site } albo { error } (klucz tłumaczenia).
function makeSite({ name, url }, existing = [], { now = Date.now() } = {}) {
  const href = normalizeSiteUrl(url);
  if (!href) return { error: 'bad_url' };
  if (existing.length >= MAX_SITES) return { error: 'too_many' };
  if (existing.some((s) => s.url === href)) return { error: 'exists' };
  const site = {
    id: `site-${crypto.randomBytes(5).toString('hex')}`,
    name: cleanName(name) || nameFromUrl(href),
    url: href,
    color: colorFor(href),
    at: now,
  };
  return { site };
}

// Rekord z innego urządzenia albo z pliku ustawień: tylko poprawne pola.
function validSite(id, v) {
  if (!ID_RE.test(String(id)) || !v || typeof v !== 'object') return null;
  const url = normalizeSiteUrl(v.url);
  const name = cleanName(v.name);
  if (!url || !name) return null;
  const color = /^#[0-9a-f]{6}$/i.test(v.color || '') ? v.color : colorFor(url);
  const site = { id, name, url, color, at: Number.isFinite(v.at) ? v.at : 1 };
  const icon = validIcon(v.icon);
  if (icon) site.icon = icon;
  return site;
}

// Adres ikony strony (favicon w dobrej jakości, znaleziony przez site-icon.js na dowolnym urządzeniu).
function validIcon(text) {
  const t = String(text || '');
  if (!t || t.length > 600) return null;
  try {
    const u = new URL(t);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

function cleanSites(list) {
  const out = [];
  const seen = new Set();
  for (const s of Array.isArray(list) ? list : []) {
    const v = validSite(s?.id, s);
    if (v && !seen.has(v.id)) {
      seen.add(v.id);
      out.push(v);
    }
  }
  return out.slice(0, MAX_SITES);
}

// Strona jako serwis: otwiera się w tej samej sesji co serwisy (logowanie zostaje), bez wyszukiwarki i JustWatch.
function siteService(site) {
  return {
    id: site.id,
    name: site.name,
    color: site.color,
    drm: true, // Widevine jest dostępny w każdej karcie – strona może z niego korzystać
    home: site.url,
    searchUrl: null,
    justwatch: [],
    match: [],
    _match: [],
    custom: true,
    icon: site.icon || null,
    android: { packages: [], verified: false, phone: [] },
  };
}

module.exports = { normalizeSiteUrl, nameFromUrl, colorFor, makeSite, validSite, validIcon, cleanSites, siteService, ID_RE, MAX_SITES };
