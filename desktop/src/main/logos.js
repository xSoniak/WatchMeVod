// SPDX-License-Identifier: GPL-3.0-or-later
// Logotypy serwisów. Repozytorium NIE zawiera logotypów (to znaki towarowe ich właścicieli,
// nie można ich objąć licencją GPL). Program pobiera je na komputer użytkownika:
//  - „justwatch”: ikony z katalogu JustWatch (te same, które widać na justwatch.com),
//  - „custom”: własny folder (<id>.svg/.png/.webp/.jpg) albo adres z {id}, np. https://example.org/logos/{id}.png,
//  - „off”: bez logotypów, same nazwy.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { imageUrl } = require('./justwatch');

const MAX_AGE = 30 * 24 * 3600e3;
const MAX_BYTES = 512 * 1024;
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

function toDataUrl(buf, mime) {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function sniffMime(buf, fallback = 'image/png') {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (/^\s*(<\?xml|<svg)/i.test(buf.subarray(0, 200).toString())) return 'image/svg+xml';
  return fallback;
}

class Logos {
  constructor({ dir, getSettings, justwatch, services, fetchImpl = globalThis.fetch }) {
    this.dir = dir; // pamięć podręczna pobranych logotypów
    this.getSettings = getSettings;
    this.justwatch = justwatch;
    this.services = services;
    this.fetch = fetchImpl;
  }

  async download(url) {
    const res = await this.fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('za duży plik');
    return buf;
  }

  fromFolder(folder, id) {
    for (const ext of Object.keys(MIME)) {
      const f = path.join(folder, id + ext);
      if (fs.existsSync(f)) return toDataUrl(fs.readFileSync(f), MIME[ext]);
    }
    return null;
  }

  async fromJustWatch(service, icons) {
    const cacheFile = path.join(this.dir, `${service.id}.png`);
    try {
      if (Date.now() - fs.statSync(cacheFile).mtimeMs < MAX_AGE) return toDataUrl(fs.readFileSync(cacheFile), 'image/png');
    } catch { /* brak w pamięci podręcznej */ }
    const iconPath = service.justwatch.map((t) => icons[t]).find(Boolean);
    if (!iconPath) return null;
    const buf = await this.download(imageUrl(iconPath, 's166', 'png'));
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(cacheFile, buf);
    return toDataUrl(buf, 'image/png');
  }

  // Zwraca { [serviceId]: dataUrl }. Brak logo = brak klucza (interfejs pokaże samą nazwę).
  async all() {
    const { logoSource, logoCustom } = this.getSettings();
    const out = {};
    if (logoSource === 'off') return out;
    const custom = String(logoCustom || '').trim();
    let icons = null;
    for (const s of this.services) {
      let logo = null;
      try {
        if (logoSource === 'custom') {
          if (/^https:\/\//i.test(custom)) {
            const buf = await this.download(custom.replace('{id}', encodeURIComponent(s.id)));
            logo = toDataUrl(buf, sniffMime(buf));
          } else if (custom) {
            logo = this.fromFolder(custom.replace(/^~(?=\/)/, process.env.HOME || '~'), s.id);
          }
        } else {
          if (!icons) icons = await this.justwatch.packageIcons();
          logo = await this.fromJustWatch(s, icons);
        }
      } catch {
        /* jedno brakujące logo nie blokuje reszty */
      }
      if (logo) out[s.id] = logo;
    }
    return out;
  }

  clearCache() {
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

module.exports = { Logos, sniffMime };
