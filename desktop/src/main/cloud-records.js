// SPDX-License-Identifier: GPL-3.0-or-later
// Synchronizacja z serwerem (protokół 2): przekład stanu komputera na rekordy i z powrotem.
// Bez Electrona i sieci – testy w test/cloud.test.js. Klucze: shared/sync-protocol-v2.md
'use strict';

const crypto = require('node:crypto');
const { validSite } = require('./sites');

// Ustawienia przenoszone 1:1 (klucz s:<nazwa>). Synchronizowane też z TV w protokole 1: pierwsze cztery.
const PLAIN = ['myPlatforms', 'region', 'language', 'continuePerService', 'pauseOnLeave', 'remoteOverlay'];
const V1_SYNCED = new Set(['myPlatforms', 'region', 'language', 'continuePerService']);

// JSON z posortowanymi kluczami: ten sam stan daje ten sam skrót na każdym urządzeniu.
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}
const hash = (v) => crypto.createHash('sha1').update(stable(v)).digest('base64url');

function wins(a, b) {
  if (!b) return true;
  if (a.t !== b.t) return a.t > b.t;
  return String(a.d) > String(b.d);
}

const historyValue = ({ key, source, ...rest }) => rest;

// Stan komputera jako rekordy: { klucz: { v, t } }. t to „naturalny” czas zmiany – używany tylko
// przy pierwszym połączeniu z serwerem (potem liczy się chwila wykrycia zmiany).
function localRecords(settings, cont, serviceIds) {
  const s = settings;
  const out = {};
  const base = s.updatedAt || 1;
  for (const k of PLAIN) if (s[k] !== undefined) out[`s:${k}`] = { v: s[k], t: V1_SYNCED.has(k) ? base : 1 };
  const cw = s.continueWatching || {};
  out['s:continueHistory'] = { v: cw.history !== false, t: 1 };
  for (const id of serviceIds) {
    if (id.startsWith('site-')) continue; // własne strony: bez importu z konta i bez wspólnej blokady reklam
    out[`s:continueAccount:${id}`] = { v: cw.accounts?.[id] !== false, t: 1 };
    out[`s:adblock:${id}`] = { v: !!s.adblock?.[id], t: 1 };
  }
  for (const [id, v] of Object.entries(s.serviceUrls || {})) if (v) out[`s:serviceUrl:${id}`] = { v, t: 1 };
  for (const site of s.customSites || []) out[`s:site:${site.id}`] = { v: { name: site.name, url: site.url, color: site.color, ...(site.icon ? { icon: site.icon } : {}) }, t: site.at || 1 };
  for (const it of cont.history || []) out[`c:${it.key}`] = { v: historyValue(it), t: it.updatedAt || 1 };
  for (const [id, acc] of Object.entries(cont.accounts || {})) out[`i:${id}`] = { v: acc, t: acc.at || 1 };
  for (const [key, at] of Object.entries(cont.hidden || {})) out[`h:${key}`] = { v: at, t: at || 1 };
  return out;
}

// Klucze, którymi zarządza komputer: tylko takie może usuwać, gdy zniknęły z jego stanu.
// Rekordy innych urządzeń i nowszych wersji (nieznane klucze) zostają nietknięte.
function managed(k) {
  if (k.startsWith('c:') || k.startsWith('i:') || k.startsWith('h:')) return true;
  if (k.startsWith('s:serviceUrl:') || k.startsWith('s:site:')) return true;
  return false;
}

// Zmiany do wysłania: porównanie stanu z cieniem (ostatnio uzgodnionym z serwerem).
// first: pierwsza synchronizacja – wysyłamy wszystko z naturalnymi czasami, serwer rozstrzygnie.
function diff(local, shadow, { now, first = false }) {
  const changes = [];
  for (const [k, { v, t }] of Object.entries(local)) {
    const sh = shadow[k];
    const h = hash(v);
    if (first) {
      if (!sh || (sh.h !== h && t > sh.t)) changes.push({ k, v, t });
      continue;
    }
    if (!sh || sh.del || sh.h !== h) changes.push({ k, v, t: now });
  }
  if (!first) {
    for (const [k, sh] of Object.entries(shadow)) {
      if (!sh.del && managed(k) && !(k in local)) changes.push({ k, del: true, t: now });
    }
  }
  return changes;
}

// Wprowadza wygrywające rekordy z serwera do stanu komputera.
// Zwraca { settingsPatch | null, contChanged, sessions: [rekordy x:] }.
function applyRemote(remote, { settings, cont }) {
  const patch = {};
  const s = settings;
  let cw = null;
  let adblock = null;
  let urls = null;
  let sites = null;
  let v1Time = 0;
  let contChanged = false;
  const sessions = [];
  for (const r of remote) {
    const { k } = r;
    const v = r.del ? undefined : r.v;
    if (k.startsWith('s:')) {
      const name = k.slice(2);
      if (PLAIN.includes(name)) {
        if (v !== undefined && validSetting(name, v)) {
          patch[name] = v;
          if (V1_SYNCED.has(name)) v1Time = Math.max(v1Time, r.t);
        }
      } else if (name === 'continueHistory') {
        cw ||= structuredClone(s.continueWatching || { history: true, accounts: {} });
        cw.history = v !== false;
      } else if (name.startsWith('continueAccount:')) {
        cw ||= structuredClone(s.continueWatching || { history: true, accounts: {} });
        cw.accounts ||= {};
        const id = name.slice('continueAccount:'.length);
        if (v === false) cw.accounts[id] = false;
        else delete cw.accounts[id];
      } else if (name.startsWith('adblock:')) {
        adblock ||= { ...(s.adblock || {}) };
        adblock[name.slice('adblock:'.length)] = v === true;
      } else if (name.startsWith('serviceUrl:')) {
        urls ||= { ...(s.serviceUrls || {}) };
        const id = name.slice('serviceUrl:'.length);
        if (v && typeof v === 'object') urls[id] = v;
        else delete urls[id];
      } else if (name.startsWith('site:')) {
        sites ||= [...(s.customSites || [])];
        const id = name.slice('site:'.length);
        const site = v === undefined ? null : validSite(id, { ...v, at: r.t });
        const i = sites.findIndex((x) => x.id === id);
        if (site && i >= 0) sites[i] = site;
        else if (site) sites.push(site);
        else if (v === undefined && i >= 0) sites.splice(i, 1);
      }
    } else if (k.startsWith('c:')) {
      const key = k.slice(2);
      cont.history = (cont.history || []).filter((x) => x.key !== key);
      if (v && typeof v === 'object' && /^https:\/\//.test(v.url || '')) {
        cont.history.push({ ...v, key, source: 'history' });
        cont.history.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      }
      contChanged = true;
    } else if (k.startsWith('i:')) {
      const id = k.slice(2);
      if (v && Array.isArray(v.items)) cont.accounts[id] = v;
      else delete cont.accounts[id];
      contChanged = true;
    } else if (k.startsWith('h:')) {
      const key = k.slice(2);
      if (typeof v === 'number') cont.hidden[key] = v;
      else delete cont.hidden[key];
      contChanged = true;
    } else if (k.startsWith('x:')) {
      sessions.push(r);
    }
  }
  if (cw) patch.continueWatching = cw;
  if (adblock) patch.adblock = adblock;
  if (urls) patch.serviceUrls = urls;
  if (sites) patch.customSites = sites;
  // Telewizor połączony starym sposobem (protokół 1) też ma dostać zmianę: znacznik musi urosnąć.
  if (v1Time) patch.updatedAt = Math.max(s.updatedAt || 0, v1Time);
  return { settingsPatch: Object.keys(patch).length ? patch : null, contChanged, sessions };
}

function validSetting(name, v) {
  switch (name) {
    case 'myPlatforms':
      return Array.isArray(v) && v.every((x) => typeof x === 'string');
    case 'region':
    case 'language':
      return typeof v === 'string' && v.length <= 10;
    case 'continuePerService':
      return Number.isInteger(v) && v >= 1 && v <= 5;
    default:
      return typeof v === 'boolean';
  }
}

// Adresy serwera: najpierw lokalne (sieć domowa), potem pozostałe.
function isLocalUrl(u) {
  try {
    const h = new URL(u).hostname;
    return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(h) || h.endsWith('.local') || h.endsWith('.lan') || h === 'localhost' || !h.includes('.');
  } catch {
    return false;
  }
}

function normalizeUrl(text) {
  let t = String(text || '').trim().replace(/\/+$/, '');
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) t = `http://${t}`;
  try {
    const u = new URL(t);
    if (u.pathname !== '/' || u.search || u.hash || u.username) return null;
    if (u.protocol === 'http:' && !u.port) u.port = '47800';
    return u.origin;
  } catch {
    return null;
  }
}

function orderUrls(urls, { recentlyFailed = new Set() } = {}) {
  const uniq = [...new Set(urls.map(normalizeUrl).filter(Boolean))];
  const local = uniq.filter(isLocalUrl);
  const other = uniq.filter((u) => !isLocalUrl(u));
  const fresh = (u) => !recentlyFailed.has(u);
  // Lokalny adres, który przed chwilą nie odpowiadał, próbujemy dopiero po zdalnym (jesteśmy poza domem).
  return [...local.filter(fresh), ...other.filter(fresh), ...local.filter((u) => !fresh(u)), ...other.filter((u) => !fresh(u))];
}

module.exports = { stable, hash, wins, localRecords, managed, diff, applyRemote, normalizeUrl, orderUrls, isLocalUrl, PLAIN };
