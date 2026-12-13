// SPDX-License-Identifier: GPL-3.0-or-later
// Hasła (scrypt), tokeny urządzeń, kody łączenia telewizora i limit nieudanych logowań.
'use strict';

const crypto = require('node:crypto');

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const LINK_TTL_MS = 10 * 60e3;
const LINK_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // bez 0/O i 1/I
const MAX_PENDING_LINKS = 50;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password).normalize('NFC'), salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = crypto.scryptSync(String(password).normalize('NFC'), Buffer.from(salt, 'base64'), want.length, SCRYPT);
  return crypto.timingSafeEqual(want, got);
}

// Te same obliczenia przy nieistniejącym koncie: czas odpowiedzi nie zdradza, które konta są.
const DUMMY = hashPassword('wmv-dummy-password');

const validUsername = (s) => typeof s === 'string' && /^[\p{L}\p{N}._-]{1,40}$/u.test(s.trim());
const validPassword = (s) => typeof s === 'string' && s.length >= 8 && s.length <= 200;

// Nieudane logowania: najwyżej `max` na adres IP i na nazwę konta w oknie `windowMs`.
class Limiter {
  constructor({ max = 10, windowMs = 15 * 60e3, now = Date.now } = {}) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    this.hits = new Map();
  }

  blocked(...keys) {
    const t = this.now();
    return keys.some((k) => {
      const h = this.hits.get(k);
      return h && t - h.start < this.windowMs && h.count >= this.max;
    });
  }

  fail(...keys) {
    const t = this.now();
    for (const k of keys) {
      const h = this.hits.get(k);
      if (!h || t - h.start >= this.windowMs) this.hits.set(k, { start: t, count: 1 });
      else h.count++;
    }
    if (this.hits.size > 10000) this.hits.clear();
  }

  reset(...keys) {
    for (const k of keys) this.hits.delete(k);
  }
}

// Łączenie telewizora kodem: TV dostaje krótki kod do pokazania i tajny pollId do odpytywania.
// Kod zatwierdza zalogowany użytkownik (panel www albo aplikacja na telefonie / PC).
class Links {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.pending = new Map(); // pollId -> { userCode, deviceName, kind, expires, result }
  }

  sweep() {
    const t = this.now();
    for (const [id, l] of this.pending) if (t > l.expires) this.pending.delete(id);
  }

  start({ deviceName, kind, pub = null }) {
    this.sweep();
    if (this.pending.size >= MAX_PENDING_LINKS) return null;
    let userCode;
    do {
      const pick = () => Array.from({ length: 4 }, () => LINK_ALPHABET[crypto.randomInt(LINK_ALPHABET.length)]).join('');
      userCode = `${pick()}-${pick()}`;
    } while ([...this.pending.values()].some((l) => l.userCode === userCode));
    const pollId = newToken();
    this.pending.set(pollId, { userCode, deviceName, kind, pub, expires: this.now() + LINK_TTL_MS, result: null });
    return { pollId, userCode, expiresIn: LINK_TTL_MS / 1000, interval: 3 };
  }

  find(userCode) {
    this.sweep();
    const c = String(userCode || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    const want = c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : null;
    for (const l of this.pending.values()) if (l.userCode === want && !l.result) return l;
    return null;
  }

  // Zwraca { state: 'pending' | 'done' | 'gone', result }
  poll(pollId) {
    this.sweep();
    const l = this.pending.get(pollId);
    if (!l) return { state: 'gone' };
    if (!l.result) return { state: 'pending' };
    this.pending.delete(pollId);
    return { state: 'done', result: l.result };
  }
}

module.exports = { sha256, newToken, hashPassword, verifyPassword, DUMMY, validUsername, validPassword, Limiter, Links, LINK_TTL_MS };
