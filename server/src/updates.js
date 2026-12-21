// SPDX-License-Identifier: GPL-3.0-or-later
// Aktualizacje aplikacji z serwera: w katalogu updates/ (w danych serwera) leżą pliki z wydania,
// np. WatchMeVod-TV-26.25.0.apk, WatchMeVod-Telefon-26.25.0.apk, WatchMeVod-26.21.0-x86_64.AppImage.
// Serwer podaje najnowszą wersję każdej aplikacji (z sumą SHA-256) i wydaje plik zalogowanym urządzeniom.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = '(\\d{1,4}\\.\\d{1,4}\\.\\d{1,4})';
const APPS = {
  tv: { re: new RegExp(`^WatchMeVod-TV-${VERSION}\\.apk$`), type: 'application/vnd.android.package-archive' },
  phone: { re: new RegExp(`^WatchMeVod-Telefon-${VERSION}\\.apk$`), type: 'application/vnd.android.package-archive' },
  pc: { re: new RegExp(`^WatchMeVod-${VERSION}-x86_64\\.AppImage$`), type: 'application/octet-stream' },
};

// Porównanie wersji RR.G.P liczbowo: < 0, gdy a starsza od b.
function compareVersions(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d;
  }
  return 0;
}

class Updates {
  constructor(dir) {
    this.dir = dir;
    this.sums = new Map(); // nazwa -> { key: rozmiar+czas, sha256 }
  }

  // Pliki danej aplikacji w katalogu, od najnowszej wersji.
  list(app) {
    const spec = APPS[app];
    if (!spec) return [];
    let names = [];
    try {
      names = fs.readdirSync(this.dir);
    } catch {
      return [];
    }
    return names
      .map((name) => ({ name, m: spec.re.exec(name) }))
      .filter((x) => x.m)
      .map((x) => ({ name: x.name, version: x.m[1] }))
      .sort((a, b) => compareVersions(b.version, a.version));
  }

  sha256(name, st) {
    const key = `${st.size}:${st.mtimeMs}`;
    const hit = this.sums.get(name);
    if (hit && hit.key === key) return Promise.resolve(hit.sha256);
    return new Promise((resolve, reject) => {
      const h = crypto.createHash('sha256');
      const s = fs.createReadStream(path.join(this.dir, name));
      s.on('data', (chunk) => h.update(chunk));
      s.on('error', reject);
      s.on('end', () => {
        const digest = h.digest('hex');
        this.sums.set(name, { key, sha256: digest });
        resolve(digest);
      });
    });
  }

  // Najnowsza wersja aplikacji: { app, version, name, size, sha256 } albo null, gdy nic nie wgrano.
  // Starsze pliki tej aplikacji serwer usuwa (urządzenia i tak dostają tylko najnowszy), jeśli może pisać w katalogu.
  async latest(app) {
    const files = this.list(app);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const st = fs.statSync(path.join(this.dir, f.name));
        if (!st.isFile() || !st.size) continue;
        const sha256 = await this.sha256(f.name, st);
        const out = { app, version: f.version, name: f.name, size: st.size, sha256 };
        this.prune(files.slice(i + 1).filter((x) => compareVersions(x.version, f.version) < 0));
        return out;
      } catch {
        // plik zniknął w międzyczasie – następny
      }
    }
    return null;
  }

  prune(old) {
    for (const f of old) {
      try {
        fs.rmSync(path.join(this.dir, f.name));
        this.sums.delete(f.name);
      } catch {
        // brak prawa zapisu (pliki wgrane przez innego użytkownika) – zostają
      }
    }
  }

  // Plik konkretnej wersji do pobrania (tylko taki, który pasuje do wzorca nazw – bez ścieżek z zewnątrz).
  file(app, version) {
    const f = this.list(app).find((x) => x.version === version);
    if (!f) return null;
    const file = path.join(this.dir, f.name);
    try {
      const st = fs.statSync(file);
      return st.isFile() ? { file, name: f.name, size: st.size, type: APPS[app].type } : null;
    } catch {
      return null;
    }
  }
}

module.exports = { Updates, compareVersions, APPS };
