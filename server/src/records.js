// SPDX-License-Identifier: GPL-3.0-or-later
// Rekordy synchronizacji (protokół 2): klucz -> wartość z czasem zmiany. Ostatni zapis wygrywa.
// Opis: shared/sync-protocol-v2.md
'use strict';

const MAX_KEY = 400;
const MAX_VALUE = 256 * 1024; // logowanie do serwisu (zaszyfrowane ciasteczka) bywa duże
const MAX_RECORDS = 5000;
const MAX_FUTURE_MS = 60e3; // zegar urządzenia w przyszłości: przycinamy do czasu serwera
const TOMBSTONE_TTL_MS = 90 * 24 * 3600e3;

const KEY_RE = /^[a-z]:[^\u0000-\u001f\u007f]{1,400}$/;

// Czy rekord a wygrywa z b. Remis czasu rozstrzyga identyfikator urządzenia, żeby wynik był
// ten sam na każdym urządzeniu.
function wins(a, b) {
  if (!b) return true;
  if (a.t !== b.t) return a.t > b.t;
  return String(a.d) > String(b.d);
}

// Sprawdza i normalizuje rekord od klienta. Zwraca rekord albo null.
function clean(r, { now, deviceId }) {
  if (!r || typeof r !== 'object') return null;
  if (typeof r.k !== 'string' || r.k.length > MAX_KEY || !KEY_RE.test(r.k)) return null;
  if (!Number.isFinite(r.t) || r.t <= 0) return null;
  const out = { k: r.k, t: Math.min(Math.round(r.t), now + MAX_FUTURE_MS), d: deviceId };
  if (r.del === true) {
    out.del = true;
    return out;
  }
  if (r.v === undefined) return null;
  if (JSON.stringify(r.v).length > MAX_VALUE) return null;
  out.v = r.v;
  return out;
}

// Wprowadza zmiany klienta do zbioru użytkownika. Zwraca liczbę przyjętych.
function apply(store, changes, { now, deviceId }) {
  let accepted = 0;
  for (const raw of changes) {
    const r = clean(raw, { now, deviceId });
    if (!r) continue;
    const cur = store.records[r.k];
    if (!wins(r, cur)) continue;
    if (!cur && Object.keys(store.records).length >= MAX_RECORDS) continue;
    r.s = ++store.seq;
    store.records[r.k] = r;
    accepted++;
  }
  return accepted;
}

// Usuwa stare znaczniki usunięcia. Klient z kursorem sprzed sprzątania dostaje pełny zbiór.
function gc(store, now) {
  for (const [k, r] of Object.entries(store.records)) {
    if (r.del && now - r.t > TOMBSTONE_TTL_MS) {
      store.gcSeq = Math.max(store.gcSeq || 0, r.s);
      delete store.records[k];
    }
  }
}

// Zmiany od kursora. full: klient musi zastąpić swój zbiór tym, co dostał.
function since(store, cursor) {
  const c = Number.isInteger(cursor) && cursor >= 0 ? cursor : 0;
  const full = c > store.seq || (c > 0 && c < (store.gcSeq || 0));
  const from = full ? 0 : c;
  const changes = Object.values(store.records)
    .filter((r) => r.s > from && !(full && r.del))
    .sort((a, b) => a.s - b.s);
  return { cursor: store.seq, full, changes };
}

module.exports = { wins, clean, apply, gc, since, MAX_RECORDS, MAX_VALUE, TOMBSTONE_TTL_MS };
