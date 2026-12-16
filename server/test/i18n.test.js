// SPDX-License-Identifier: GPL-3.0-or-later
// Panel www: każdy tekst (po angielsku) ma tłumaczenie w web/pl.js i odwrotnie.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I18n = require('../web/i18n');

const WEB = path.join(__dirname, '..', 'web');
const read = (p) => fs.readFileSync(path.join(WEB, p), 'utf8');
const unq = (s) => s.replace(/\\'/g, "'");

function usedKeys() {
  const keys = new Set();
  const html = read('index.html');
  for (const m of html.matchAll(/<(\w+)[^>]*\sdata-t[\s>][^>]*?>?([\s\S]*?)<\/\1>/g)) keys.add(m[2].replace(/\s+/g, ' ').trim());
  for (const m of html.matchAll(/\s(?:title|placeholder|aria-label)="([^"]+)"/g)) keys.add(m[1]);
  for (const f of ['app.js', 'watch.js']) {
    const js = read(f);
    for (const m of js.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unq(m[1]));
    // słowniki błędów i etykiet: wartości tekstowe w ERRORS / KIND / GROUPS
    for (const name of ['ERRORS = {', 'Object.assign(ERRORS, {', 'KIND = {', 'GROUPS = [']) {
      const i = js.indexOf(name);
      if (i < 0) continue;
      const block = js.slice(i, js.indexOf(name.endsWith('[') ? '];' : '}', i));
      const re = name.endsWith('[') ? /\[\s*'((?:[^'\\]|\\.)*)',\s*\[/g : /:\s*'((?:[^'\\]|\\.)*)'/g;
      for (const m of block.matchAll(re)) keys.add(unq(m[1]));
    }
  }
  // Kryteria „Na wieczór” z shared/tonight.js (tłumaczone w watch.js).
  const tonight = path.join(__dirname, '..', '..', 'shared', 'tonight.js');
  if (fs.existsSync(tonight)) for (const list of ['GENRES', 'TYPES', 'YEARS', 'LENGTHS']) for (const [, name] of require(tonight)[list]) keys.add(name);
  keys.delete('');
  return keys;
}

test('panel www: słownik polski kompletny i bez martwych wpisów', () => {
  const pl = I18n.dict('pl');
  const used = usedKeys();
  const SAME = new Set(['Austria', 'USA', 'ABCD-EFGH']);
  assert.deepEqual([...used].filter((k) => !(k in pl) && !SAME.has(k)), [], 'brak tłumaczenia');
  assert.deepEqual(Object.keys(pl).filter((k) => !used.has(k)), [], 'nieużywane wpisy');
});

test('panel www: i18n.js identyczny z wersją z aplikacji na komputer', () => {
  const desk = path.join(__dirname, '..', '..', 'desktop', 'src', 'i18n', 'i18n.js');
  if (!fs.existsSync(desk)) return; // obraz Dockera ma tylko server/
  assert.equal(read('i18n.js'), fs.readFileSync(desk, 'utf8'));
});
