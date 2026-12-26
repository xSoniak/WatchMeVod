// SPDX-License-Identifier: GPL-3.0-or-later
// Każdy tekst interfejsu (po angielsku) ma tłumaczenie w słowniku polskim i odwrotnie – bez martwych wpisów.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../src/i18n/i18n');

const SRC = path.join(__dirname, '..', 'src');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');
const unq = (s) => s.replace(/\\'/g, "'").replace(/\\n/g, '\n');

// Wszystkie klucze używane w kodzie.
function usedKeys() {
  const keys = new Set();
  const html = read('renderer/index.html');
  for (const m of html.matchAll(/<(\w+)[^>]*\sdata-t[\s>][^>]*?>?([\s\S]*?)<\/\1>/g)) {
    // data-t może stać na końcu znacznika: tekst zaczyna się po pierwszym „>”
    keys.add(m[2].replace(/\s+/g, ' ').trim());
  }
  for (const m of html.matchAll(/\s(?:title|placeholder|aria-label)="([^"]+)"/g)) keys.add(m[1]);
  const files = ['renderer/app.js', 'main/main.js', 'main/adblock.js'];
  for (const f of files) {
    const js = read(f);
    for (const m of js.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]));
    for (const m of js.matchAll(/\btn\([^,]+,\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]));
  }
  const app = read('renderer/app.js');
  const block = (name) => app.slice(app.indexOf(`const ${name} = {`), app.indexOf('};', app.indexOf(`const ${name} = {`)));
  for (const b of [block('KIND_LABEL'), block('CLOUD_ERRORS'), block('SITE_ERRORS'), block('UPDATE_ERRORS')]) for (const m of b.matchAll(/:\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]));
  keys.add(/const BAD_ADDR = '([^']+)'/.exec(app)[1]);
  // Błędy z procesu głównego i z importerów „Oglądaj dalej” (tłumaczone przy wyświetlaniu).
  for (const f of ['main/continue-import.js', 'main/episodes.js', 'main/extensions.js', ...fs.readdirSync(path.join(SRC, 'main/importers')).map((x) => `main/importers/${x}`)]) {
    const js = read(f);
    for (const m of js.matchAll(/error: '((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]));
    for (const m of js.matchAll(/new Error\('((?:[^'\\]|\\.)*)'\)/g)) keys.add(unq(m[1]));
  }
  for (const m of read('main/justwatch.js').matchAll(/new JustWatchError\('((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]));
  // Kryteria „Na wieczór” (shared/tonight.js) – tłumaczone w renderer/app.js.
  const tonight = require('../../shared/tonight.js');
  for (const list of [tonight.GENRES, tonight.TYPES, tonight.YEARS, tonight.LENGTHS]) for (const [, name] of list) keys.add(name);
  keys.delete('');
  return keys;
}

test('słownik polski ma wszystkie teksty i nic ponad nie', () => {
  const pl = I18n.dict('pl');
  const used = usedKeys();
  const SAME = new Set(['Austria', 'USA', 'Start', 'file too large']); // takie same albo nie pokazywane
  const missing = [...used].filter((k) => !(k in pl) && !SAME.has(k));
  assert.deepEqual(missing, [], 'brak tłumaczenia');
  const unused = Object.keys(pl).filter((k) => !used.has(k));
  assert.deepEqual(unused, [], 'nieużywane wpisy');
});

test('wybór języka, zastępowanie i liczba mnoga', () => {
  assert.equal(I18n.resolve('system', 'pl-PL'), 'pl');
  assert.equal(I18n.resolve('system', 'de-DE'), 'en');
  assert.equal(I18n.resolve('system', undefined), 'en');
  assert.equal(I18n.resolve('en', 'pl-PL'), 'en');
  assert.equal(I18n.resolve('pl', 'en-US'), 'pl');
  I18n.setLang('en');
  assert.equal(I18n.t('Open: '), 'Open: ');
  assert.equal(I18n.tn(1, '{n} result', '{n} results'), '1 result');
  assert.equal(I18n.tn(5, '{n} result', '{n} results'), '5 results');
  I18n.setLang('pl');
  assert.equal(I18n.t('{name}: saved.', { name: 'Plex' }), 'Plex: zapisano.');
  assert.deepEqual([1, 2, 5, 12, 22, 25].map((n) => I18n.tn(n, '{n} result', '{n} results')),
    ['1 wynik', '2 wyniki', '5 wyników', '12 wyników', '22 wyniki', '25 wyników']);
  assert.equal(I18n.t('Not in the dictionary'), 'Not in the dictionary');
  I18n.setLang('en');
});
