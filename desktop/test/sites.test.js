// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSiteUrl, nameFromUrl, makeSite, validSite, cleanSites, siteService } = require('../src/main/sites');
const R = require('../src/main/cloud-records');

test('adres własnej strony: https dopisany, złe adresy odrzucone', () => {
  assert.equal(normalizeSiteUrl('example.com/watch'), 'https://example.com/watch');
  assert.equal(normalizeSiteUrl('  http://kino.example.org  '), 'http://kino.example.org/');
  assert.equal(normalizeSiteUrl('localhost:8096'), null, 'localhost:8096 to schemat „localhost:”');
  assert.equal(normalizeSiteUrl('http://localhost:8096/web'), 'http://localhost:8096/web');
  for (const bad of ['', 'nie adres', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pass@example.com', 'intranet']) {
    assert.equal(normalizeSiteUrl(bad), null, bad);
  }
});

test('nowa strona: nazwa z adresu, kolor, bez duplikatów', () => {
  const { site } = makeSite({ url: 'www.ogladaj.example.com' }, [], { now: 5 });
  assert.match(site.id, /^site-[a-f0-9]{10}$/);
  assert.equal(site.name, 'Example');
  assert.equal(site.url, 'https://www.ogladaj.example.com/');
  assert.match(site.color, /^#[0-9A-F]{6}$/i);
  assert.equal(site.at, 5);
  assert.equal(makeSite({ name: '  Moje kino\n', url: 'kino.example.org' }).site.name, 'Moje kino');
  assert.deepEqual(makeSite({ url: 'https://www.ogladaj.example.com/' }, [site]), { error: 'exists' });
  assert.deepEqual(makeSite({ url: '???' }), { error: 'bad_url' });
  assert.equal(nameFromUrl('https://vod.example.pl/x'), 'Example');
});

test('rekordy z zewnątrz: tylko poprawne strony', () => {
  assert.equal(validSite('netflix', { name: 'X', url: 'x.com' }), null, 'id spoza site-*');
  assert.equal(validSite('site-abcdef', { name: '', url: 'x.com' }), null);
  assert.equal(validSite('site-abcdef', { name: 'X', url: 'javascript:1' }), null);
  const ok = validSite('site-abcdef', { name: 'X', url: 'x.com', color: 'red' });
  assert.equal(ok.url, 'https://x.com/');
  assert.match(ok.color, /^#/);
  assert.equal(cleanSites([ok, ok, { id: 'zle' }]).length, 1);
  const svc = siteService(ok);
  assert.equal(svc.custom, true);
  assert.equal(svc.home, 'https://x.com/');
  assert.equal(svc.searchUrl, null);
});

test('synchronizacja: strona idzie jako s:site:<id>, wraca i znika', () => {
  const site = { id: 'site-aaaaaa', name: 'Kino', url: 'https://kino.example.org/', color: '#112233', at: 7 };
  const local = R.localRecords({ customSites: [site], continueWatching: {}, adblock: {} }, { history: [], accounts: {}, hidden: {} }, ['netflix', 'site-aaaaaa']);
  assert.deepEqual(local['s:site:site-aaaaaa'], { v: { name: 'Kino', url: 'https://kino.example.org/', color: '#112233' }, t: 7 });
  assert.ok(!('s:adblock:site-aaaaaa' in local), 'ustawienia per serwis tylko dla serwisów z listy');
  assert.ok(R.managed('s:site:site-aaaaaa'));

  const base = { customSites: [], continueWatching: {}, adblock: {} };
  const cont = { history: [], accounts: {}, hidden: {} };
  const added = R.applyRemote([{ k: 's:site:site-bbbbbb', v: { name: 'Inna', url: 'inna.example.com' }, t: 9 }], { settings: base, cont });
  assert.equal(added.settingsPatch.customSites.length, 1);
  assert.equal(added.settingsPatch.customSites[0].url, 'https://inna.example.com/');
  assert.equal(added.settingsPatch.customSites[0].at, 9);

  const withSite = { ...base, customSites: added.settingsPatch.customSites };
  const removed = R.applyRemote([{ k: 's:site:site-bbbbbb', del: true, t: 10 }], { settings: withSite, cont });
  assert.deepEqual(removed.settingsPatch.customSites, []);

  const junk = R.applyRemote([{ k: 's:site:site-cccccc', v: { name: 'Zła', url: 'javascript:alert(1)' }, t: 9 }], { settings: base, cont });
  assert.deepEqual(junk.settingsPatch.customSites, [], 'niepoprawny rekord nie dodaje strony');
});
