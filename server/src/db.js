// SPDX-License-Identifier: GPL-3.0-or-later
// Dane serwera w plikach JSON na wolumenie: db.json (konta, urządzenia) i users/<id>.json (rekordy).
// Zapis atomowy (plik tymczasowy + rename), odłożony o chwilę, żeby seria zmian była jednym zapisem.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SAVE_DELAY_MS = 200;

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new Error(`Nie da się odczytać ${file}: ${e.message}`);
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* brak pliku */ }
    throw e;
  }
}

class Db {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'db.json');
    fs.mkdirSync(path.join(dir, 'users'), { recursive: true });
    const d = readJson(this.file, null);
    this.data = d || { serverId: crypto.randomUUID(), createdAt: Date.now(), users: {}, devices: {} };
    this.data.users ||= {};
    this.data.devices ||= {};
    if (!d) writeJson(this.file, this.data);
    this.userData = new Map(); // userId -> { seq, records: { key: rec } }
    this.dirty = new Set();
    this.timer = null;
  }

  get serverId() {
    return this.data.serverId;
  }

  // --- konta ---
  users() {
    return Object.values(this.data.users);
  }

  user(id) {
    return this.data.users[id] || null;
  }

  userByName(name) {
    const n = String(name || '').trim().toLowerCase();
    return this.users().find((u) => u.name.toLowerCase() === n) || null;
  }

  putUser(u) {
    this.data.users[u.id] = u;
    this.touch('db');
  }

  deleteUser(id) {
    delete this.data.users[id];
    for (const [did, d] of Object.entries(this.data.devices)) if (d.userId === id) delete this.data.devices[did];
    this.userData.delete(id);
    fs.rmSync(this.userFile(id), { force: true });
    this.touch('db');
  }

  // --- urządzenia (każde logowanie = jedno urządzenie z własnym tokenem) ---
  devices(userId) {
    return Object.values(this.data.devices).filter((d) => d.userId === userId);
  }

  device(id) {
    return this.data.devices[id] || null;
  }

  deviceByTokenHash(hash) {
    const b = Buffer.from(hash);
    return Object.values(this.data.devices).find((d) => d.tokenHash.length === hash.length && crypto.timingSafeEqual(Buffer.from(d.tokenHash), b)) || null;
  }

  putDevice(d) {
    this.data.devices[d.id] = d;
    this.touch('db');
  }

  deleteDevice(id) {
    delete this.data.devices[id];
    this.touch('db');
  }

  // --- rekordy użytkownika ---
  userFile(id) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('bad_user_id');
    return path.join(this.dir, 'users', `${id}.json`);
  }

  records(userId) {
    let u = this.userData.get(userId);
    if (!u) {
      u = readJson(this.userFile(userId), null) || { seq: 0, records: {}, keyring: null };
      u.records ||= {};
      this.userData.set(userId, u);
    }
    return u;
  }

  touchUser(userId) {
    this.touch(userId);
  }

  touch(what) {
    this.dirty.add(what);
    if (!this.timer) {
      this.timer = setTimeout(() => {
        try {
          this.flush();
        } catch (e) {
          console.error('db flush:', e.message);
        }
      }, SAVE_DELAY_MS);
    }
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    for (const what of this.dirty) {
      if (what === 'db') writeJson(this.file, this.data);
      else if (this.userData.has(what)) writeJson(this.userFile(what), this.userData.get(what));
    }
    this.dirty.clear();
  }
}

module.exports = { Db };
