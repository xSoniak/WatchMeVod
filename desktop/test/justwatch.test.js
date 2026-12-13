// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadServices } = require('../src/main/services');
const { JustWatch, imageUrl } = require('../src/main/justwatch');
const { Logos, sniffMime } = require('../src/main/logos');

const services = loadServices(path.join(__dirname, '..', '..', 'shared', 'services.json'));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function fakeFetch(handler, log) {
  return async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    log.push({ url: String(url), body });
    const out = handler(String(url), body);
    if (out === undefined) return { ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
    return { ok: true, status: 200, json: async () => out, arrayBuffer: async () => out.buffer.slice(out.byteOffset, out.byteOffset + out.length) };
  };
}

const settings = () => ({ region: 'PL', language: 'pl-PL', logoSource: 'justwatch', logoCustom: '' });

test('adresy obrazów JustWatch', () => {
  assert.equal(imageUrl('/poster/1/{profile}/diuna.{format}', 's332'), 'https://images.justwatch.com/poster/1/s332/diuna.webp');
  assert.equal(imageUrl(null, 's332'), null);
});

test('wyszukiwanie: filmy i seriale, oferty, bezpośrednie linki, pamięć podręczna', async () => {
  const log = [];
  const jw = new JustWatch({
    services,
    getSettings: settings,
    fetchImpl: fakeFetch((_u, body) => ({
      data: { popularTitles: { edges: [
        { node: { id: 'tm1', objectType: 'MOVIE', content: { title: 'Diuna', originalTitle: 'Dune', originalReleaseYear: 2021, fullPath: '/pl/film/diuna-2021', posterUrl: '/poster/9/{profile}/diuna-2021.{format}', shortDescription: 'Opis' },
          offers: [{ monetizationType: 'FLATRATE', presentationType: '_4K', standardWebURL: 'https://play.hbomax.com/show/abc', package: { technicalName: 'max', clearName: 'HBO Max', icon: '/icon/5/{profile}/max.{format}' } }] } },
        { node: { id: 'ts2', objectType: 'SHOW', content: { title: 'Diuna: Proroctwo', originalReleaseYear: 2024 }, offers: [] } },
        { node: { id: 'x', objectType: 'PERSON', content: { title: 'Ktoś' }, offers: [] } },
      ] } },
    }), log),
  });
  const items = await jw.search('Diuna');
  assert.equal(items.length, 2);
  assert.equal(items[0].type, 'movie');
  assert.equal(items[1].type, 'tv');
  assert.equal(items[0].year, '2021');
  assert.equal(items[0].link, 'https://www.justwatch.com/pl/film/diuna-2021');
  const hbo = items[0].providers.flatrate[0];
  assert.equal(hbo.serviceId, 'max');
  assert.equal(hbo.url, 'https://play.hbomax.com/show/abc');
  assert.equal(hbo.icon, 'https://images.justwatch.com/icon/5/s100/max.png');
  assert.equal(log[0].body.variables.country, 'PL');
  assert.equal(log[0].body.variables.language, 'pl');
  await jw.search('diuna ');
  assert.equal(log.length, 1, 'drugie zapytanie z pamięci podręcznej');
});

test('błąd schematu i limit zapytań dają czytelny komunikat', async () => {
  const jw = new JustWatch({ services, getSettings: settings, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ errors: [{ message: 'Cannot query field' }] }) }) });
  await assert.rejects(jw.search('a'), (e) => e.code === 'SCHEMA');
  const jw2 = new JustWatch({ services, getSettings: settings, fetchImpl: async () => ({ ok: false, status: 429 }) });
  await assert.rejects(jw2.search('a'), (e) => e.code === 'RATE');
});

test('logotypy: JustWatch z pamięcią podręczną, własny folder, wyłączone', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-logo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = [];
  let cfg = settings();
  const fetchImpl = fakeFetch((url, body) => {
    if (body) return { data: { packages: body.variables.country === 'PL'
      ? [{ technicalName: 'netflix', icon: '/icon/1/{profile}/netflix.{format}' }]
      : [{ technicalName: 'twitch', icon: '/icon/2/{profile}/twitch.{format}' }] } };
    if (url.endsWith('.png')) return PNG;
    return undefined;
  }, log);
  const jw = new JustWatch({ services, getSettings: () => cfg, fetchImpl });
  const logos = new Logos({ dir: path.join(dir, 'cache'), getSettings: () => cfg, justwatch: jw, services, fetchImpl });

  const a = await logos.all();
  assert.deepEqual(Object.keys(a).sort(), ['netflix', 'netiago', 'twitch'], 'Twitch z katalogu US, Netia Go z logoUrl');
  assert.match(a.netflix, /^data:image\/png;base64,/);
  assert.ok(log.some((l) => l.url === 'https://images.justwatch.com/icon/1/s166/netflix.png'));
  const n = log.length;
  await logos.all();
  assert.equal(log.length, n, 'drugi raz z dysku i pamięci');

  const own = path.join(dir, 'own');
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(own, 'cda.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  cfg = { ...cfg, logoSource: 'custom', logoCustom: own };
  assert.deepEqual(Object.keys(await logos.all()), ['cda']);
  assert.match((await logos.all()).cda, /^data:image\/svg\+xml/);

  cfg = { ...cfg, logoSource: 'off' };
  assert.deepEqual(await logos.all(), {});
  assert.equal(sniffMime(PNG), 'image/png');
});

test('logo spoza JustWatch: ikona z serwera użytkownika, potem logoUrl', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-logo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = [];
  const html = '<html><head><link rel="shortcut icon" href="favicon.ico">' +
    '<link rel="apple-touch-icon" sizes="180x180" href="touchicon.abc.png"></head></html>';
  const fetchImpl = async (url, opts = {}) => {
    url = String(url);
    log.push(url);
    const bin = (b) => ({ ok: true, status: 200, url, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) });
    if (opts.body) return { ok: true, status: 200, json: async () => ({ data: { packages: [] } }) };
    if (url === 'http://192.168.1.10:8096/web/') return { ok: true, status: 200, url, text: async () => html };
    if (url === 'http://192.168.1.10:8096/web/touchicon.abc.png') return bin(PNG);
    if (url.startsWith('https://github.com/jellyfin.png')) return bin(PNG);
    return { ok: false, status: 404 };
  };
  const cfg = settings();
  const jw = new JustWatch({ services, getSettings: () => cfg, fetchImpl });
  let server = 'http://192.168.1.10:8096';
  const logos = new Logos({ dir: path.join(dir, 'cache'), getSettings: () => cfg, justwatch: jw, services, fetchImpl, serverOf: async () => server });
  const a = await logos.all();
  assert.match(a.jellyfin, /^data:image\/png;base64,/);
  assert.ok(log.includes('http://192.168.1.10:8096/web/touchicon.abc.png'), 'największa ikona PNG, bez .ico');
  assert.ok(!log.some((u) => u.includes('github.com')));

  logos.clearCache();
  server = null; // brak adresu serwera
  const b = await logos.all();
  assert.match(b.jellyfin, /^data:image\/png;base64,/);
  assert.ok(log.some((u) => u.startsWith('https://github.com/jellyfin.png')));
});

test('logo własnej strony: favicon tylko ostry (≥ 96 px), adres trafia do rekordu strony', async (t) => {
  const { siteService } = require('../src/main/sites');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-logo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ico = (size) => Buffer.from([0, 0, 1, 0, 1, 0, size % 256, size % 256, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
  let favicon = ico(16);
  const log = [];
  const fetchImpl = async (url, opts = {}) => {
    url = String(url);
    log.push(url);
    if (opts.body) return { ok: true, status: 200, json: async () => ({ data: { packages: [] } }) };
    if (url === 'https://kino.example.org/') return new Response('<html><head><title>Kino</title></head></html>');
    if (url === 'https://kino.example.org/favicon.ico') return new Response(favicon);
    return new Response('', { status: 404 });
  };
  const cfg = settings();
  const site = siteService({ id: 'site-abcdef', name: 'Kino', url: 'https://kino.example.org/', color: '#123456' });
  const jw = new JustWatch({ services, getSettings: () => cfg, fetchImpl });
  const found = [];
  const logos = new Logos({ dir: path.join(dir, 'cache'), getSettings: () => cfg, justwatch: jw, services: () => [site], fetchImpl, onSiteIcon: (id, url) => found.push([id, url]) });
  assert.equal((await logos.all())['site-abcdef'], undefined, '16 px = litera zamiast pikselozy');
  assert.ok(log.includes('https://kino.example.org/apple-touch-icon.png'), 'najpierw apple-touch-icon');
  assert.ok(!log.some((u) => u.includes('justwatch')), 'własna strona nie pyta JustWatch o ikony');
  favicon = ico(0); // 256 px
  logos.forget('site-abcdef');
  assert.match((await logos.all())['site-abcdef'], /^data:image\/x-icon;base64,/);
  assert.deepEqual(found, [['site-abcdef', 'https://kino.example.org/favicon.ico']]);
});
