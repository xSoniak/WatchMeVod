// SPDX-License-Identifier: GPL-3.0-or-later
// Disney+: zestaw „continue_watching” z API explore, które pobiera strona główna
// (odczytujemy odpowiedzi samej strony – zapytania wymagają jej tokenu).
'use strict';

const IMG = (id) => `https://disney.images.edge.bamgrid.com/ripcut-delivery/v2/variant/disney/${id}/compose?aspectRatio=1.78&format=jpeg&width=640`;

// „58 m do końca”, „1 godz. 5 m do końca” -> sekundy
function remaining(prompt) {
  const t = String(prompt || '');
  if (!/do końca|left|remaining/i.test(t)) return null;
  const h = +(t.match(/(\d+)\s*(godz|h)/i) || [])[1] || 0;
  const m = +(t.match(/(\d+)\s*m(?!s)/i) || [])[1] || 0;
  return h * 3600 + m * 60 || null;
}

function parse(captured) {
  let set = null;
  let sawPage = false;
  for (const c of captured) {
    let j;
    try { j = JSON.parse(c.body); } catch { continue; }
    if (j?.data?.page) sawPage = true;
    const s = j?.data?.set;
    if (s && (s.visuals?.name === 'Kontynuuj oglądanie' || s.style?.name === 'continue_watching' || /continue/i.test(s.type || ''))) set = s;
    // Zestaw może być też w samej stronie.
    for (const ct of j?.data?.page?.containers || []) {
      if (ct.style?.name === 'continue_watching' && ct.items?.length) set = ct;
    }
  }
  if (!set) return sawPage ? [] : { error: 'not signed in or choosing a profile' };
  return (set.items || []).map((it) => {
    const v = it.visuals || {};
    const play = (it.actions || []).find((a) => a.resourceId);
    let avail = null;
    try { avail = JSON.parse(Buffer.from(play.resourceId, 'base64').toString('utf8')).availId; } catch { /* brak */ }
    const browse = (it.actions || []).find((a) => a.type === 'browse');
    const duration = v.durationMs ? Math.round(v.durationMs / 1000) : null;
    const left = remaining(v.prompt);
    const position = duration && left != null ? Math.max(0, duration - left) : null;
    const ep = v.episodeNumber ? `S${v.seasonNumber} O${v.episodeNumber}${v.episodeTitle ? `: ${v.episodeTitle}` : ''}` : null;
    const tile = v.artwork?.standard?.tile?.['1.78']?.imageId || v.artwork?.standard?.background?.['1.78']?.imageId;
    return {
      title: v.title,
      subtitle: ep || (/następny/i.test(v.prompt || '') ? v.prompt : 'Film'),
      url: avail
        ? `https://www.disneyplus.com/play/${avail}`
        : browse ? `https://www.disneyplus.com/browse/${browse.deeplinkId}` : null,
      image: tile ? IMG(tile) : null,
      duration,
      position,
      progress: duration && position != null ? position / duration : null,
    };
  }).filter((x) => x.url && x.title);
}

module.exports = {
  url: 'https://www.disneyplus.com/home',
  capture: 'disney\\.api\\.edge\\.bamgrid\\.com/explore/v1\\.\\d+/(page|set)/',
  captureDone: 'explore/v1\\.\\d+/set/',
  wait: 1500,
  parse,
};
