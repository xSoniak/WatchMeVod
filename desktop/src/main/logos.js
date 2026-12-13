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
const { findSiteIcon, imageSize, MIN_SIZE } = require('./site-icon');

const MAX_AGE = 30 * 24 * 3600e3;
const MAX_BYTES = 512 * 1024;
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

function toDataUrl(buf, mime) {
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function sniffMime(buf, fallback = 'image/png') { // fallback null = „to nie obraz, który obsługujemy”
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (/^\s*(<\?xml|<svg)/i.test(buf.subarray(0, 200).toString())) return 'image/svg+xml';
  if (buf.length > 6 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon'; // favicon.ico
  return fallback;
}

class Logos {
  // serverOf(service) -> adres serwera użytkownika (Plex/Jellyfin) albo null
  constructor({ dir, getSettings, justwatch, services, serverOf = async () => null, onSiteIcon = () => {}, fetchImpl = globalThis.fetch }) {
    this.serverOf = serverOf;
    this.onSiteIcon = onSiteIcon;
    this.failed = new Map(); // id -> kiedy nie udało się znaleźć logo (nie pytamy od nowa co chwilę)
    this.dir = dir; // pamięć podręczna pobranych logotypów
    this.getSettings = getSettings;
    this.justwatch = justwatch;
    this._services = services; // tablica albo funkcja (z własnymi stronami)
    this.fetch = fetchImpl;
  }

  get services() {
    return typeof this._services === 'function' ? this._services() : this._services;
  }

  async download(url) {
    const res = await this.fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('file too large');
    return buf;
  }

  fromFolder(folder, id) {
    for (const ext of Object.keys(MIME)) {
      const f = path.join(folder, id + ext);
      if (fs.existsSync(f)) return toDataUrl(fs.readFileSync(f), MIME[ext]);
    }
    return null;
  }

  // Ikona strony (apple-touch-icon / icon) – z własnego serwera Jellyfin albo z własnej strony użytkownika.
  // Najpierw ikony z <link> (największa), potem standardowe /apple-touch-icon.png i /favicon.ico.
  async siteIcon(pageUrl) {
    const res = await this.fetch(pageUrl, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 1e6);
    const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
    const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1] || '';
    const icons = links
      .filter((t) => /\bicon\b/i.test(attr(t, 'rel')) && attr(t, 'href'))
      .map((t) => ({ href: attr(t, 'href'), size: (parseInt(attr(t, 'sizes'), 10) || (/apple-touch/i.test(attr(t, 'rel')) ? 180 : 32)) - (/\.ico(\?|$)/i.test(attr(t, 'href')) ? 16 : 0) }))
      .sort((a, b) => b.size - a.size);
    icons.push({ href: '/apple-touch-icon.png' }, { href: '/favicon.ico' });
    for (const icon of icons) {
      try {
        const buf = await this.download(new URL(icon.href, res.url || pageUrl).href);
        const mime = sniffMime(buf, null);
        if (mime) return buf;
      } catch { /* następna */ }
    }
    return null;
  }

  // Własna strona: ikona zapisana w rekordzie (z dowolnego urządzenia), a bez niej – szukanie na stronie.
  // Za mała ikona (< MIN_SIZE px) = null, kafelek pokaże wtedy literę zamiast rozmytego obrazka.
  async customIcon(service) {
    if (service.icon) {
      const buf = await this.download(service.icon).catch(() => null);
      const size = buf && imageSize(buf);
      if (size && Math.min(size.w, size.h) >= MIN_SIZE) return buf;
    }
    const found = await findSiteIcon(service.home, { fetch: this.fetch });
    if (!found) return null;
    if (found.url !== service.icon) this.onSiteIcon(service.id, found.url);
    return found.buf;
  }

  // JustWatch, a gdy serwisu tam nie ma: ikona z serwera użytkownika albo logoUrl z services.json.
  async fromJustWatch(service, icons) {
    // Własne strony mają osobną nazwę pliku: stare (wcześniej przyjmowane także małe) ikony nie wracają z pamięci podręcznej.
    const cacheFile = path.join(this.dir, service.custom ? `${service.id}.hq` : `${service.id}.png`);
    try {
      if (Date.now() - fs.statSync(cacheFile).mtimeMs < MAX_AGE) {
        const buf = fs.readFileSync(cacheFile);
        return toDataUrl(buf, sniffMime(buf));
      }
    } catch { /* brak w pamięci podręcznej */ }
    if (Date.now() - (this.failed.get(service.id) || 0) < 10 * 60e3) return null;
    let buf = null;
    const iconPath = service.justwatch.map((t) => icons[t]).find(Boolean);
    if (iconPath) buf = await this.download(imageUrl(iconPath, 's166', 'png'));
    if (!buf && service.server) {
      const base = await this.serverOf(service).catch(() => null);
      if (base) buf = await this.siteIcon(base + service.server.webPath).catch(() => null);
    }
    if (!buf && service.custom && /^https?:\/\//i.test(service.home || '')) {
      buf = await this.customIcon(service).catch(() => null); // własna strona: jej favicon, o ile ostry
    }
    if (!buf && /^https:\/\//i.test(service.logoUrl || '')) {
      buf = await this.download(service.logoUrl).catch(() => null);
      if (buf && !sniffMime(buf, null)) buf = null;
    }
    if (!buf) {
      this.failed.set(service.id, Date.now());
      return null;
    }
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(cacheFile, buf);
    return toDataUrl(buf, sniffMime(buf));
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
          if (!icons && !s.custom) icons = await this.justwatch.packageIcons();
          logo = await this.fromJustWatch(s, s.custom ? {} : icons);
        }
      } catch {
        /* jedno brakujące logo nie blokuje reszty */
      }
      if (logo) out[s.id] = logo;
    }
    return out;
  }

  // Jedno logo do pobrania od nowa (np. własna strona zmieniła adres).
  forget(id) {
    this.failed.delete(id);
    for (const ext of ['.png', '.hq']) fs.rmSync(path.join(this.dir, id + ext), { force: true });
  }

  clearCache() {
    this.failed.clear();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

module.exports = { Logos, sniffMime };
