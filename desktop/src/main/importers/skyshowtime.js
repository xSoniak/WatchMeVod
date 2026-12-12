// SPDX-License-Identifier: GPL-3.0-or-later
// SkyShowtime: dane strony pobiera wątek roboczy (Web Worker), więc odczytujemy gotowy rząd
// „Kontynuuj oglądanie” ze strony głównej – z właściwości kafelków (slug odtwarzania, postęp).
'use strict';

module.exports = {
  url: 'https://www.skyshowtime.com/watch/home',
  wait: 6000,
  script: `
    if (/sign-?in|login/i.test(location.pathname)) return { error: 'niezalogowany' };
    const rail = document.querySelector('[data-testid$="/kontynuuj-ogladanie"], [data-testid*="continue-watching"]');
    if (!rail) return document.querySelector('[data-testid^="/watch/"]') ? [] : { error: 'brak strony głównej (profil?)' };
    rail.scrollIntoView();
    await new Promise((r) => setTimeout(r, 2500));
    const propsOf = (el) => {
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
      for (let f = el[key], d = 0; f && d < 12; d++, f = f.return) {
        const p = f.memoizedProps;
        if (p && typeof p === 'object' && typeof p.slug === 'string' && p.title) return p;
      }
      return null;
    };
    const out = [];
    for (const el of rail.querySelectorAll('li [role="link"]')) {
      const p = propsOf(el);
      if (!p || !/^\\/watch\\/playback\\//.test(p.slug)) continue;
      const img = String(p.image || '').split(',')[1] || String(p.image || '');
      const ep = (p.metadata || []).find((m) => m.dataTestId === 'episode-name');
      const [show, se] = String(p.title).split(/:\\s*(?=S\\d+\\s*E\\d+$)/);
      out.push({
        title: show,
        subtitle: [se && se.replace(/\\s*E/, ' O'), ep && ep.text].filter(Boolean).join(': ') || null,
        url: 'https://www.skyshowtime.com' + p.slug,
        image: img.trim().split(' ')[0] || null,
        progress: p.playbackProgress > 0 ? Math.min(1, p.playbackProgress / 100) : null,
      });
    }
    return out;
  `,
};
