// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadServices, buildSearchUrl, matchProvider, groupOffers, availableOnMine, normalizeServerUrl, resolveService, pickServer, serverUrls } = require('../src/main/services');

const services = loadServices(path.join(__dirname, '..', '..', 'shared', 'services.json'));
const offer = (type, tech, name, url, q = 'HD') => ({
  monetizationType: type, presentationType: q, standardWebURL: url, package: { technicalName: tech, clearName: name, icon: `/icon/1/{profile}/${tech}.{format}` },
});

test('services.json ma unikalne id, poprawne pola i nie dubluje pakietów JustWatch', () => {
  const ids = services.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  const pk = services.flatMap((s) => s.justwatch);
  assert.equal(new Set(pk).size, pk.length);
  for (const s of services) {
    assert.match(s.color, /^#[0-9a-f]{6}$/i);
    if (s.searchUrl) assert.ok(s.searchUrl.includes('{q}'), s.id);
    if (s.server) {
      assert.match(s.server.webPath, /^\//);
      assert.ok(s.server.searchPath.includes('{q}'), s.id);
      assert.match(s.server.probePath, /^\//);
    }
    if (s.needsUrl) {
      assert.equal(s.home, null, `${s.id}: adres serwera podaje użytkownik, nie repozytorium`);
      assert.ok(s.server, `${s.id}: needsUrl wymaga opisu serwera`);
      continue;
    }
    assert.match(s.home, /^https:\/\//);
    // Serwis spoza katalogu JustWatch (np. Netia Go) musi mieć własne logo.
    assert.ok(s.justwatch.length || s.logoUrl, `${s.id} bez pakietu JustWatch i bez logoUrl`);
  }
});

test('dopasowanie pakietów JustWatch (PL)', () => {
  const cases = {
    netflix: 'netflix', max: 'max', disneyplus: 'disney', amazonprimevideo: 'prime', amazon: 'prime',
    appletvplus: 'appletv', itunes: 'appletv', skyshowtime: 'skyshowtime', playerpl: 'player',
    polsatboxgo: 'polsatboxgo', tvp: 'tvpvod', canalpluspremiumpl: 'canalplus', premierycanalplus: 'canalplus',
    cdapremium: 'cda', rakuten: null, cinemacity: null,
  };
  for (const [tech, id] of Object.entries(cases)) assert.equal(matchProvider(services, tech, ''), id, tech);
  assert.equal(matchProvider(services, 'nieznany', 'Canal+ Sport'), 'canalplus', 'zapasowo po nazwie');
});

test('adres wyszukiwania koduje tytuł', () => {
  const nf = services.find((s) => s.id === 'netflix');
  assert.equal(buildSearchUrl(nf, ' Gra o tron & co '), 'https://www.netflix.com/search?q=Gra%20o%20tron%20%26%20co');
  assert.equal(buildSearchUrl(services.find((s) => s.id === 'player'), 'x'), null);
});

test('grupowanie ofert: jedna pozycja na pakiet, najlepsza jakość, tylko https', () => {
  const g = groupOffers(services, [
    offer('FLATRATE', 'max', 'HBO Max', 'https://play.hbomax.com/movie/1', 'HD'),
    offer('FLATRATE', 'max', 'HBO Max', 'https://play.hbomax.com/movie/1?4k', '_4K'),
    offer('RENT', 'amazon', 'Amazon Video', 'https://www.amazon.com/x'),
    offer('RENT', 'rakuten', 'Rakuten TV', 'javascript:alert(1)'),
    offer('CINEMA', 'multikino', 'MultiKino', 'https://www.multikino.pl/filmy/x', 'CANVAS'),
    offer('UNKNOWN', 'x', 'X', 'https://x'),
  ]);
  assert.equal(g.flatrate.length, 1);
  assert.equal(g.flatrate[0].quality, '4K');
  assert.equal(g.flatrate[0].url, 'https://play.hbomax.com/movie/1?4k');
  assert.equal(g.rent[0].serviceId, 'prime');
  assert.equal(g.rent[1].url, null, 'link spoza https odrzucony');
  assert.equal(g.cinema[0].name, 'MultiKino');
  assert.equal(availableOnMine(g, ['max']), true);
  assert.equal(availableOnMine(g, ['prime']), false, 'wypożyczenie nie liczy się jako abonament');
});

test('rozpoznawanie ID dodatku ze sklepu Chrome', () => {
  // Bez ładowania electron: wyciągamy samą funkcję z pliku.
  const src = require('node:fs').readFileSync(path.join(__dirname, '..', 'src', 'main', 'extensions.js'), 'utf8');
  const fn = new Function(`${src.match(/function parseExtensionId[\s\S]*?\n}\n/)[0]}; return parseExtensionId;`)();
  const bw = 'nngceckbapebfimnlniiiahkandclblb';
  assert.equal(fn(bw), bw);
  assert.equal(fn(`https://chromewebstore.google.com/detail/bitwarden-password-manager/${bw}`), bw);
  assert.equal(fn(`https://chromewebstore.google.com/detail/${bw}?hl=pl`), bw);
  assert.equal(fn('https://example.com/'), null);
  assert.equal(fn('zzzz'), null);
});

test('tytuł do pastylki „Teraz odtwarzane” bez nazwy serwisu', () => {
  const Module = require('node:module');
  const orig = Module._load;
  Module._load = (req, ...a) => (req === 'electron' ? {} : orig(req, ...a));
  try {
    const { cleanTitle } = require('../src/main/views.js');
    assert.equal(cleanTitle('Ed Sheeran - Shape of You (Official Music Video) - YouTube', 'YouTube'), 'Ed Sheeran - Shape of You (Official Music Video)');
    assert.equal(cleanTitle('(3) YouTube', 'YouTube'), '');
    assert.equal(cleanTitle('Netflix', 'Netflix'), '');
    assert.equal(cleanTitle('Diuna | Disney+', 'Disney+'), 'Diuna');
  } finally {
    Module._load = orig;
  }
});

test('własny serwer (Jellyfin): adres z ustawień, wyszukiwanie na serwerze', () => {
  const jf = services.find((x) => x.id === 'jellyfin');
  assert.equal(resolveService(jf, {}).home, null);
  assert.equal(normalizeServerUrl('192.168.1.10:8096'), 'http://192.168.1.10:8096');
  assert.equal(normalizeServerUrl('https://jf.example.org/jellyfin/'), 'https://jf.example.org/jellyfin');
  assert.equal(normalizeServerUrl('http://192.168.1.10:8096/web/#/home.html'), 'http://192.168.1.10:8096');
  assert.equal(normalizeServerUrl('http://192.168.1.10:32400/web/index.html#!/'), 'http://192.168.1.10:32400');
  assert.equal(normalizeServerUrl('   '), null);
  assert.equal(normalizeServerUrl('http://[zły'), null);
  // starszy zapis (jeden adres jako tekst) = adres w domu
  assert.deepEqual(serverUrls(jf, { jellyfin: '192.168.1.10:8096/' }), { local: 'http://192.168.1.10:8096', remote: null });
  const r = resolveService(jf, { jellyfin: '192.168.1.10:8096/' });
  assert.equal(r.home, 'http://192.168.1.10:8096/web/');
  assert.equal(buildSearchUrl(r, 'Diuna'), 'http://192.168.1.10:8096/web/#/search.html?query=Diuna');
  assert.equal(buildSearchUrl(resolveService(jf, {}), 'Diuna'), null);
  // tylko adres publiczny
  assert.equal(resolveService(jf, { jellyfin: { remote: 'https://jf.example.org' } }).home, 'https://jf.example.org/web/');
});

test('Plex: domyślnie app.plex.tv, opcjonalnie własny serwer', () => {
  const plex = services.find((x) => x.id === 'plex');
  assert.equal(matchProvider(services, 'plex', 'Plex'), 'plex');
  assert.equal(resolveService(plex, {}).home, 'https://app.plex.tv/desktop/');
  const r = resolveService(plex, { plex: { local: '192.168.1.10:32400' } });
  assert.equal(r.home, 'http://192.168.1.10:32400/web/index.html');
  assert.equal(buildSearchUrl(r, 'Diuna'), 'http://192.168.1.10:32400/web/index.html#!/search?query=Diuna');
});

test('automatyczne przełączanie: w domu adres lokalny, poza domem publiczny', async () => {
  const jf = services.find((x) => x.id === 'jellyfin');
  const urls = { jellyfin: { local: '192.168.1.10:8096', remote: 'https://jf.example.org' } };
  const probed = [];
  const atHome = await pickServer(jf, urls, async (u) => (probed.push(u), true));
  assert.equal(atHome.using, 'local');
  assert.equal(atHome.service.home, 'http://192.168.1.10:8096/web/');
  assert.deepEqual(probed, ['http://192.168.1.10:8096/System/Info/Public']);
  const away = await pickServer(jf, urls, async () => false);
  assert.equal(away.using, 'remote');
  assert.equal(away.service.home, 'https://jf.example.org/web/');
  // jeden adres – bez sprawdzania
  const one = await pickServer(jf, { jellyfin: { remote: 'https://jf.example.org' } }, () => assert.fail('bez sprawdzania'));
  assert.equal(one.using, 'remote');
  const none = await pickServer(jf, {}, () => assert.fail());
  assert.equal(none.service.home, null);
});

test('czyszczenie danych: domena główna także dla serwera w sieci domowej', () => {
  const Module = require('node:module');
  const orig = Module._load;
  Module._load = (req, ...a) => (req === 'electron' ? {} : orig(req, ...a));
  try {
    const { baseDomain } = require('../src/main/views.js');
    assert.equal(baseDomain('https://play.hbomax.com/'), 'hbomax.com');
    assert.equal(baseDomain('http://192.168.1.10:8096'), '192.168.1.10');
    assert.equal(baseDomain('http://nas:8096'), 'nas');
  } finally {
    Module._load = orig;
  }
});

test('logowanie Google: osobny podpis przeglądarki tylko na stronach logowania', () => {
  const Module = require('node:module');
  const orig = Module._load;
  Module._load = (req, ...a) => (req === 'electron' ? {} : orig(req, ...a));
  try {
    const { isGoogleSignIn } = require('../src/main/views.js');
    assert.ok(isGoogleSignIn('https://accounts.google.com/v3/signin/identifier?continue=x'));
    assert.ok(isGoogleSignIn('https://accounts.youtube.com/accounts/SetSID'));
    assert.ok(!isGoogleSignIn('https://www.youtube.com/'));
    assert.ok(!isGoogleSignIn('https://accounts.google.com.example.com/'));
    assert.ok(!isGoogleSignIn('nie-adres'));
  } finally {
    Module._load = orig;
  }
});

test('Netia Go i Polsat Box Go: wyszukiwanie na stronie serwisu', () => {
  const services = loadServices(path.join(__dirname, '..', '..', 'shared', 'services.json'));
  const netia = services.find((s) => s.id === 'netiago');
  assert.ok(netia && netia.logoUrl.startsWith('https://'));
  assert.equal(buildSearchUrl(netia, 'Gra o tron'), 'https://go.netia.pl/wyszukiwarka?q=Gra%20o%20tron');
  const polsat = services.find((s) => s.id === 'polsatboxgo');
  assert.equal(buildSearchUrl(polsat, 'Diuna'), 'https://polsatboxgo.pl/wyszukiwarka?q=Diuna');
});

test('scriptlety blokady reklam: jeden pakiet, każdy we własnym zakresie', () => {
  const Module = require('node:module');
  const orig = Module._load;
  Module._load = (req, ...a) => (req === 'electron' ? { ipcMain: {} } : orig(req, ...a));
  try {
    const { bundleScriptlets } = require('../src/main/adblock.js');
    const prelude = "if (typeof scriptletGlobals === 'undefined') { var scriptletGlobals = {}; }";
    // Dwa scriptlety z tą samą klasą pomocniczą – osobno wykonane dałyby SyntaxError.
    const one = `${prelude};class JSONPath {};scriptletGlobals.n = (scriptletGlobals.n || 0) + 1;globalThis.__out.push('a')`;
    const two = `${prelude};class JSONPath {};scriptletGlobals.n += 1;globalThis.__out.push('b' + scriptletGlobals.n)`;
    const bad = `${prelude};throw new Error('x')`;
    globalThis.__out = [];
    new Function(bundleScriptlets([one, bad, two]))();
    assert.deepEqual(globalThis.__out, ['a', 'b2'], 'wspólne scriptletGlobals, błąd jednego nie zatrzymuje reszty');
    assert.equal(typeof globalThis.scriptletGlobals, 'undefined', 'nic nie wycieka do strony');
  } finally {
    Module._load = orig;
    delete globalThis.__out;
  }
});

test('ikona w panelu: plik .desktop i ikona zapisane raz, nowe miejsce AppImage aktualizuje wpis', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const { integrate, desktopFile } = require('../src/main/desktop-entry');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-xdg-'));
  try {
    const env = { XDG_DATA_HOME: home };
    const assetsDir = path.join(__dirname, '..', 'src', 'assets');
    assert.equal(integrate({ appImage: '/opt/a b/WatchMeVod.AppImage', assetsDir, env }).length, 3);
    assert.equal(integrate({ appImage: '/opt/a b/WatchMeVod.AppImage', assetsDir, env }).length, 0);
    const moved = integrate({ appImage: '/opt/WatchMeVod-2.AppImage', assetsDir, env });
    assert.deepEqual(moved.map((f) => path.basename(f)), ['watchmevod.desktop']);
    assert.match(desktopFile('/opt/a b/x.AppImage'), /^Exec="\/opt\/a b\/x\.AppImage" %U$/m);
    assert.match(desktopFile('/x'), /^StartupWMClass=watchmevod$/m);
    assert.deepEqual(integrate({ appImage: '', assetsDir, env }), []);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
