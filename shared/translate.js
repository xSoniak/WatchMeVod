// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Opisy w wybranym języku. Gdy JustWatch nie ma opisu np. po polsku, po cichu podaje angielski.
// Rozpoznajemy to, pobierając obok opis angielski (pole EN_DESC w zapytaniu): jeśli są identyczne,
// opis jest „obcy” i tłumaczymy go darmowym, publicznym adresem tłumacza Google – bez klucza i bez
// bibliotek Google; wysyłany jest tylko tekst opisu. Tak samo robi Android (core/data/Translator.kt).
// Gdy tłumacz nie odpowie, opis jest pusty z overviewForeign = true, a ekran pokazuje
// „Brak opisu w wybranym języku”.

const API = 'https://translate.googleapis.com/translate_a/single';
const EN_DESC = 'en: content(country: $country, language: "en") { shortDescription }';
const MAX_CACHE = 300;

// Węzeł JustWatch -> czy opis nie jest w języku [language] (np. „pl-PL”, „pl”).
function foreign(node, language) {
  const d = node?.content?.shortDescription || '';
  return !String(language || '').toLowerCase().startsWith('en') && d.trim() !== '' && d === node?.en?.shortDescription;
}

// Odpowiedź [[["tłumaczenie","oryginał",…],…],…] -> sklejone zdania albo null.
function parse(json) {
  try {
    const out = json[0].map((p) => (typeof p[0] === 'string' ? p[0] : '')).join('').trim();
    return out || null;
  } catch {
    return null;
  }
}

function createTranslator(fetchImpl = globalThis.fetch, { max = 4, timeout = 8000 } = {}) {
  const cache = new Map();
  let active = 0;
  const waiting = [];
  const acquire = () => (active < max ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
  const release = () => (waiting.length ? waiting.shift()() : active--);

  async function translate(text, language) {
    const tl = String(language || 'en').split('-')[0].toLowerCase();
    const key = `${tl}:${text}`;
    if (cache.has(key)) return cache.get(key);
    const url = `${API}?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    await acquire();
    let out = null;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeout) });
      if (res.ok) out = parse(await res.json());
    } catch {
      out = null;
    } finally {
      release();
    }
    if (out) {
      cache.set(key, out);
      if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    }
    return out;
  }

  // Tytuły z overviewForeign -> opis przetłumaczony (albo pusty, gdy się nie udało); reszta bez zmian.
  function localize(titles, language) {
    return Promise.all((titles || []).map(async (t) => {
      if (!t?.overviewForeign) return t;
      const done = await translate(t.overview, language);
      return done ? { ...t, overview: done, overviewForeign: false } : { ...t, overview: '' };
    }));
  }

  // Karty „Na wieczór” ({ title, … }).
  async function localizeCards(cards, language) {
    const titles = await localize((cards || []).map((c) => c.title), language);
    return (cards || []).map((c, i) => ({ ...c, title: titles[i] }));
  }

  return { translate, localize, localizeCards };
}

module.exports = { API, EN_DESC, foreign, parse, createTranslator };
