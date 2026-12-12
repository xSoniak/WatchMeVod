// SPDX-License-Identifier: GPL-3.0-or-later
// UI translations. English is the source language: every string in the code is written in English
// and is its own key. Other languages are dictionaries keyed by the English text (see pl.js).
// Works in the main process (require) and in the page (<script>, as window.I18n).
'use strict';

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./pl.js'));
  else root.I18n = factory(root.WMV_PL);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PL) {
  const DICTS = { pl: PL || {} };
  const LANGS = ['system', 'pl', 'en'];
  let lang = 'en';

  // 'system' | 'pl' | 'en' + system locale (e.g. 'pl-PL') -> 'pl' | 'en'. Anything but Polish is English.
  function resolve(setting, systemLocale) {
    if (setting === 'pl' || setting === 'en') return setting;
    return /^pl\b/i.test(String(systemLocale || '')) ? 'pl' : 'en';
  }

  function setLang(l) {
    lang = l === 'pl' ? 'pl' : 'en';
    return lang;
  }

  const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

  // t('Hello, {name}', { name }) – the English text is the key.
  function t(en, vars) {
    const d = DICTS[lang];
    const hit = d && typeof d[en] === 'string' ? d[en] : en;
    return fill(hit, vars);
  }

  // Plural: tn(n, '{n} result', '{n} results'). The Polish entry (key = the singular) has 3 forms.
  function tn(n, one, many, vars) {
    const v = { n, ...(vars || {}) };
    const forms = lang === 'pl' && Array.isArray(DICTS.pl[one]) ? DICTS.pl[one] : null;
    if (!forms) return fill(n === 1 ? one : many, v);
    const k = n === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2;
    return fill(forms[k], v);
  }

  // Locale for dates and numbers.
  const locale = () => (lang === 'pl' ? 'pl-PL' : 'en-GB');

  // Page: elements with data-t get their (English) inner HTML translated; title, placeholder and aria-label
  // attributes are translated everywhere. The English original is kept, so the language can change live.
  function applyDom(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    const norm = (s) => s.replace(/\s+/g, ' ').trim();
    for (const el of rootEl.querySelectorAll('[data-t]')) {
      if (el._tSrc == null) el._tSrc = norm(el.innerHTML);
      el.innerHTML = t(el._tSrc);
    }
    for (const attr of ['title', 'placeholder', 'aria-label']) {
      for (const el of rootEl.querySelectorAll(`[${attr}]`)) {
        el._tAttr = el._tAttr || {};
        if (el._tAttr[attr] == null) el._tAttr[attr] = el.getAttribute(attr);
        el.setAttribute(attr, t(el._tAttr[attr]));
      }
    }
  }

  return { LANGS, resolve, setLang, lang: () => lang, t, tn, locale, applyDom, dict: (l) => DICTS[l] };
});
