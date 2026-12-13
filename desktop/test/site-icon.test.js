// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { findSiteIcon, imageSize, candidates } = require('../src/main/site-icon');
const { validSite } = require('../src/main/sites');
const R = require('../src/main/cloud-records');

// Minimalne nagłówki obrazków (do odczytu rozmiaru wystarczą).
function png(w, h) {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
function ico(...sizes) {
  const b = Buffer.alloc(6 + sizes.length * 16);
  b.writeUInt16LE(1, 2);
  b.writeUInt16LE(sizes.length, 4);
  sizes.forEach((s, i) => {
    b[6 + i * 16] = s % 256;
    b[7 + i * 16] = s % 256;
  });
  return b;
}
function jpeg(w, h) {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);
}

test('rozmiar obrazka: PNG, ICO (największy), JPEG, GIF, WebP; SVG i HTML = null', () => {
  assert.deepEqual(imageSize(png(192, 180)), { w: 192, h: 180, type: 'png' });
  assert.deepEqual(imageSize(ico(16, 32, 0)), { w: 256, h: 256, type: 'ico' });
  assert.deepEqual(imageSize(jpeg(300, 200)), { w: 300, h: 200, type: 'jpeg' });
  const gif = Buffer.from('GIF89a\x40\x00\x20\x00\x00\x00\x00\x00', 'latin1');
  assert.deepEqual(imageSize(gif), { w: 64, h: 32, type: 'gif' });
  const webp = Buffer.alloc(30);
  webp.write('RIFF', 0, 'latin1');
  webp.write('WEBPVP8X', 8, 'latin1');
  webp.writeUIntLE(127, 24, 3);
  webp.writeUIntLE(99, 27, 3);
  assert.deepEqual(imageSize(webp), { w: 128, h: 100, type: 'webp' });
  assert.equal(imageSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(imageSize(Buffer.from('<!doctype html><html></html>')), null);
});

test('kandydaci: największe z <link> najpierw, bez SVG i mask-icon, potem adresy standardowe', () => {
  const html = `<link rel="icon" href="/f16.png" sizes="16x16">
    <link rel="mask-icon" href="/m.svg"><link rel="icon" type="image/svg+xml" href="/i.svg">
    <link rel="apple-touch-icon" href="https://cdn.example.com/t.png">
    <link rel="icon" sizes="192x192" href="f192.png">`;
  assert.deepEqual(candidates(html, 'https://example.com/a/b').map((c) => c.url), [
    'https://example.com/a/f192.png',
    'https://cdn.example.com/t.png',
    'https://example.com/f16.png',
    'https://example.com/apple-touch-icon.png',
    'https://example.com/apple-touch-icon-precomposed.png',
    'https://example.com/favicon.ico',
  ]);
});

function fakeFetch(files) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    const f = files[url];
    if (f === undefined) return new Response('nope', { status: 404 });
    if (f.redirect) return new Response(null, { status: 302, headers: { location: f.redirect } });
    return new Response(f, { status: 200 });
  };
  return { fetch, asked };
}

test('ikona strony: ostra wygrywa, mała (pikseloza) odrzucona', async () => {
  const site = 'https://kino.example.org/';
  const { fetch } = fakeFetch({
    [site]: '<link rel="icon" href="/small.png" sizes="32x32"><link rel="icon" href="/big.png" sizes="any">',
    'https://kino.example.org/small.png': png(32, 32),
    'https://kino.example.org/big.png': png(64, 64), // deklaruje „any”, a jest mała
    'https://kino.example.org/apple-touch-icon.png': png(180, 180),
  });
  const best = await findSiteIcon(site, { fetch });
  assert.equal(best.url, 'https://kino.example.org/apple-touch-icon.png');
  assert.equal(best.w, 180);

  const only = fakeFetch({ [site]: '<link rel="icon" href="/f.ico">', 'https://kino.example.org/f.ico': ico(16, 32), 'https://kino.example.org/favicon.ico': ico(48) });
  assert.equal(await findSiteIcon(site, { fetch: only.fetch }), null, 'tylko małe ikony = litera na kafelku');
});

test('ikona strony: ikony z manifestu aplikacji webowej (192/512 px)', async () => {
  const site = 'https://pwa.example.org/';
  const { fetch } = fakeFetch({
    [site]: '<link rel="icon" href="/f.ico"><link rel="manifest" href="/app.webmanifest">',
    'https://pwa.example.org/app.webmanifest': JSON.stringify({ icons: [
      { src: '/i.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: 'icons/192.png', sizes: '192x192' },
      { src: 'icons/mono.png', sizes: '512x512', purpose: 'monochrome' },
    ] }),
    'https://pwa.example.org/icons/192.png': png(192, 192),
    'https://pwa.example.org/f.ico': ico(16),
  });
  const best = await findSiteIcon(site, { fetch });
  assert.equal(best.url, 'https://pwa.example.org/icons/192.png');
});

test('ikona strony: przekierowania przechodzą przez guard', async () => {
  const site = 'https://a.example.org/';
  const { fetch } = fakeFetch({
    [site]: { redirect: 'https://b.example.org/start' },
    'https://b.example.org/start': '<link rel="icon" sizes="512x512" href="/i.png">',
    'https://b.example.org/i.png': { redirect: 'http://10.0.0.1/i.png' },
    'http://10.0.0.1/i.png': png(512, 512),
    'https://b.example.org/apple-touch-icon.png': png(152, 152),
  });
  const guard = async (u) => {
    if (new URL(u).hostname.startsWith('10.')) throw new Error('private');
  };
  const best = await findSiteIcon(site, { fetch, guard });
  assert.equal(best.url, 'https://b.example.org/apple-touch-icon.png');
});

test('adres ikony idzie w rekordzie s:site i wraca; złe adresy odrzucone', () => {
  const site = validSite('site-abc123', { name: 'Kino', url: 'https://kino.example.org/', color: '#00A8E1', icon: 'https://kino.example.org/i.png', at: 7 });
  assert.equal(site.icon, 'https://kino.example.org/i.png');
  assert.equal(validSite('site-abc123', { name: 'K', url: 'https://kino.example.org/', icon: 'javascript:alert(1)' }).icon, undefined);
  const recs = R.localRecords({ customSites: [site], myPlatforms: [], adblock: {} }, { list: () => [] }, []);
  assert.equal(recs['s:site:site-abc123'].v.icon, 'https://kino.example.org/i.png');
});

test('site-icon.js: kopia w server/src jest identyczna', () => {
  const a = fs.readFileSync(path.join(__dirname, '../src/main/site-icon.js'), 'utf8');
  const b = fs.readFileSync(path.join(__dirname, '../../server/src/site-icon.js'), 'utf8');
  assert.equal(a, b);
});
