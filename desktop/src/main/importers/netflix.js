// SPDX-License-Identifier: GPL-3.0-or-later
// Netflix: rząd „Oglądaj dalej” z danych strony głównej (pamięć GraphQL strony, encje
// PinotContinueWatchingEntityTreatment). Lista należy do profilu, więc najpierw wybieramy profil
// wskazany w ustawieniach (OPTS.profile) – to ten sam mechanizm co kliknięcie w „Kto ogląda?”.
'use strict';

module.exports = {
  url: 'https://www.netflix.com/browse',
  wait: 2500,
  script: `
    const nf = window.netflix;
    if (/\\/(login|LoginHelp)/i.test(location.pathname)) return { error: 'niezalogowany' };
    if (!nf || !nf.reactContext) return { error: 'brak danych strony' };
    const fc = nf.falcorCache || {};
    const profs = Object.values(fc.profiles || {}).map((p) => p && p.summary && p.summary.value).filter(Boolean);
    const names = profs.map((p) => p.profileName);
    const active = profs.find((p) => p.isActive);
    const want = OPTS.profile ? profs.find((p) => p.profileName === OPTS.profile) : null;
    const d = (nf.reactContext.models.graphql && nf.reactContext.models.graphql.data) || {};
    const keys = Object.keys(d).filter((k) => k.startsWith('PinotContinueWatchingEntityTreatment:'));
    if (want && (!active || active.guid !== want.guid) && !keys.length) {
      return { navigate: 'https://www.netflix.com/SwitchProfile?tkn=' + want.guid, profiles: names };
    }
    if (!keys.length && names.length && !active && !want) return { needProfile: names };
    const out = [];
    for (const k of keys) {
      const e = d[k];
      const ref = e && e.unifiedEntity && d[e.unifiedEntity.__ref];
      if (!ref) continue;
      let video = ref;
      if (ref.__typename === 'Show' && ref.currentEpisode) video = d[ref.currentEpisode.__ref] || ref;
      const arts = Object.entries((e.contextualArtwork) || {})
        .filter(([key, v]) => key.startsWith('artwork(') && v && v.url)
        // Szerokość jest w kluczu zapytania: artwork({"params":{..."width":665}})
        .map(([key, v]) => ({ url: v.url, w: +((key.match(/width[^0-9]+(\\d+)/) || [])[1] || v.width || 0) }))
        .sort((a, b) => b.w - a.w);
      const runtime = video.runtimeSec || null;
      const pos = video.bookmark && video.bookmark.position;
      out.push({
        title: e.displayString,
        subtitle: ref.__typename === 'Show' ? 'Serial' : 'Film',
        url: 'https://www.netflix.com/watch/' + video.videoId,
        image: arts[0] ? arts[0].url : null,
        duration: runtime,
        position: pos > 0 ? pos : null,
        progress: runtime && pos > 0 ? Math.min(1, pos / runtime) : null,
      });
    }
    return { items: out, profiles: names };
  `,
};
