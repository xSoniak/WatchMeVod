// SPDX-License-Identifier: GPL-3.0-or-later
// YouTube: strona „Historia” (FEhistory) ma w ytInitialData pasek postępu każdego filmu.
// Bierzemy filmy (bez Shorts) obejrzane częściowo, w kolejności historii.
'use strict';

module.exports = {
  url: 'https://www.youtube.com/feed/history',
  wait: 1500,
  script: `
    const data = window.ytInitialData;
    if (!data) return { error: 'brak danych strony' };
    const logged = JSON.stringify(data.responseContext || {}).includes('"logged_in","value":"1"');
    if (!logged) return { error: 'niezalogowany' };
    const lockups = [];
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (o.lockupViewModel) { lockups.push(o.lockupViewModel); return; }
      for (const k in o) walk(o[k]);
    };
    walk(data.contents);
    const secs = (t) => String(t || '').split(':').reduce((a, x) => a * 60 + (parseInt(x, 10) || 0), 0);
    const find = (o, key) => {
      if (!o || typeof o !== 'object') return null;
      if (key in o) return o[key];
      for (const k in o) { const r = find(o[k], key); if (r != null) return r; }
      return null;
    };
    const out = [];
    const seen = new Set();
    for (const l of lockups) {
      if (l.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO' || seen.has(l.contentId)) continue;
      seen.add(l.contentId);
      const pct = find(l.contentImage, 'thumbnailOverlayProgressBarViewModel')?.startPercent;
      if (!(pct >= 3 && pct <= 92)) continue; // nie zaczęte albo obejrzane
      const badge = find(l.contentImage, 'thumbnailBadgeViewModel')?.text;
      const duration = secs(badge);
      const meta = l.metadata?.lockupMetadataViewModel;
      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
      const channel = rows[0]?.metadataParts?.[0]?.text?.content || null;
      out.push({
        title: meta?.title?.content,
        subtitle: channel,
        url: 'https://www.youtube.com/watch?v=' + l.contentId,
        image: 'https://i.ytimg.com/vi/' + l.contentId + '/mqdefault.jpg',
        duration: duration || null,
        position: duration ? Math.round((pct / 100) * duration) : null,
        progress: pct / 100,
      });
      if (out.length >= 15) break;
    }
    return out;
  `,
};
