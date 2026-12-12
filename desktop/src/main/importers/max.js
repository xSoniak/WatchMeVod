// SPDX-License-Identifier: GPL-3.0-or-later
// HBO Max: kolekcja „home-page-rail-continue-watching” z API, które pobiera strona główna.
// Zapytania wymagają nagłówków sesji strony, więc nie wysyłamy własnych – odczytujemy odpowiedzi
// samej strony (capture), a parse() działa już w programie.
'use strict';

const IMG = (src) => (src ? `${src.split('?')[0]}?w=600&f=webp` : null);

function parse(captured) {
  let route = null;
  const collections = [];
  for (const c of captured) {
    let j;
    try { j = JSON.parse(c.body); } catch { continue; }
    if (/\/cms\/routes\/home/.test(c.url)) route = j;
    else collections.push(j);
  }
  if (!route) return { error: 'niezalogowany albo brak strony głównej' };
  const cwId = (route.included || []).find((x) => x.type === 'collection' && /continue-watching/.test(x.attributes?.name || ''))?.id;
  if (!cwId) return [];
  const col = collections.find((j) => j.data?.id === cwId) || route;
  const by = new Map((col.included || []).map((x) => [`${x.type}:${x.id}`, x]));
  const get = (r) => (r ? by.get(`${r.type}:${r.id}`) : null);
  const cw = col.data?.id === cwId ? col.data : get({ type: 'collection', id: cwId });
  const out = [];
  for (const r of cw?.relationships?.items?.data || []) {
    const item = get(r);
    const video = get(item?.relationships?.video?.data);
    if (!video) continue;
    const action = get(item.relationships.defaultAction?.data);
    const route2 = get(action?.relationships?.route?.data);
    const show = get(video.relationships?.show?.data);
    const imgs = (show || video).relationships?.images?.data?.map(get).filter(Boolean) || [];
    const img = imgs.find((i) => i.attributes?.kind === 'cover-artwork-horizontal') || imgs.find((i) => i.attributes?.kind === 'default') || imgs[0];
    const label = action?.attributes?.elements?.label?.label || '';
    const watch = route2?.attributes?.url || `/video/watch/${video.id}`;
    out.push({
      title: show?.attributes?.name || video.attributes?.name,
      subtitle: label.replace(/^Wznów\s*/i, '') || (video.attributes?.materialType === 'EPISODE' ? 'Serial' : 'Film'),
      // Aplikacja HBO Max na TV obsługuje linki play.hbomax.com.
      url: `https://play.hbomax.com${watch}`,
      image: IMG(img?.attributes?.src),
      progress: action?.attributes?.elements?.progress?.percentComplete ?? null,
    });
  }
  return out;
}

module.exports = {
  url: 'https://www.hbomax.com/',
  capture: 'prd\\.api\\.hbomax\\.com/cms/(routes/home|collections/\\d+)',
  captureDone: 'cms/collections/\\d+',
  wait: 1000,
  parse,
};
