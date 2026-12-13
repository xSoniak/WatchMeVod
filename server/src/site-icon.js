// SPDX-License-Identifier: GPL-3.0-or-later
// Ikona własnej strony („+ Dodaj stronę”): favicon / apple-touch-icon, ale tylko w dobrej jakości.
// Ten sam plik jest w desktop/src/main i server/src (test pilnuje, by były identyczne).
// Bez zależności: Node 18+ (fetch, URL, AbortSignal.timeout).
'use strict';

const MIN_SIZE = 96; // px – mniejsza ikona rozciągnięta na kafelku robi się „pikselozą”, wtedy zostaje litera
const MAX_HTML = 1e6;
const MAX_IMAGE = 1024 * 1024;
const MAX_TRIES = 6;

// Rozmiar obrazka rastrowego z nagłówka: { w, h, type } albo null (SVG i nieznane formaty – null).
function imageSize(buf) {
  if (!buf || buf.length < 12) return null;
  const u32be = (o) => buf.readUInt32BE(o);
  // PNG: IHDR
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.length >= 24) return { w: u32be(16), h: u32be(20), type: 'png' };
  // GIF
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8), type: 'gif' };
  // WebP
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP' && buf.length >= 30) {
    const kind = buf.subarray(12, 16).toString('latin1');
    if (kind === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff, type: 'webp' };
    if (kind === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1, type: 'webp' };
    }
    if (kind === 'VP8X') return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1, type: 'webp' };
    return null;
  }
  // JPEG: znacznik SOF
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let o = 2;
    while (o + 9 < buf.length) {
      if (buf[o] !== 0xff) return null;
      const m = buf[o + 1];
      const len = buf.readUInt16BE(o + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(o + 7), h: buf.readUInt16BE(o + 5), type: 'jpeg' };
      o += 2 + len;
    }
    return null;
  }
  // ICO: katalog obrazków, bierzemy największy (0 = 256 px)
  if (buf.readUInt16LE(0) === 0 && buf.readUInt16LE(2) === 1) {
    const n = buf.readUInt16LE(4);
    if (!n || buf.length < 6 + n * 16) return null;
    let best = null;
    for (let i = 0; i < n; i++) {
      const e = 6 + i * 16;
      const w = buf[e] || 256;
      const h = buf[e + 1] || 256;
      if (!best || w * h > best.w * best.h) best = { w, h, type: 'ico' };
    }
    return best;
  }
  return null;
}

// Kandydaci z <link rel="...icon..."> (największe najpierw), potem standardowe adresy.
function candidates(html, base) {
  const links = [...String(html).slice(0, MAX_HTML).matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1] || '';
  const out = [];
  for (const t of links) {
    const rel = attr(t, 'rel').toLowerCase();
    const href = attr(t, 'href');
    if (!href || !/\bicon\b|apple-touch-icon/.test(rel) || /mask-icon/.test(rel)) continue;
    if (/svg/i.test(attr(t, 'type')) || /\.svg(\?|#|$)/i.test(href)) continue; // tylko obrazki rastrowe (Android ich nie rysuje bez dodatków)
    const sizes = attr(t, 'sizes').toLowerCase().split(/\s+/).map((s) => parseInt(s, 10) || 0);
    const declared = Math.max(0, ...sizes) || (/apple-touch-icon/.test(rel) ? 180 : 0);
    try {
      out.push({ url: new URL(href, base).href, declared });
    } catch { /* zły adres */ }
  }
  out.sort((a, b) => b.declared - a.declared);
  for (const p of ['/apple-touch-icon.png', '/apple-touch-icon-precomposed.png', '/favicon.ico']) out.push({ url: new URL(p, base).href, declared: 0 });
  const seen = new Set();
  return out.filter((c) => /^https?:/.test(c.url) && !seen.has(c.url) && seen.add(c.url));
}

// Adres manifestu aplikacji webowej (<link rel="manifest">) – często ma ikony 192/512 px.
function manifestUrl(html, base) {
  const tag = [...String(html).slice(0, MAX_HTML).matchAll(/<link\b[^>]*>/gi)].map((m) => m[0])
    .find((t) => /\brel\s*=\s*["']?manifest\b/i.test(t));
  const href = tag && (tag.match(/\bhref\s*=\s*["']([^"']*)["']/i) || [])[1];
  try {
    return href ? new URL(href, base).href : null;
  } catch {
    return null;
  }
}

// Ikony z manifestu (największe najpierw), bez SVG.
function manifestIcons(text, base) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return [];
  }
  const out = [];
  for (const i of Array.isArray(m?.icons) ? m.icons : []) {
    if (typeof i?.src !== 'string' || /svg/i.test(String(i.type || '')) || /\.svg(\?|#|$)/i.test(i.src)) continue;
    if (/monochrome/i.test(String(i.purpose || ''))) continue;
    const declared = Math.max(0, ...String(i.sizes || '').toLowerCase().split(/\s+/).map((x) => parseInt(x, 10) || 0));
    try {
      // „maskable” ma szeroki margines bezpieczeństwa – zwykłe ikony najpierw
      out.push({ url: new URL(i.src, base).href, declared, mask: /maskable/i.test(String(i.purpose || '')) && !/\bany\b/i.test(String(i.purpose || '')) ? 1 : 0 });
    } catch { /* zły adres */ }
  }
  return out.filter((c) => /^https?:/.test(c.url)).sort((a, b) => a.mask - b.mask || b.declared - a.declared).map(({ url, declared }) => ({ url, declared }));
}

async function read(res, max) {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > max) throw new Error('too_large');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > max) throw new Error('too_large');
  return buf;
}

/**
 * Najlepsza ikona strony: { url, w, h, buf } albo null, gdy nie ma żadnej w rozmiarze ≥ MIN_SIZE.
 * opts.fetch – funkcja fetch; opts.guard(url) – (serwer) rzuca wyjątek dla adresów w sieci prywatnej;
 * opts.timeout – ms na jedno zapytanie.
 */
async function findSiteIcon(pageUrl, { fetch = globalThis.fetch, guard = async () => {}, timeout = 5000, minSize = MIN_SIZE } = {}) {
  // Przekierowania ręcznie, żeby każdy adres przeszedł przez guard.
  async function get(url, max) {
    let u = url;
    for (let hop = 0; hop < 4; hop++) {
      await guard(u);
      const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'Mozilla/5.0 WatchMeVod' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        u = new URL(res.headers.get('location'), u).href;
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { url: u, buf: await read(res, max) };
    }
    throw new Error('too_many_redirects');
  }

  let page;
  try {
    page = await get(pageUrl, MAX_HTML);
  } catch {
    page = { url: pageUrl, buf: Buffer.alloc(0) }; // strona nie odpowiada – zostają standardowe adresy
  }
  const html = page.buf.toString('utf8');
  let list = candidates(html, page.url);
  const mf = manifestUrl(html, page.url);
  if (mf) {
    try {
      const m = await get(mf, 256 * 1024);
      const fromManifest = manifestIcons(m.buf.toString('utf8'), m.url);
      // Ikony z manifestu z deklarowanym rozmiarem ≥ MIN_SIZE idą przed resztę.
      const big = fromManifest.filter((c) => c.declared >= minSize);
      list = [...big, ...list.filter((c) => !big.some((b) => b.url === c.url))];
    } catch { /* bez manifestu */ }
  }
  list = list.slice(0, MAX_TRIES);
  let best = null;
  for (const c of list) {
    try {
      const img = await get(c.url, MAX_IMAGE);
      const size = imageSize(img.buf);
      if (!size || Math.min(size.w, size.h) < minSize) continue;
      if (!best || size.w * size.h > best.w * best.h) best = { url: img.url, w: size.w, h: size.h, buf: img.buf };
      if (Math.min(size.w, size.h) >= 180) break; // wystarczająco dobra
    } catch { /* następny kandydat */ }
  }
  return best;
}

module.exports = { findSiteIcon, imageSize, candidates, manifestIcons, MIN_SIZE };
