// SPDX-License-Identifier: GPL-3.0-or-later
// Opisy w wybranym języku (shared/translate.js): wykrycie zastępczego angielskiego i tłumaczenie.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../../shared/translate.js');

const node = (pl, en) => ({ content: { shortDescription: pl }, en: { shortDescription: en } });

test('rozpoznaje opis, który JustWatch ma tylko po angielsku', () => {
  assert.equal(T.foreign(node('An agent gets a mission.', 'An agent gets a mission.'), 'pl-PL'), true);
  assert.equal(T.foreign(node('Agent dostaje misję.', 'An agent gets a mission.'), 'pl'), false);
  assert.equal(T.foreign(node('', ''), 'pl'), false);
  assert.equal(T.foreign(node('An agent.', 'An agent.'), 'en-US'), false);
  assert.equal(T.foreign({ content: { shortDescription: 'x' } }, 'pl'), false);
});

test('czyta odpowiedź tłumacza', () => {
  assert.equal(T.parse([[['Agent dostaje ', 'An agent gets '], ['misję.', 'a mission.']], null, 'en']), 'Agent dostaje misję.');
  assert.equal(T.parse('<html>'), null);
  assert.equal(T.parse([[]]), null);
});

test('tłumaczy tylko obce opisy, z pamięcią podręczną; błąd daje pusty opis z flagą', async () => {
  const urls = [];
  let fail = false;
  const fetchImpl = async (url) => {
    urls.push(url);
    if (fail) throw new Error('offline');
    const q = new URL(url).searchParams;
    assert.equal(q.get('tl'), 'pl');
    return { ok: true, json: async () => [[[`PL: ${q.get('q')}`, q.get('q')]], null, 'en'] };
  };
  const tr = T.createTranslator(fetchImpl);
  const cards = [
    { title: { id: 'a', overview: 'A secret mission.', overviewForeign: true }, both: true },
    { title: { id: 'b', overview: 'Polski opis.', overviewForeign: false } },
  ];
  const out = await tr.localizeCards(cards, 'pl-PL');
  assert.deepEqual(out.map((c) => c.title.overview), ['PL: A secret mission.', 'Polski opis.']);
  assert.equal(out[0].title.overviewForeign, false);
  assert.equal(out[0].both, true);
  assert.equal(urls.length, 1);
  await tr.localize([cards[0].title], 'pl');
  assert.equal(urls.length, 1, 'drugi raz z pamięci');
  fail = true;
  const [bad] = await tr.localize([{ id: 'c', overview: 'Other text.', overviewForeign: true }], 'pl');
  assert.equal(bad.overview, '');
  assert.equal(bad.overviewForeign, true);
});
