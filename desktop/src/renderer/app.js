// SPDX-License-Identifier: GPL-3.0-or-later
// WatchMeVod – interfejs (bez frameworka, żeby łatwo było go czytać i rozwijać).
'use strict';

// Tłumaczenia: teksty w kodzie są po angielsku, polski słownik w ../i18n/pl.js.
const { t, tn } = window.I18n;

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const state = {
  services: [],
  settings: null,
  views: { activeId: null, open: [] },
  screen: 'start',
  lastResults: [],
  lastQuery: '',
  lib: null, // wyniki z Plex/Jellyfin dla lastQuery: { items, errors, sources }
  searchSeq: 0,
  logos: {},
  settingsTab: 'ogolne',
  cont: [], // „Oglądaj dalej”
  covers: {}, // adres okładki -> data: (albo null)
};

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') for (const [prop, val] of Object.entries(v)) el.style.setProperty(prop, val);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}


const svc = (id) => state.services.find((s) => s.id === id);
// Własne strony (kafelek „+”) są zawsze „moje” – żeby je schować, usuwa się je.
const isMine = (id) => id.startsWith('site-') || state.settings.myPlatforms.includes(id);

// ---------- ekrany ----------

function showScreen(name) {
  state.screen = name;
  for (const s of $$('.screen')) s.hidden = s.id !== `screen-${name}`;
  for (const b of $$('.tab')) b.classList.toggle('active', b.dataset.screen === name);
  document.body.classList.toggle('on-start', name === 'start');
  // Na ekranie Szukaj jest własny, duży pasek – mały w nagłówku byłby zdublowany.
  document.body.classList.toggle('on-search', name === 'search');
  if (name === 'search' && !state.lastQuery && !document.body.classList.contains('tv')) setTimeout(() => $('#search-q').focus(), 0);
  if (name === 'tonight') renderTonight();
  if (name === 'settings') {
    renderSettings();
    showSettingsTab(state.settingsTab);
  }
  if (document.body.classList.contains('tv')) setTimeout(() => window.SpatialNav.focusFirst(), 0);
}

// Tło przejmuje kolor wskazanego serwisu (myszą albo pilotem).
function ambient(color) {
  document.body.style.setProperty('--amb', color || '#7c4dff');
}

function tile(s) {
  const open = state.views.open.includes(s.id);
  return h(
    'button',
    {
      class: 'tile' + (open ? ' open' : ''),
      style: { '--c': s.color },
      'data-id': s.id,
      'data-focus': true,
      title: s.name + (s.drm ? '' : t(' (no DRM)')) + (open ? t(' – open') : ''),
      onclick: () => openService(s.id),
      oncontextmenu: s.custom ? (e) => { e.preventDefault(); openSiteDialog(s.id); } : undefined,
      onmouseenter: () => ambient(s.color),
      onfocus: () => ambient(s.color),
    },
    h('span', { class: 'tile-inner' },
      state.logos[s.id]
        ? h('img', { class: 'tile-logo', src: state.logos[s.id], alt: '' })
        : h('span', { class: 'tile-mono', 'aria-hidden': 'true' }, s.name.slice(0, 1)),
      h('span', { class: 'tile-name' }, s.name)),
    open ? h('span', { class: 'tile-dot' }, t('open')) : null,
  );
}

// Kafelek „+”: własna strona z własnym adresem.
function addTile() {
  return h('button', {
    class: 'tile tile-add', 'data-id': '+', 'data-focus': true, title: t('Add website'),
    onclick: () => openSiteDialog(), onmouseenter: () => ambient('#7c4dff'), onfocus: () => ambient('#7c4dff'),
  }, h('span', { class: 'tile-inner' },
    h('span', { class: 'tile-mono', 'aria-hidden': 'true' }, '+'),
    h('span', { class: 'tile-name' }, t('Add website'))));
}

const SITE_ERRORS = {
  bad_url: 'That doesn’t look like a website address. Example: example.com or https://example.com/watch',
  exists: 'This website is already on your list.',
  too_many: 'You can add up to 50 websites.',
  not_found: 'This website no longer exists – it may have been removed on another device.',
};

// Okno dodawania / zmiany własnej strony. id = zmiana istniejącej.
function openSiteDialog(id = null) {
  const s = id ? svc(id) : null;
  state.siteEdit = id;
  state.siteReturn = document.activeElement;
  $('#site-title').textContent = s ? t('Edit website') : t('Add website');
  $('#site-save').textContent = s ? t('Save') : t('Add');
  $('#site-url').value = s ? s.home : '';
  $('#site-name').value = s ? s.name : '';
  $('#site-err').textContent = '';
  $('#site-remove').hidden = !s;
  $('#site-dlg').hidden = false;
  $('#site-url').focus();
}

function closeSiteDialog() {
  $('#site-dlg').hidden = true;
  state.siteEdit = null;
  state.siteReturn?.focus?.();
}

async function saveSiteDialog() {
  const url = $('#site-url').value;
  const name = $('#site-name').value;
  const id = state.siteEdit;
  const res = id ? await wmv.sites.update(id, name, url) : await wmv.sites.add(name, url);
  if (res.error) {
    $('#site-err').textContent = t(SITE_ERRORS[res.error] || res.error);
    return;
  }
  closeSiteDialog();
  toast(id ? t('{name}: saved.', { name: res.site.name }) : t('{name} added – it’s on the Start screen.', { name: res.site.name }));
}

async function removeSite(id) {
  const s = svc(id);
  if (!s) return;
  if (!confirm(t('Remove {name}? Its sign-in on this computer is removed too.', { name: s.name }))) return;
  await wmv.sites.remove(id);
  if (!$('#site-dlg').hidden) closeSiteDialog();
  toast(t('{name}: removed.', { name: s.name }));
}

function renderSites() {
  const sites = state.services.filter((x) => x.custom);
  $('#site-list').replaceChildren(
    ...(sites.length ? sites.map((x) =>
      h('div', { class: 'check site-row', style: { '--c': x.color } },
        h('b', {}, x.name), h('span', { class: 'muted site-url' }, x.home),
        h('button', { class: 'ghost small', onclick: () => openSiteDialog(x.id) }, t('Edit')),
        h('button', { class: 'ghost small danger', onclick: () => removeSite(x.id) }, t('Remove'))))
      : [h('p', { class: 'muted' }, t('No websites yet.'))]),
  );
}

function greeting() {
  const hr = new Date().getHours();
  return hr >= 5 && hr < 12 ? t('Good morning') : hr >= 12 && hr < 18 ? t('Good afternoon') : t('Good evening');
}

function renderStart() {
  const mine = state.services.filter((s) => isMine(s.id));
  const others = state.services.filter((s) => !isMine(s.id));
  // Przerysowanie nie może zgubić fokusu (pilot / pad w trybie TV).
  const focusedId = document.activeElement?.closest?.('.tile')?.dataset.id;
  $('#tiles-mine').replaceChildren(
    ...(mine.length ? mine.map(tile) : [h('p', { class: 'muted' }, t('No platforms chosen yet – pick them in Settings and they will show up here.'))]),
  );
  // „+ Dodaj stronę” na końcu „Pozostałych” – sekcja jest więc zawsze widoczna.
  $('#tiles-others').replaceChildren(...others.map(tile), addTile());
  if (focusedId) $(`.tile[data-id="${focusedId}"]`)?.focus({ preventScroll: true });
  $('#hello').textContent = greeting();
  renderCont();
  const wv = state.widevine?.status;
  $('#hero-facts').replaceChildren(...[
    h('span', { class: 'fact' }, h('b', {}, String(mine.length)), t(' of {total} platforms in your set', { total: state.services.length })),
    state.views.open.length ? h('span', { class: 'fact' }, t('Open: '), h('b', {}, state.views.open.map((id) => svc(id).name).join(', '))) : null,
    h('span', { class: 'fact' }, 'DRM (Widevine): ', h('b', {}, wv === 'ready' ? t('ready') : wv === 'error' ? t('unavailable') : t('preparing…'))),
  ].filter(Boolean));

  const notice = [];
  if (state.widevine?.status === 'error') {
    notice.push(h('div', { class: 'notice warn' }, t('Widevine (DRM) unavailable: {msg}. Netflix, Disney+ and others won’t play videos.', { msg: state.widevine.message })));
  }
  $('#notice').replaceChildren(...notice);
}

// ---------- oglądaj dalej ----------

function contCard(it) {
  const s = svc(it.serviceId);
  if (!s) return null;
  const cover = state.covers[it.image];
  if (it.image && !(it.image in state.covers)) {
    state.covers[it.image] = null; // pobieranie w toku – jedno żądanie na okładkę
    wmv.cont.cover(it.image).then((d) => {
      state.covers[it.image] = d;
      if (d && state.screen === 'start') renderCont();
    });
  }
  const pct = it.progress != null ? Math.round(it.progress * 100) : null;
  return h('div', { class: 'cont', 'data-key': it.key, style: { '--c': s.color } },
    h('button', {
      class: 'cont-main',
      'data-focus': true,
      title: `${it.title || s.name} – ${s.name}`,
      onclick: () => openService(it.serviceId, null, it.resumeUrl || it.url),
      onmouseenter: () => ambient(s.color),
      onfocus: () => ambient(s.color),
    },
    cover ? h('img', { class: 'cont-img', src: cover, alt: '' }) : null,
    h('span', { class: 'cont-shade' }),
    state.logos[s.id] ? h('img', { class: 'cont-badge', src: state.logos[s.id], alt: s.name }) : null,
    h('span', { class: 'cont-text' },
      h('span', { class: 'cont-title' }, it.title || s.name),
      h('span', { class: 'cont-sub' }, [it.subtitle, s.name].filter(Boolean).join(' · '))),
    pct != null ? h('span', { class: 'cont-bar' }, h('i', { style: { width: `${Math.max(3, pct)}%` } })) : null),
    h('button', {
      class: 'cont-x',
      title: t('Remove from “Continue watching”'),
      'aria-label': t('Remove from list'),
      onclick: async () => renderCont(await wmv.cont.remove(it.key)),
    }, '✕'),
  );
}

function renderCont(list) {
  if (list) state.cont = list;
  const focusedKey = document.activeElement?.closest?.('.cont')?.dataset.key;
  const cards = state.cont.map(contCard).filter(Boolean);
  $('#cont-row').replaceChildren(...cards);
  $('#cont-row').hidden = $('#cont-h').hidden = !cards.length;
  if (focusedKey) $(`.cont[data-key="${CSS.escape(focusedKey)}"] .cont-main`)?.focus({ preventScroll: true });
}

// Rząd bez paska przewijania: kółko myszy przewija w bok, wygaszenie przy krawędzi znika na końcu.
function initContRow() {
  const row = $('#cont-row');
  const edge = () => row.classList.toggle('at-end', row.scrollLeft + row.clientWidth >= row.scrollWidth - 4);
  row.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || row.scrollWidth <= row.clientWidth) return;
    e.preventDefault();
    row.scrollBy({ left: e.deltaY * 1.5, behavior: 'smooth' });
  }, { passive: false });
  row.addEventListener('scroll', edge, { passive: true });
  new ResizeObserver(edge).observe(row);
  new MutationObserver(edge).observe(row, { childList: true });
}

async function renderContSettings(st) {
  const c = { history: true, accounts: {}, profiles: {}, ...(state.settings.continueWatching || {}) };
  $('#cont-history').checked = c.history !== false;
  $('#cont-per-service').value = String(state.settings.continuePerService || 3);
  st = st || (await wmv.cont.status());
  const save = (accounts) => saveSettings({ continueWatching: { ...c, accounts } });
  $('#cont-accounts').replaceChildren(
    ...st.importers.map((imp) => {
      const s = svc(imp.id);
      const on = c.accounts?.[imp.id] !== false;
      const note = !on ? t('off') : imp.error ? t(imp.error) : imp.count != null ? tn(imp.count, '{n} item', '{n} items') : '';
      // Serwisy z profilami (Netflix): lista należy do profilu – wybierz swój.
      const profile = imp.profiles?.length && on
        ? h('select', {
            title: t('Profile to take the list from'),
            onchange: (e) => saveSettings({ continueWatching: { ...c, profiles: { ...c.profiles, [imp.id]: e.target.value || undefined } } }),
          },
          h('option', { value: '' }, t('Profile…')),
          ...imp.profiles.map((p) => h('option', { value: p, selected: p === imp.profile }, p)))
        : null;
      return h('label', { class: 'check', style: { '--c': s.color }, title: imp.error ? t(imp.error) : '' },
        h('input', { type: 'checkbox', checked: on, onchange: (e) => save({ ...(c.accounts || {}), [imp.id]: e.target.checked }) }),
        s.name, profile, note ? h('small', { class: 'muted' }, note) : null);
    }),
  );
  enhanceSelects();
  $('#cont-status').textContent = st.running ? t('Fetching from accounts…') : '';
}

async function openService(id, query, url) {
  const res = await wmv.svc.open(id, query, url);
  if (res.needsUrl) {
    toast(t('{name}: enter your server address first.', { name: svc(id).name }), 5000);
    state.settingsTab = 'konta';
    showScreen('settings');
    setTimeout(() => $(`#url-${id}`)?.focus(), 50);
    return;
  }
  if (res.copied) toast(t('{name}: title “{query}” copied – paste it into the service’s search (Ctrl+V).', { name: svc(id).name, query }), 6000);
}

// ---------- wyszukiwarka ----------

const KIND_LABEL = {
  flatrate: 'Subscription', free: 'Free', ads: 'With ads', rent: 'Rent', buy: 'Buy', cinema: 'In cinemas',
};

function providerChip(p, item) {
  const s = p.serviceId && svc(p.serviceId);
  const icon = p.icon && state.settings.logoSource !== 'off' ? h('img', { class: 'chip-icon', src: p.icon, alt: '' }) : null;
  const label = [s ? s.name : p.name, p.quality ? h('small', {}, p.quality) : null];
  if (!s) {
    // Serwis spoza naszej listy (np. Rakuten, kino) – otwieramy w zwykłej przeglądarce.
    return h('button', {
      class: 'chip other',
      title: p.url ? t('{name}: open in browser', { name: p.name }) : p.name,
      disabled: !p.url,
      onclick: () => wmv.openExternal(p.url),
    }, icon, label);
  }
  return h(
    'button',
    {
      class: 'chip' + (isMine(s.id) ? ' mine' : ''),
      style: { '--c': s.color },
      title: p.url ? t('Open “{title}” in {name}', { title: item.title, name: s.name }) : t('Open {name} and search for “{title}”', { title: item.title, name: s.name }),
      onclick: () => openService(s.id, item.title, p.url),
    },
    icon,
    label,
  );
}

// ---------- biblioteka Plex/Jellyfin (desktop/src/main/library.js; porównanie tytułów jak tam) ----------

function normTitle(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'l')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^(the|a|an) /, '')
    .trim();
}

function sameTitle(lib, item) {
  const t = normTitle(lib.title);
  if (!t || (t !== normTitle(item.title) && t !== normTitle(item.originalTitle) && normTitle(lib.originalTitle) !== normTitle(item.originalTitle || item.title))) return false;
  if (lib.type && item.type && lib.type !== item.type) return false;
  const a = Number(lib.year);
  const b = Number(item.year);
  return !a || !b || Math.abs(a - b) <= 1;
}

const LIB_IDS = ['jellyfin', 'plex'];
const hasLibrary = () => LIB_IDS.some((id) => {
  const v = state.settings?.serviceUrls?.[id];
  return typeof v === 'string' ? !!v.trim() : !!(v && (v.local || v.remote));
});
const libraryOn = () => hasLibrary() && state.settings?.searchLibrary !== false;

function updateLibSwitch() {
  $('#lib-switch').hidden = !hasLibrary();
  $('#search-lib').checked = libraryOn();
}

function libChip(x, title) {
  const s = svc(x.serviceId);
  return h('button', {
    class: 'chip mine',
    style: { '--c': s?.color || '#7B5BD6' },
    title: t('Open “{title}” in {name}', { title, name: s?.name || x.serviceId }),
    onclick: () => openService(x.serviceId, title, x.url),
  }, state.logos[x.serviceId] ? h('img', { class: 'chip-icon', src: state.logos[x.serviceId], alt: '' }) : null, s?.name || x.serviceId);
}

function libGroup(list, title) {
  return h('div', { class: 'pgroup lib' },
    h('span', { class: 'plabel' }, t('Your server')),
    h('div', { class: 'pchips' }, ...list.map((x) => libChip(x, title))));
}

// Pozycja tylko z biblioteki (nie ma jej w JustWatch, np. własne nagrania).
function libCard(x) {
  return h('article', { class: 'result lib-only', tabindex: '-1', 'data-focus': '' },
    x.poster ? h('img', { class: 'poster', src: x.poster, alt: '' }) : h('div', { class: 'poster none' }, '🎬'),
    h('div', { class: 'rbody' },
      h('h3', {}, x.title, x.year ? h('span', { class: 'year' }, ` (${x.year})`) : null),
      h('div', { class: 'meta' }, x.type === 'tv' ? t('Series') : t('Movie')),
      libGroup([x], x.title)));
}

function resultCard(item, lib = []) {
  const groups = Object.keys(KIND_LABEL)
    .filter((k) => item.providers[k].length)
    .map((k) => h('div', { class: 'pgroup' },
      h('span', { class: 'plabel' }, t(KIND_LABEL[k])),
      h('div', { class: 'pchips' }, ...item.providers[k].map((p) => providerChip(p, item)))));
  return h(
    'article',
    // Tryb TV: pilot chodzi po całych kartach (spatial-nav.js), OK odsłania pastylki serwisów.
    { class: 'result', tabindex: '-1', 'data-focus': '' },
    item.poster ? h('img', { class: 'poster', src: item.poster, alt: '', loading: 'lazy' }) : h('div', { class: 'poster none' }, '🎬'),
    h(
      'div',
      { class: 'rbody' },
      h('div', { class: 'rhead' },
        h('h3', {}, item.title, item.year ? h('span', { class: 'year' }, ` (${item.year})`) : null,
          h('span', { class: 'card-hint pick' }, t('OK – choose a service')),
          h('span', { class: 'card-hint back' }, t('Back – return to the list'))),
        imdbBadge(item),
      ),
      h('div', { class: 'meta' }, item.type === 'tv' ? t('Series') : t('Movie'), item.originalTitle && item.originalTitle !== item.title ? ` · ${item.originalTitle}` : ''),
      lib.length ? libGroup(lib, item.title) : null,
      groups.length ? groups : lib.length ? null : h('div', { class: 'muted' }, t('Not on VOD services in the chosen region.')),
      h('p', { class: 'overview' }, item.overview || (item.overviewForeign ? t('No description in the chosen language.') : '')),
      item.link ? h('a', { class: 'jwlink', href: item.link, 'data-ext': true }, t('Details on JustWatch')) : null,
    ),
  );
}

function availableOnMine(item) {
  return ['flatrate', 'free', 'ads'].some((k) => item.providers[k].some((p) => p.serviceId && isMine(p.serviceId)));
}

function renderResults() {
  const onlyMine = $('#only-mine').checked;
  const lib = state.lib?.items || [];
  const used = new Set();
  const all = state.lastResults.map((item) => {
    const mine = lib.filter((x) => sameTitle(x, item));
    mine.forEach((x) => used.add(x));
    return { item, lib: mine };
  });
  let rows = all;
  if (onlyMine) rows = rows.filter((r) => r.lib.length || availableOnMine(r.item));
  // Najpierw to, co masz na swoim serwerze; reszta w kolejności JustWatch.
  rows = [...rows.filter((r) => r.lib.length), ...rows.filter((r) => !r.lib.length)];
  const libOnly = lib.filter((x) => !used.has(x));
  $('#results').replaceChildren(...libOnly.map(libCard), ...rows.map((r) => resultCard(r.item, r.lib)));
  if (state.lastQuery) {
    const hidden = all.length - rows.length;
    const notes = (state.lib?.errors || []).map((e) => {
      const name = svc(e.serviceId)?.name || e.serviceId;
      return e.error === 'signed_out' ? t('{name}: sign in once on its tile to search your library', { name }) : t('{name}: server not responding', { name });
    });
    const n = rows.length + libOnly.length;
    $('#search-status').textContent =
      `“${state.lastQuery}”: ${tn(n, '{n} result', '{n} results')}` +
      (hidden ? t(' (hidden: {n} – not in a subscription on your platforms)', { n: hidden }) : '') +
      (lib.length ? t(' · on your server: {n}', { n: lib.length }) : '') +
      (notes.length ? ` · ${notes.join(' · ')}` : '');
  }
}

async function runSearch(q) {
  q = q.trim();
  if (!q) return;
  state.lastQuery = q;
  showScreen('search');
  $('#screen-search').classList.remove('empty');
  for (const id of ['#q', '#hero-q', '#search-q']) $(id).value = q;
  $('#search-status').textContent = t('Searching for “{q}”…', { q });
  $('#results').replaceChildren();
  const seq = ++state.searchSeq;
  state.lib = null;
  // Biblioteka równolegle z JustWatch: wyniki serwisów pokazujemy od razu, serwer dokłada swoje, gdy odpowie.
  const libP = libraryOn() ? wmv.searchLibrary(q) : null;
  const res = await wmv.search(q);
  if (seq !== state.searchSeq) return;
  if (res.error) {
    state.lastResults = [];
    $('#search-status').textContent = t(res.error);
    toast(t(res.error));
  } else {
    state.lastResults = res.items;
    renderResults();
    // Tryb TV: po wyszukaniu pilot od razu na pierwszej karcie, nie w polu tekstowym.
    if (document.body.classList.contains('tv') && document.activeElement?.closest?.('#screen-search .search-top, #topbar, #screen-start')) $('#results .result')?.focus();
  }
  if (!libP) return;
  const lib = await libP;
  if (seq !== state.searchSeq) return;
  state.lib = lib;
  if (!res.error || lib.items.length) renderResults();
}

async function toggleLibrary() {
  await saveSettings({ searchLibrary: $('#search-lib').checked });
  if (!state.lastQuery) return;
  if (!libraryOn()) {
    state.lib = null;
    renderResults();
    return;
  }
  const seq = state.searchSeq;
  const lib = await wmv.searchLibrary(state.lastQuery);
  if (seq !== state.searchSeq) return;
  state.lib = lib;
  renderResults();
}

// ---------- oceny IMDb i siatka odcinków serialu ----------

const EP_TIERS = [
  { id: 'awesome', min: 9.0, label: () => t('Awesome') },
  { id: 'great', min: 8.0, label: () => t('Great') },
  { id: 'good', min: 7.0, label: () => t('Good') },
  { id: 'regular', min: 6.0, label: () => t('Regular') },
  { id: 'bad', min: 5.0, label: () => t('Bad') },
  { id: 'garbage', min: 0, label: () => t('Garbage') },
];

function epTier(r) {
  if (r == null || Number.isNaN(Number(r))) return 'none';
  const v = Number(r);
  for (const tier of EP_TIERS) if (v >= tier.min) return tier.id;
  return 'garbage';
}

function fmtScore(r) {
  if (r == null || Number.isNaN(Number(r))) return '—';
  const v = Number(r);
  return Math.abs(v - 10) < 0.05 ? '10' : v.toFixed(1);
}

function fmtVotes(n) {
  if (!n || n <= 0) return '';
  return Number(n).toLocaleString(state.settings?.language || undefined);
}

function imdbBadge(item) {
  const hasScore = Number(item.imdb) > 0;
  const clickable = item.type === 'tv' && !!item.imdbId;
  if (!hasScore && !clickable) return null;
  const attrs = clickable
    ? {
      type: 'button',
      class: 'imdb-badge clickable',
      title: t('Episode ratings'),
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); openEpisodesDialog(item); },
    }
    : { class: 'imdb-badge' };
  return h(
    clickable ? 'button' : 'span',
    attrs,
    h('span', { class: 'imdb-top' }, h('span', { class: 'imdb-star' }, '★'), h('span', { class: 'imdb-val' }, hasScore ? fmtScore(item.imdb) : '—')),
    h('span', { class: 'imdb-sub' }, clickable ? `${t('Episodes')} ▸` : 'IMDb'),
  );
}

let epSeq = 0;
async function openEpisodesDialog(item) {
  const seq = ++epSeq;
  state.epReturn = document.activeElement;
  const box = $('#ep-body');
  box.replaceChildren(h('div', { class: 'ep-state' }, t('Loading episode ratings…')));
  $('#ep-dlg').hidden = false;
  $('#ep-close').focus();
  const res = await wmv.episodes(item.imdbId, item.id);
  if (seq !== epSeq || $('#ep-dlg').hidden) return;
  if (res.error) {
    box.replaceChildren(h('div', { class: 'ep-state err' }, res.error));
    return;
  }
  renderEpisodesDialog(item, res.data);
}

function closeEpisodesDialog() {
  epSeq++;
  $('#ep-dlg').hidden = true;
  const ret = state.epReturn;
  state.epReturn = null;
  if (ret && ret.isConnected) {
    const card = ret.closest?.('.result');
    if (card && ret !== card) card.classList.add('open');
    ret.focus();
  }
}

function renderEpisodesDialog(item, data) {
  const box = $('#ep-body');
  const seasons = (data?.seasons || []).filter((s) => s.episodes?.length);
  const srcName = data?.source === 'tvmaze' ? 'TVMaze' : 'IMDb';
  const sideChildren = [
    h('div', { class: 'ep-side-head' },
      item.poster ? h('img', { class: 'ep-poster', src: item.poster, alt: '' }) : h('div', { class: 'ep-poster none' }, '🎬'),
      h('div', { class: 'ep-side-title' },
        h('h2', {}, item.title),
        item.year ? h('div', { class: 'muted small-note' }, item.year) : null,
        Number(item.imdb) > 0
          ? h('div', { class: 'ep-overall' },
            h('span', { class: 'imdb-star' }, '★'),
            h('strong', {}, fmtScore(item.imdb)),
            h('span', { class: 'muted' }, item.imdbVotes ? ` (${fmtVotes(item.imdbVotes)})` : ' IMDb'))
          : null,
        h('div', { class: 'muted ep-src' }, t('Ratings: {source}', { source: srcName })),
      ),
    ),
  ];

  const rated = [];
  for (const s of seasons) {
    for (const e of s.episodes) if (e.rating != null) rated.push({ season: s.season, ...e });
  }
  if (rated.length >= 2) {
    const byHigh = [...rated].sort((a, b) => b.rating - a.rating || b.votes - a.votes).slice(0, 3);
    const byLow = [...rated].sort((a, b) => a.rating - b.rating || b.votes - a.votes).slice(0, 3);
    const makeRank = (heading, list) => h('div', { class: 'ep-rank' },
      h('div', { class: 'ep-rank-h' }, heading),
      ...list.map((e) => h('div', { class: 'ep-rank-row' },
        h('span', { class: `ep-rank-score ep-c-${epTier(e.rating)}` }, fmtScore(e.rating)),
        h('span', { class: 'ep-rank-name' }, `S${e.season}E${e.episode}${e.title ? ` ${e.title}` : ''}`),
      )));
    sideChildren.push(makeRank(t('Highest rated'), byHigh), makeRank(t('Lowest rated'), byLow));
  }

  const legend = h('div', { class: 'ep-legend' }, ...EP_TIERS.map((tier) =>
    h('span', { class: 'ep-leg-item' }, h('i', { class: `ep-dot ep-c-${tier.id}` }), h('span', {}, tier.label())),
  ));

  if (!seasons.length) {
    box.replaceChildren(
      h('aside', { class: 'ep-side' }, ...sideChildren),
      h('div', { class: 'ep-main' }, legend, h('div', { class: 'ep-state muted' }, t('No episode ratings available for this series.'))),
    );
    return;
  }

  const detail = h('div', { class: 'ep-detail muted' }, t('Select an episode to see details.'));
  // Przy ciągłej numeracji między sezonami (np. One Piece, Klan) układamy wiersze po pozycji w sezonie,
  // zamiast tworzyć tysiące pustych wierszy do maksymalnego numeru odcinka.
  const maxEp = Math.max(...seasons.map((s) => Math.max(...s.episodes.map((e) => e.episode))));
  const maxLen = Math.max(...seasons.map((s) => s.episodes.length));
  const continuous = seasons.some((s) => s.episodes[0].episode > 20) || (maxEp > 60 && maxEp > maxLen * 2);
  const totalRows = continuous ? maxLen : maxEp;
  const byMap = continuous ? null : seasons.map((s) => new Map(s.episodes.map((e) => [e.episode, e])));
  const PAGE = 100;
  const pages = Math.ceil(totalRows / PAGE);
  let page = 0;

  const gridWrap = h('div', { class: 'ep-grid-wrap' });
  let activeCell = null;
  const showDetail = (sNum, ep, cell) => {
    if (activeCell) activeCell.classList.remove('active');
    activeCell = cell;
    if (cell) cell.classList.add('active');
    detail.classList.remove('muted');
    detail.textContent = `S${sNum}E${ep.episode}${ep.title ? ` · ${ep.title}` : ''}${ep.rating != null ? ` · ★ ${fmtScore(ep.rating)}` : ''}${ep.votes ? ` (${t('{n} votes', { n: fmtVotes(ep.votes) })})` : ''}`;
  };

  const renderPage = () => {
    const from = page * PAGE;
    const to = Math.min(totalRows, from + PAGE);
    activeCell = null;
    const rows = [];
    for (let r = from; r < to; r++) {
      const cells = [h('th', { class: 'ep-eh' }, continuous ? `#${r + 1}` : `E${r + 1}`)];
      for (let si = 0; si < seasons.length; si++) {
        const ep = continuous ? seasons[si].episodes[r] : byMap[si].get(r + 1);
        if (ep) {
          const sNum = seasons[si].season;
          const btn = h('button', {
            type: 'button',
            class: `ep-cell ep-c-${epTier(ep.rating)}`,
            title: `S${sNum}E${ep.episode}${ep.title ? ` · ${ep.title}` : ''}${ep.rating != null ? ` (${fmtScore(ep.rating)})` : ''}`,
          }, fmtScore(ep.rating));
          btn.addEventListener('click', () => showDetail(sNum, ep, btn));
          btn.addEventListener('mouseenter', () => showDetail(sNum, ep, btn));
          btn.addEventListener('focus', () => showDetail(sNum, ep, btn));
          cells.push(h('td', {}, btn));
        } else {
          cells.push(h('td', {}));
        }
      }
      rows.push(h('tr', {}, ...cells));
    }
    const table = h('table', { class: 'ep-table' },
      h('thead', {}, h('tr', {}, h('th', { class: 'ep-corner' }), ...seasons.map((s) => h('th', { class: 'ep-sh' }, `S${s.season}`)))),
      h('tbody', {}, ...rows),
    );
    gridWrap.replaceChildren(table);
    gridWrap.scrollTop = 0;
  };

  let pager = null;
  if (pages > 1) {
    const prefix = continuous ? '#' : 'E';
    const btns = [];
    for (let p = 0; p < pages; p++) {
      const a = p * PAGE + 1;
      const b = Math.min(totalRows, (p + 1) * PAGE);
      const btn = h('button', {
        type: 'button',
        class: 'ghost' + (p === 0 ? ' on' : ''),
        onclick: () => {
          page = p;
          for (let k = 0; k < btns.length; k++) btns[k].classList.toggle('on', k === p);
          renderPage();
        },
      }, `${prefix}${a}–${b}`);
      btns.push(btn);
    }
    pager = h('div', { class: 'ep-pages' }, ...btns);
  }
  renderPage();

  box.replaceChildren(
    h('aside', { class: 'ep-side' }, ...sideChildren),
    h('div', { class: 'ep-main' }, legend, detail, pager, gridWrap),
  );
  if (document.body.classList.contains('tv')) box.querySelector('.ep-cell')?.focus();
}

// ---------- wybór z listy (zamiast <select>) ----------
// Natywna lista w trybie TV przechwytuje strzałki i nie da się z niej wyjść. Zamiast niej przycisk,
// który otwiera okno z opcjami – strzałki/pad poruszają się wtedy tylko po tym oknie.

function enhanceSelects() {
  for (const sel of $$('select:not([data-picker])')) {
    sel.dataset.picker = '1';
    sel.hidden = true;
    sel._btn = h('button', { type: 'button', class: 'picker-btn', onclick: () => openPicker(sel) });
    sel.after(sel._btn);
  }
  syncPickers();
}

function syncPickers() {
  for (const sel of $$('select[data-picker]')) {
    sel._btn.disabled = sel.disabled;
    sel._btn.replaceChildren(h('span', {}, sel.selectedOptions[0]?.text || '—'), h('span', { class: 'chev' }, '▾'));
  }
}

function openPicker(sel) {
  const title = sel.closest('label')?.firstChild?.textContent?.trim() || t('Choose');
  $('#picker-title').textContent = title;
  $('#picker-list').replaceChildren(
    ...[...sel.options].map((o) =>
      h('button', {
        class: 'picker-opt' + (o.value === sel.value ? ' sel' : ''),
        'data-focus': true,
        onclick: () => {
          closePicker(sel);
          if (sel.value !== o.value) {
            sel.value = o.value;
            sel.dispatchEvent(new Event('change'));
          }
          syncPickers();
        },
      }, h('span', {}, o.text), o.value === sel.value ? h('span', { class: 'tick' }, '✓') : null)),
  );
  state.picker = sel;
  $('#picker').hidden = false;
  ($('#picker .sel') || $('#picker-list button'))?.focus();
}

function closePicker(sel = state.picker) {
  $('#picker').hidden = true;
  state.picker = null;
  sel?._btn?.focus();
}

// ---------- ustawienia ----------

function showSettingsTab(tab) {
  state.settingsTab = tab;
  for (const c of $$('#screen-settings .card')) c.hidden = c.dataset.tab !== tab;
  for (const b of $$('#settings-tabs button')) b.classList.toggle('active', b.dataset.tab === tab);
}

async function saveSettings(patch) {
  state.settings = await wmv.settings.update(patch);
  updateLibSwitch();
  renderStart();
}

function renderSettings() {
  const s = state.settings;
  $('#pause-on-leave').checked = s.pauseOnLeave;
  $('#remote-overlay').checked = s.remoteOverlay !== false;
  $('#logo-source').value = s.logoSource;
  $('#logo-custom').value = s.logoCustom;
  // Pole własnego źródła i „Zapisz” mają sens tylko przy własnym źródle.
  $('#logo-custom').hidden = $('#logo-save').hidden = s.logoSource !== 'custom';
  $('#logo-ids').textContent = state.services.map((x) => x.id).join(', ');
  $('#region').value = s.region;
  $('#language').value = s.language;
  $('#ui-language').value = s.uiLanguage || 'system';
  syncPickers();
  $('#platform-checks').replaceChildren(
    ...state.services.filter((x) => !x.custom).map((x) =>
      h('label', { class: 'check', style: { '--c': x.color } },
        h('input', {
          type: 'checkbox',
          checked: isMine(x.id),
          onchange: (e) => {
            const set = new Set(state.settings.myPlatforms);
            e.target.checked ? set.add(x.id) : set.delete(x.id);
            // kolejność jak w services.json
            saveSettings({ myPlatforms: state.services.map((y) => y.id).filter((id) => set.has(id)) });
          },
        }),
        x.name),
    ),
  );
  $('#adblock-checks').replaceChildren(
    ...[...state.services].sort((a, b) => a.drm - b.drm).map((x) =>
      h('label', { class: 'check', style: { '--c': x.color } },
        h('input', {
          type: 'checkbox',
          checked: !!s.adblock[x.id],
          onchange: async (e) => renderAdblock(await wmv.adblock.set(x.id, e.target.checked)),
        }),
        x.name, x.drm ? h('small', { class: 'muted' }, ' (DRM)') : null),
    ),
  );
  renderAdblock();
  renderExtensions();
  renderServers();
  renderSites();
  $('#svc-data').replaceChildren(
    ...state.services.map((x) =>
      h('div', { class: 'check' }, x.name,
        h('button', {
          class: 'ghost small',
          onclick: async () => {
            await wmv.svc.clear(x.id);
            toast(t('{name}: data cleared.', { name: x.name }));
          },
        }, t('Clear'))),
    ),
  );
  $('#sync-on').checked = s.sync.enabled;
  renderSync();
  renderCloud();
  renderContSettings();
  wmv.info().then((i) => {
    const wv = i.widevine.status === 'ready' ? t('ready') : i.widevine.status === 'pending' ? t('downloading…') : t('error: {msg}', { msg: i.widevine.message });
    $('#about').textContent = `WatchMeVod ${i.version} · Electron ${i.electron} (castLabs) · Chromium ${i.chrome} · Widevine: ${wv} · ${t('license GPL-3.0')}`;
  });
}

// Plex i Jellyfin: adres w domu i poza domem, automatyczne przełączanie.
function renderServers() {
  const urls = state.settings.serviceUrls || {};
  $('#server-urls').replaceChildren(
    ...state.services.filter((x) => x.server).map((x) => {
      const v = typeof urls[x.id] === 'string' ? { local: urls[x.id] } : urls[x.id] || {};
      const status = h('p', { class: 'server-status', id: `srv-status-${x.id}` });
      const field = (kind, label, hint) => h('label', { class: 'grow' }, label,
        h('input', { id: kind === 'local' ? `url-${x.id}` : `url-${x.id}-remote`, type: 'text', spellcheck: 'false', placeholder: hint, value: v[kind] || '' }));
      return h('div', { class: 'server', style: { '--c': x.color } },
        h('h4', {}, x.name),
        h('div', { class: 'row' },
          field('local', t('At home (local network)'), x.server.localHint),
          field('remote', t('Away from home (public address)'), x.server.remoteHint)),
        h('div', { class: 'row', style: { 'margin-top': '10px' } },
          h('button', {
            onclick: async () => {
              const r = await wmv.svc.setUrl(x.id, $(`#url-${x.id}`).value, $(`#url-${x.id}-remote`).value);
              if (r.error) return toast(r.error, 5000);
              $(`#url-${x.id}`).value = r.local;
              $(`#url-${x.id}-remote`).value = r.remote;
              toast(t('{name}: saved.', { name: x.name }));
              checkServer(x);
              loadLogos();
            },
          }, t('Save')),
          h('button', { class: 'ghost', onclick: () => checkServer(x) }, t('Check connection'))),
        x.needsUrl ? null : h('p', { class: 'muted small-note' }, t('Without addresses, {name} opens through {host} (sign in with your {name} account).', { name: x.name, host: new URL(x.home).host })),
        status);
    }),
  );
  for (const x of state.services.filter((y) => y.server)) checkServer(x, true);
}

async function checkServer(x, quiet = false) {
  const box = $(`#srv-status-${x.id}`);
  if (!box) return;
  if (!quiet) box.textContent = t('Checking…');
  const st = await wmv.svc.serverStatus(x.id);
  if (!st || (!st.local && !st.remote)) {
    box.textContent = x.needsUrl ? t('No address given.') : '';
    return;
  }
  const part = (label, r) => (r ? [`${label}: `, h('span', { class: r.ok ? 'ok' : 'bad' }, r.ok ? t('answers') : t('no connection')), ' · '] : []);
  const using = { local: t('home address'), remote: t('public address') }[st.using] || '—';
  box.replaceChildren(...part(t('At home'), st.local), ...part(t('Away'), st.remote), t('WatchMeVod will now use: '), h('b', {}, using));
}

async function renderAdblock(st) {
  st = st || (await wmv.adblock.status());
  const when = st.updatedAt ? new Date(st.updatedAt).toLocaleString(I18n.locale()) : '—';
  const label = { idle: t('not used'), loading: t('downloading lists…'), ready: t('lists from {when}', { when }), error: t('error') }[st.status];
  $('#adblock-status').textContent = t('Filters: {label}', { label }) + (st.error ? ` (${st.error})` : '') +
    (st.active?.length ? t(' · active in: {list}', { list: st.active.map((id) => svc(id)?.name || id).join(', ') }) : '');
}

async function renderExtensions(list) {
  const box = $('#ext-list');
  try {
    list = list || (await wmv.ext.list());
  } catch (e) {
    box.replaceChildren(h('li', { class: 'muted' }, t('Extensions unavailable: {msg}', { msg: e.message })));
    return;
  }
  box.replaceChildren(
    ...(list.length
      ? list.map((x) =>
          h('li', {},
            x.icon ? h('img', { src: x.icon, alt: '' }) : null,
            h('span', {}, x.name, h('small', { class: 'muted' }, ` ${x.version}`)),
            x.hasPopup ? h('button', { class: 'small', onclick: () => openExtPage(x, 'popup') }, t('Open')) : null,
            x.hasOptions ? h('button', { class: 'ghost small', onclick: () => openExtPage(x, 'options') }, t('Settings')) : null,
            h('button', {
              class: 'ghost small',
              onclick: async () => {
                renderExtensions(await wmv.ext.remove(x.id));
                toast(t('Removed: {name}', { name: x.name }));
              },
            }, t('Remove'))))
      : [h('li', { class: 'muted' }, t('No extensions installed.'))]),
  );
}

async function openExtPage(x, kind) {
  const r = await wmv.ext.open(x.id, kind);
  if (r.error) toast(`${x.name}: ${r.error}`);
}

async function renderSync(status) {
  status = status || (await wmv.sync.status());
  const box = $('#sync-info');
  if (!status.running) {
    box.replaceChildren(h('p', { class: 'muted' }, t('Off.')));
    return;
  }
  const addr = status.addresses.map((a) => `${a}:${status.port}`).join(', ') || `port ${status.port}`;
  box.replaceChildren(
    h('p', {}, t('Computer address: '), h('b', {}, addr)),
    status.pairingCode
      ? h('p', {}, t('Pairing code: '), h('b', { class: 'code' }, status.pairingCode), h('span', { class: 'muted' }, t(' (valid for 10 min)')))
      : h('p', { class: 'muted' }, t('No active code.')),
    h('button', { class: 'ghost small', onclick: async () => renderSync(await wmv.sync.pair()) }, t('New pairing code')),
    h('h4', {}, t('Paired devices')),
    status.devices.length
      ? h('ul', {}, ...status.devices.map((d) =>
          h('li', {}, `${d.name} – ${new Date(d.pairedAt).toLocaleString(I18n.locale())} `,
            h('button', { class: 'ghost small', onclick: async () => renderSync(await wmv.sync.remove(d.id)) }, t('Remove')))))
      : h('p', { class: 'muted' }, t('None.')),
  );
}

// ---------- serwer synchronizacji (protokół 2) ----------
const CLOUD_ERRORS = {
  network: 'No connection to the server. The app keeps working with the data on this computer.',
  no_address: 'No server address.',
  bad_address: 'That doesn’t look like a server address (e.g. 192.168.1.20:47800 or https://wmv.yourdomain.com).',
  not_wmv: 'There is no WatchMeVod Sync server at this address.',
  other_server: 'A different WatchMeVod Sync server answers at this address.',
  needs_setup: 'The server has no accounts yet. Open the server panel in a browser and create the admin account.',
  bad_credentials: 'Wrong account name or password.',
  too_many_attempts: 'Too many failed sign-in attempts. Try again in 15 minutes.',
  unauthorized: 'The server signed this computer out (removed in the panel or the account changed). Sign in again.',
  bad_code: 'No such code, or it has expired. Check the code on the TV.',
};
// ---------- aktualizacja AppImage z serwera synchronizacji ----------
const UPDATE_ERRORS = {
  not_logged_in: 'Updates come from your sync server – connect to it first.',
  not_appimage: 'Updates work only in the AppImage version of WatchMeVod.',
  not_writable: 'The folder with the AppImage is read-only – download the new version manually.',
  bad_checksum: 'The downloaded file is damaged (checksum mismatch). Try again.',
  busy: 'Checking…',
};
// „Sprawdź aktualizację” tylko sprawdza; pobranie i instalacja dopiero po kliknięciu „Pobierz i zainstaluj”.
function updateUi() {
  const msg = $('#update-msg');
  const say = (text) => (msg.textContent = text);
  const fail = (e) => say(UPDATE_ERRORS[e] ? t(UPDATE_ERRORS[e]) : cloudErr(e));
  const busy = (on) => {
    $('#update-check').disabled = on;
    $('#update-install').disabled = on;
  };
  return { say, fail, busy };
}
async function checkUpdate() {
  const { say, fail, busy } = updateUi();
  $('#update-install').hidden = true;
  busy(true);
  say(t('Checking…'));
  try {
    const c = await wmv.update.check();
    if (c.error) return fail(c.error);
    if (!c.latest) return say(t('The server has no version of this app yet.'));
    if (!c.newer) return say(t('You have the latest version ({version}).', { version: c.current }));
    say(t('Version {version} is available (you have {current}).', { version: c.latest, current: c.current }));
    $('#update-install').hidden = false;
  } finally {
    busy(false);
  }
}
async function installUpdate() {
  const { say, fail, busy } = updateUi();
  busy(true);
  say(t('Downloading the new version…'));
  try {
    const r = await wmv.update.install();
    if (r.error) return fail(r.error);
    if (r.installed) say(t('Version {version} installed – restarting…', { version: r.latest }));
    else if (r.latest && !r.newer) {
      $('#update-install').hidden = true;
      say(t('You have the latest version ({version}).', { version: r.current }));
    }
  } finally {
    busy(false);
  }
}

const cloudErr = (e) => (CLOUD_ERRORS[e] ? t(CLOUD_ERRORS[e]) : t('Error: {e}', { e }));

async function renderCloud(st) {
  st = st || (await wmv.cloud.status());
  const box = $('#cloud-box');
  if (!box) return;
  const focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : null;
  if (!st.loggedIn) {
    const msg = h('p', { class: 'muted small-note', id: 'cloud-msg' }, st.error ? cloudErr(st.error) : '');
    const login = async () => {
      msg.textContent = t('Connecting…');
      const addr = readAddrFields();
      if (addr == null) return (msg.textContent = t(BAD_ADDR));
      const r = await wmv.cloud.login(addr, $('#cloud-user').value, $('#cloud-pass').value);
      if (r.error) {
        msg.textContent = cloudErr(r.error);
        if (r.error === 'needs_setup') msg.append(' ', h('button', { class: 'ghost small', onclick: () => wmv.cloud.panel(normalizeAddr(readAddrFields() || '')) }, t('Open panel')));
        return;
      }
      $('#cloud-pass').value = '';
      toast(t('Connected to the server as {name}.', { name: r.user?.name }));
      renderCloud(r);
    };
    box.replaceChildren(
      addrFields(st.urls),
      h('div', { class: 'row', style: { 'margin-top': '10px' } },
        h('label', { class: 'grow' }, t('Account name'), h('input', { id: 'cloud-user', type: 'text', spellcheck: 'false', autocomplete: 'username', value: st.user?.name || '' })),
        h('label', { class: 'grow' }, t('Password'), h('input', { id: 'cloud-pass', type: 'password', autocomplete: 'current-password', onkeydown: (e) => e.key === 'Enter' && login() }))),
      h('div', { class: 'row-btns' }, h('button', { onclick: login }, t('Sign in'))),
      msg,
    );
  } else {
    const when = st.lastSync ? new Date(st.lastSync).toLocaleString(I18n.locale()) : t('not yet');
    const linkMsg = h('p', { class: 'muted small-note' });
    const approve = async () => {
      const code = $('#cloud-code').value;
      const c = await wmv.cloud.linkCheck(code);
      if (c.error) return (linkMsg.textContent = cloudErr(c.error));
      if (!confirm(t('Connect the device “{device}” to the account {name}?', { device: c.deviceName, name: st.user.name }))) return;
      const r = await wmv.cloud.linkApprove(code);
      if (r.error) return (linkMsg.textContent = cloudErr(r.error));
      $('#cloud-code').value = '';
      linkMsg.textContent = '';
      toast(t('Connected: {device}', { device: c.deviceName }));
    };
    box.replaceChildren(
      h('p', {}, t('Connected to '), h('b', {}, st.serverName || 'WatchMeVod Sync'), t(' as '), h('b', {}, st.user?.name || '?'), '.'),
      h('p', { class: 'muted small-note' },
        st.syncing ? t('Syncing…') : t('Last sync: {when}', { when }),
        st.usingUrl ? t(' · address: {url}', { url: st.usingUrl }) : ''),
      st.error ? h('p', { class: 'small-note warn' }, cloudErr(st.error)) : '',
      addrFields(st.urls, { 'margin-top': '12px' }),
      h('div', { class: 'row-btns' },
        h('button', { class: 'ghost small', onclick: async () => {
          const addr = readAddrFields();
          if (addr == null) return toast(t(BAD_ADDR), 5000);
          const r = await wmv.cloud.setUrls(addr);
          if (r.error) return toast(cloudErr(r.error), 5000);
          toast(t('Addresses saved.'));
          renderCloud(r);
        } }, t('Save addresses')),
        h('button', { class: 'ghost small', onclick: async () => renderCloud(await wmv.cloud.sync()) }, t('Sync now')),
        h('button', { class: 'ghost small', onclick: () => wmv.cloud.panel() }, t('Open server panel')),
        h('button', { class: 'ghost small', onclick: async () => {
          if (!confirm(t('Sign this computer out of the server? The data stays on the computer.'))) return;
          renderCloud(await wmv.cloud.logout());
        } }, t('Sign out'))),
      h('label', { class: 'switch', style: { 'margin-top': '14px' } },
        h('input', { type: 'checkbox', checked: st.sessions, disabled: !st.canSessions, onchange: async (e) => renderCloud(await wmv.cloud.setSessions(e.target.checked)) }),
        t(' Sync service sign-ins between computers')),
      h('p', { class: 'muted small-note' }, st.canSessions
        ? t('Sign-in cookies are encrypted on the computer with a key from your password – the server can’t read them. A sign-in only goes to a computer that isn’t signed in to that service. The phone and TV open services in their own apps, so you sign in there separately.')
        : t('Unavailable: the encryption key is made when you sign in with your password. Sign out and sign in again.')),
      h('h4', {}, t('Connect a TV')),
      h('p', { class: 'muted small-note' }, t('On the TV: Settings → Sync server → Connect with a code. Enter the code from the screen here.')),
      h('div', { class: 'row', style: { 'margin-top': '8px' } },
        h('input', { id: 'cloud-code', type: 'text', spellcheck: 'false', placeholder: 'ABCD-EFGH', maxlength: '9', onkeydown: (e) => e.key === 'Enter' && approve() }),
        h('button', { class: 'ghost small', onclick: approve }, t('Connect'))),
      linkMsg,
    );
  }
  if (focused && $('#' + focused)) $('#' + focused).focus();
}

// Dwa pola: adres lokalny (w domu) i zewnętrzny (np. domena). Port po dwukropku – np. 192.168.1.20:48000.
// Bez schematu: lokalny dostaje http:// (i domyślny port 47800), zewnętrzny https://.
const BAD_ADDR = 'Fix the server address – for example: 192.168.1.20:47800 or wmv.yourdomain.com.';
const LOCAL_HOST = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)|\.(local|lan)$|^localhost$|^[^.]+$/;

function isLocalAddr(u) {
  try {
    return LOCAL_HOST.test(new URL(u).hostname);
  } catch {
    return false;
  }
}

function addrField(text, external) {
  const t = String(text || '').trim();
  if (!t || /^https?:\/\//i.test(t)) return t;
  return (external ? 'https://' : 'http://') + t;
}

function validAddr(u) {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) && !!x.hostname && (x.pathname === '/' || x.pathname === '') && !x.search && !x.hash;
  } catch {
    return false;
  }
}

function addrFields(urls, style) {
  const local = urls.find(isLocalAddr) || '';
  const external = urls.find((u) => !isLocalAddr(u)) || '';
  const check = (e) => {
    const v = addrField(e.target.value, e.target.id === 'cloud-ext');
    e.target.classList.toggle('bad', !!v && !validAddr(v));
  };
  return h('div', { class: 'row', style: style || {} },
    h('label', { class: 'grow' }, t('Local address (at home)'),
      h('input', { id: 'cloud-local', type: 'text', spellcheck: 'false', placeholder: t('192.168.1.20 (default port 47800)'), value: local.replace(/^http:\/\//, ''), oninput: check })),
    h('label', { class: 'grow' }, t('External address (away from home, optional)'),
      h('input', { id: 'cloud-ext', type: 'text', spellcheck: 'false', placeholder: 'wmv.yourdomain.com', value: external.replace(/^https:\/\//, ''), oninput: check })));
}

// Adresy z obu pól (najpierw lokalny) albo null, gdy któryś jest niepoprawny.
function readAddrFields() {
  const list = [addrField($('#cloud-local').value, false), addrField($('#cloud-ext').value, true)].filter(Boolean);
  if (list.some((u) => !validAddr(u))) return null;
  return list.join(', ');
}

function normalizeAddr(text) {
  let t = String(text || '').split(/[\s,]+/).filter(Boolean)[0] || '';
  if (t && !/^https?:\/\//i.test(t)) t = `http://${t}`;
  if (/^http:\/\/[^/:]+$/i.test(t)) t += ':47800';
  return t;
}

// ---------- pasek serwisu ----------

function renderViews(v) {
  state.views = v;
  const active = v.activeId && svc(v.activeId);
  const tv = document.body.classList.contains('tv');
  $('#svcbar').hidden = !active || tv;
  document.body.classList.toggle('svc-open', !!active);
  if (active) {
    $('#svc-name').textContent = active.name;
    $('#svc-name').style.setProperty('--c', active.color);
    $('#svc-title').textContent = v.loading ? t('Loading…') : v.title || '';
    $('[data-nav-act=back]').disabled = !v.canGoBack;
    $('[data-nav-act=forward]').disabled = !v.canGoForward;
    if (v.activeTab) $('#ext-actions').setAttribute('tab', String(v.activeTab));
    $('#svc-tabs').replaceChildren(
      ...v.open.filter((id) => id !== v.activeId).map((id) =>
        h('button', { class: 'svcbtn mini', style: { '--c': svc(id).color }, title: t('Switch to {name}', { name: svc(id).name }), onclick: () => wmv.svc.show(id) }, svc(id).name)),
    );
  }
  renderNowPlaying(v.media || []);
  if (state.screen === 'start') renderStart();
}

// Pastylki „Teraz odtwarzane”: co i w którym serwisie gra (albo stoi na pauzie) w tle.
function renderNowPlaying(list) {
  const box = $('#now-playing');
  box.hidden = !list.length;
  box.replaceChildren(
    ...list.map((m) => {
      const s = svc(m.id);
      return h('div', { class: 'pill' + (m.playing ? ' playing' : ''), style: { '--c': s.color } },
        h('button', {
          class: 'pill-main',
          'data-focus': true,
          title: t('Back to: {name}', { name: s.name }),
          onclick: () => wmv.svc.show(m.id),
        },
        state.logos[s.id] ? h('img', { src: state.logos[s.id], alt: '' }) : h('span', { class: 'pill-dot' }),
        h('span', { class: 'pill-text' },
          h('b', {}, s.name),
          h('span', {}, m.title ? ` · ${m.title}` : ''),
          m.artist ? h('small', {}, ` · ${m.artist}`) : null),
        h('span', { class: 'pill-state' }, m.playing ? t('playing') : t('paused'))),
        h('button', {
          class: 'pill-ctl',
          title: m.playing ? t('Pause') : t('Resume'),
          onclick: () => wmv.svc.media(m.id, 'toggle'),
        }, m.playing ? '⏸' : '▶'),
        h('button', { class: 'pill-ctl', title: t('Close service'), onclick: () => wmv.svc.close(m.id) }, '✕'),
      );
    }),
  );
}

function applyMode(mode) {
  document.body.classList.toggle('tv', mode === 'tv');
  $('#mode-toggle').textContent = mode === 'tv' ? t('🖥 Desktop mode') : t('📺 TV mode');
  renderViews(state.views);
  if (mode === 'tv') setTimeout(() => window.SpatialNav.focusFirst(), 50);
}

// ---------- start ----------

// ---------- Na wieczór (losowanie z moich platform; zasady w shared/tonight.js) ----------

const tonightState = {
  opts: null,
  mode: 'random',
  filter: { type: 'MOVIE', genres: [], years: 'any', length: 'any', subscriptionOnly: true },
  picked: [null, null],
  deck: [],
  index: 0,
  loading: false,
  error: '',
  seq: 0,
};

// list: [kod, angielska nazwa] – tłumaczymy tutaj (nazwy z shared/tonight.js).
const tr = (list) => list.map(([k, name]) => [k, t(name)]);

function tonightGroup(label, list, isOn, onPick) {
  return h('div', { class: 'tn-group' },
    h('span', { class: 'plabel' }, label),
    h('div', { class: 'tn-chips' }, ...list.map(([k, name]) => h('button', {
      class: 'tn-chip' + (isOn(k) ? ' on' : ''),
      'data-k': `${label}:${k}`,
      'aria-pressed': isOn(k) ? 'true' : 'false',
      onclick: () => { onPick(k); renderTonight(); },
    }, name))));
}

function tonightPairField(i) {
  const pickedT = tonightState.picked[i];
  const box = h('div', { class: 'tn-field' });
  if (pickedT) {
    box.append(h('div', { class: 'tn-picked' },
      pickedT.poster ? h('img', { src: pickedT.poster, alt: '' }) : null,
      h('span', {}, pickedT.title, pickedT.year ? h('small', {}, ` (${pickedT.year})`) : null),
      h('button', { class: 'ghost small', onclick: () => { tonightState.picked[i] = null; renderTonight(); setTimeout(() => $(`#tn-q${i}`)?.focus(), 0); } }, t('Change'))));
    return box;
  }
  const list = h('div', { class: 'tn-suggest' });
  let timer;
  let seq = 0;
  const input = h('input', {
    id: `tn-q${i}`,
    type: 'search',
    placeholder: i === 0 ? t('First title (e.g. what you like)') : t('Second title (what the other person likes)'),
    oninput: (e) => {
      clearTimeout(timer);
      const q = e.target.value.trim();
      if (q.length < 2) { list.replaceChildren(); return; }
      timer = setTimeout(async () => {
        const my = ++seq;
        const res = await wmv.search(q);
        if (my !== seq) return;
        list.replaceChildren(...(res.items || []).slice(0, 6).map((it) => h('button', {
          class: 'tn-sugg',
          onclick: () => {
            tonightState.picked[i] = it;
            renderTonight();
            setTimeout(() => (i === 0 && !tonightState.picked[1] ? $('#tn-q1') : $('#tn-go'))?.focus(), 0);
          },
        }, it.poster ? h('img', { src: it.poster, alt: '' }) : h('span', { class: 'tn-noimg' }, '🎬'),
        h('span', {}, it.title, it.year ? h('small', {}, ` (${it.year})`) : null,
          h('small', { class: 'muted' }, ' · ', it.type === 'tv' ? t('Series') : t('Movie'))))));
      }, 350);
    },
  });
  box.append(input, list);
  return box;
}

function tonightCard(c, i) {
  const it = c.title;
  const s = c.offer?.serviceId && svc(c.offer.serviceId);
  const meta = [it.year, it.type === 'tv' ? t('Series') : t('Movie'), it.runtime ? t('{n} min', { n: it.runtime }) : null,
    ...(it.genres || []).slice(0, 3).map((g) => {
      const name = tonightState.opts?.genres.find(([k]) => k === g)?.[1];
      return name ? t(name) : null;
    })].filter(Boolean).join(' · ');
  const open = () => s && openService(s.id, it.title, c.offer.url);
  const isTop = i === tonightState.index;
  const hasEpisodes = it.type === 'tv' && !!it.imdbId;
  const badge = imdbBadge(it);
  let cardEl;
  if (badge && hasEpisodes && isTop) {
    badge.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        cardEl?.focus();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const to = tonightState.index + (e.key === 'ArrowRight' ? 1 : -1);
        if (to >= 0 && to < tonightState.deck.length) {
          e.preventDefault();
          e.stopPropagation();
          tonightGo(to);
        }
      }
    });
  }
  const tvHint = hasEpisodes ? t('OK – watch · ↑ episodes · ← →') : t('OK – watch · ← → other cards');
  cardEl = h('article', {
    class: 'tn-card' + (isTop ? ' top' : ''),
    style: { '--k': String(i - tonightState.index), '--c': s?.color || 'var(--accent)' },
    tabindex: isTop ? '0' : '-1',
    'data-focus': isTop ? true : null,
    onclick: (e) => {
      if (e.target.closest?.('.imdb-badge.clickable')) return;
      if (isTop) open();
      else tonightGo(i);
    },
    onkeydown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const to = tonightState.index + (e.key === 'ArrowRight' ? 1 : -1);
        if (to >= 0 && to < tonightState.deck.length) { e.preventDefault(); e.stopPropagation(); tonightGo(to); }
      } else if (e.key === 'ArrowUp' && hasEpisodes && badge) {
        e.preventDefault();
        e.stopPropagation();
        badge.focus();
      } else if (e.key === 'Enter') { e.preventDefault(); open(); }
    },
  },
  it.poster ? h('img', { class: 'poster', src: it.poster, alt: '' }) : h('div', { class: 'poster none' }, '🎬'),
  h('div', { class: 'tn-body' },
    c.both ? h('span', { class: 'tn-both' }, t('Suits you both')) : null,
    h('div', { class: 'rhead' }, h('h3', {}, it.title), badge),
    h('div', { class: 'meta' }, meta),
    h('p', { class: 'overview' }, it.overview || (it.overviewForeign ? t('No description in the chosen language.') : '')),
    c.offer ? h('div', { class: 'tn-offer' },
      c.offer.icon && state.settings.logoSource !== 'off' ? h('img', { class: 'chip-icon', src: c.offer.icon, alt: '' }) : null,
      h('b', {}, s ? s.name : c.offer.name), h('small', { class: 'muted' }, ' · ', t(KIND_LABEL[c.offer.kind] || 'Subscription')),
      h('span', { class: 'tn-hint muted' }, document.body.classList.contains('tv') ? tvHint : t('Click to open'))) : null));
  return cardEl;
}

function tonightGo(i) {
  tonightState.index = i;
  renderTonightDeck();
  setTimeout(() => $('.tn-card.top')?.focus(), 0);
}

function renderTonightDeck() {
  const wrap = $('#tn-deck');
  if (!wrap) return;
  const go = $('#tn-go');
  if (go) go.textContent = tonightGoLabel();
  const st = tonightState;
  if (st.loading) return wrap.replaceChildren(h('p', { class: 'muted' }, st.mode === 'pair' ? t('Looking for titles you both may like…') : t('Drawing…')));
  if (st.error) return wrap.replaceChildren(h('p', { class: 'tn-error' }, st.error));
  if (!st.deck.length) return wrap.replaceChildren();
  // Wierzchnia karta i najwyżej 3 następne wystające w prawo; wcześniejsze ukryte.
  const cards = st.deck.map((c, i) => (i >= st.index && i <= st.index + 3 ? tonightCard(c, i) : null));
  wrap.replaceChildren(
    h('div', { class: 'tn-stack' }, ...cards.reverse()),
    h('div', { class: 'tn-nav' },
      h('button', { class: 'ghost', disabled: st.index === 0, onclick: () => tonightGo(st.index - 1) }, '← ', t('Previous')),
      h('span', { class: 'muted' }, `${st.index + 1} / ${st.deck.length}`),
      h('button', { class: 'ghost', disabled: st.index >= st.deck.length - 1, onclick: () => tonightGo(st.index + 1) }, t('Next'), ' →')),
  );
}

// Para tytułów i kryteria – ta sama co przy obecnej talii: przycisk daje inne propozycje.
// Filtr „Tylko polskie” działa tylko w polskim interfejsie (w innym języku go nie widać).
const tonightFilterNow = (st) => ({ ...st.filter, polish: !!st.filter.polish && I18n.lang() === 'pl' });

const tonightPairKey = (st) => (st.picked[0] && st.picked[1]
  ? [st.picked[0].id, st.picked[1].id].sort().join('|') + JSON.stringify(tonightFilterNow(st)) : null);

function tonightGoLabel() {
  const st = tonightState;
  if (st.mode !== 'pair') return st.deck.length ? t('Draw again') : t('Draw');
  return st.deck.length && st.pairKey && st.pairKey === tonightPairKey(st) ? t('Show other suggestions') : t('Find for us two');
}

async function tonightRun() {
  const st = tonightState;
  if (st.mode === 'pair' && !(st.picked[0] && st.picked[1])) return toast(t('Pick both titles first.'));
  const my = ++st.seq;
  const pairKey = st.mode === 'pair' ? tonightPairKey(st) : null;
  Object.assign(st, { loading: true, error: '', deck: [], index: 0 });
  renderTonightDeck();
  $('#tn-deck')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  const res = st.mode === 'pair'
    ? await wmv.tonightPair(st.picked[0].id, st.picked[1].id, tonightFilterNow(st), st.picked.map((x) => ({ title: x.title, originalTitle: x.originalTitle, genres: x.genres })))
    : await wmv.tonightDraw(tonightFilterNow(st));
  if (my !== st.seq) return;
  st.loading = false;
  if (res.error) st.error = res.error;
  else if (!res.cards.length) st.error = t('Nothing found on your platforms – loosen the criteria.');
  else st.deck = res.cards;
  st.pairKey = st.deck.length ? pairKey : null;
  renderTonightDeck();
  if (st.deck.length) setTimeout(() => { $('.tn-card.top')?.focus(); $('#tn-deck')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 0);
}

async function renderTonight() {
  const st = tonightState;
  if (!st.opts) st.opts = await wmv.tonightOptions();
  const o = st.opts;
  const f = st.filter;
  const mine = state.services.filter((s) => !s.custom && isMine(s.id));
  // Grupa + klucz, nie sam napis: „Dowolne” jest i w „Latach”, i w „Pochodzeniu”.
  const keepFocus = document.activeElement?.dataset?.k || null;
  $('#screen-tonight').replaceChildren(...[
    h('div', { class: 'tn-head' },
      h('h1', { class: 'search-title' }, t('Tonight')),
      h('p', { class: 'search-sub' }, mine.length
        ? t('Draws only from your platforms: {list}.', { list: mine.map((s) => s.name).join(', ') })
        : t('Tick your platforms in Settings first – the draw only uses those.')),
      h('div', { class: 'tn-modes' },
        h('button', { 'data-k': 'mode:random', class: 'tn-chip big' + (st.mode === 'random' ? ' on' : ''), onclick: () => { if (st.mode !== 'random') { st.mode = 'random'; st.deck = []; st.index = 0; st.error = null; } renderTonight(); } }, '🎲 ', t('Random pick')),
        h('button', { 'data-k': 'mode:pair', class: 'tn-chip big' + (st.mode === 'pair' ? ' on' : ''), onclick: () => { if (st.mode !== 'pair') { st.mode = 'pair'; st.deck = []; st.index = 0; st.error = null; } renderTonight(); } }, '💞 ', t('For two')))),
    st.mode === 'pair' ? h('div', { class: 'tn-pair' },
      h('p', { class: 'muted' }, t('Enter one title each – I’ll find 5 similar ones that may suit you both.')),
      h('div', { class: 'tn-fields' }, tonightPairField(0), h('span', { class: 'tn-plus' }, '+'), tonightPairField(1))) : null,
    h('div', { class: 'tn-criteria' },
      tonightGroup(t('What'), tr(o.types), (k) => f.type === k, (k) => (f.type = k)),
      st.mode === 'random' ? tonightGroup(t('Genre'), tr(o.genres), (k) => f.genres.includes(k),
        (k) => (f.genres = f.genres.includes(k) ? f.genres.filter((g) => g !== k) : [...f.genres, k])) : null,
      tonightGroup(t('Years'), tr(o.years), (k) => f.years === k, (k) => (f.years = k)),
      f.type === 'MOVIE' ? tonightGroup(t('Length'), tr(o.lengths), (k) => f.length === k, (k) => (f.length = k)) : null,
      tonightGroup(t('Offers'), [['sub', t('Subscription only')], ['all', t('Also rent and buy')]],
        (k) => f.subscriptionOnly === (k === 'sub'), (k) => (f.subscriptionOnly = k === 'sub')),
      I18n.lang() === 'pl' ? tonightGroup(t('Origin'), [['any', t('Any country')], ['pl', t('Polish only')]],
        (k) => !!f.polish === (k === 'pl'), (k) => (f.polish = k === 'pl')) : null),
    h('div', { class: 'tn-go' },
      h('button', { id: 'tn-go', class: 'search-go', disabled: !mine.length, onclick: tonightRun },
        tonightGoLabel())),
    h('div', { id: 'tn-deck' }),
  ].filter(Boolean));
  renderTonightDeck();
  // Po kliknięciu kryterium fokus zostaje na tym samym przycisku (ważne dla pilota).
  if (keepFocus) [...$$('#screen-tonight .tn-chip')].find((b) => b.dataset.k === keepFocus)?.focus();
  // Tryb TV, wejście na ekran (fokus jeszcze na pasku zakładek): od razu wierzchnia karta albo „Losuj”.
  const at = document.activeElement;
  if (document.body.classList.contains('tv') && (!at || at === document.body || at.closest('.navpill'))) {
    ($('.tn-card.top') || (st.mode === 'pair' ? $('#tn-q0') : $('#tn-go')))?.focus();
  }
}

async function init() {
  [state.services, state.settings] = await Promise.all([wmv.services(), wmv.settings.get()]);
  updateLibSwitch();
  state.widevine = (await wmv.info()).widevine;
  // Język: „system” = polski, gdy system jest po polsku, inaczej angielski.
  const lang = I18n.setLang(I18n.resolve(state.settings.uiLanguage, navigator.language));
  document.documentElement.lang = lang;
  I18n.applyDom(document);

  for (const b of $$('.tab')) b.addEventListener('click', () => showScreen(b.dataset.screen));
  $('#quick-search').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch($('#q').value);
  });
  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch($('#search-q').value);
  });
  $('#hero-search').addEventListener('submit', (e) => {
    e.preventDefault();
    $('#q').value = $('#hero-q').value;
    runSearch($('#hero-q').value);
  });
  enhanceSelects();
  $('#picker-cancel').addEventListener('click', () => closePicker());
  $('#site-form').addEventListener('submit', (e) => {
    e.preventDefault();
    saveSiteDialog();
  });
  $('#site-cancel').addEventListener('click', () => closeSiteDialog());
  $('#site-remove').addEventListener('click', () => removeSite(state.siteEdit));
  $('#site-dlg').addEventListener('click', (e) => e.target.id === 'site-dlg' && closeSiteDialog());
  $('#site-add2').addEventListener('click', () => openSiteDialog());
  $('#picker').addEventListener('click', (e) => e.target.id === 'picker' && closePicker());
  $('#ep-close').addEventListener('click', () => closeEpisodesDialog());
  $('#ep-dlg').addEventListener('click', (e) => e.target.id === 'ep-dlg' && closeEpisodesDialog());
  $('#only-mine').addEventListener('change', renderResults);
  $('#search-lib').addEventListener('change', toggleLibrary);
  $('#mode-toggle').addEventListener('click', () => saveSettings({ uiMode: state.settings.uiMode === 'tv' ? 'desktop' : 'tv' }).then(() => applyMode(state.settings.uiMode)));

  for (const b of $$('#settings-tabs button')) b.addEventListener('click', () => showSettingsTab(b.dataset.tab));
  $('#pause-on-leave').addEventListener('change', (e) => saveSettings({ pauseOnLeave: e.target.checked }));
  $('#remote-overlay').addEventListener('change', (e) => saveSettings({ remoteOverlay: e.target.checked }));
  $('#cont-history').addEventListener('change', (e) =>
    saveSettings({ continueWatching: { ...(state.settings.continueWatching || {}), history: e.target.checked } }));
  $('#cont-per-service').addEventListener('change', (e) => saveSettings({ continuePerService: Number(e.target.value) }));
  $('#cont-refresh').addEventListener('click', async () => {
    $('#cont-status').textContent = t('Fetching from accounts…');
    renderContSettings(await wmv.cont.refresh());
  });
  $('#cont-clear').addEventListener('click', async () => {
    renderCont(await wmv.cont.clearHistory());
    toast(t('Watch history cleared.'));
  });
  initContRow();
  $('#ext-store').addEventListener('click', () => wmv.ext.store());
  $('#ext-reload').addEventListener('click', () => renderExtensions());
  $('#ext-install').addEventListener('click', async () => {
    const btn = $('#ext-install');
    btn.disabled = true;
    btn.textContent = t('Installing…');
    const r = await wmv.ext.install($('#ext-id').value.trim());
    btn.disabled = false;
    btn.textContent = t('Install');
    renderExtensions(r.list);
    if (r.error) toast(t(r.error), 6000);
    else {
      $('#ext-id').value = '';
      toast(t('Extension installed – its icon is on the service bar.'));
    }
  });
  window.addEventListener('focus', () => state.screen === 'settings' && renderExtensions());
  $('#adblock-refresh').addEventListener('click', async () => {
    $('#adblock-status').textContent = t('Filters: {label}', { label: t('downloading lists…') });
    renderAdblock(await wmv.adblock.refresh());
  });
  $('#logo-source').addEventListener('change', async (e) => {
    await saveSettings({ logoSource: e.target.value });
    renderSettings();
    loadLogos();
  });
  $('#logo-save').addEventListener('click', async () => {
    await saveSettings({ logoCustom: $('#logo-custom').value.trim() });
    await loadLogos();
    toast(t('Logos: {n} of {total}.', { n: Object.keys(state.logos).length, total: state.services.length }));
  });
  $('#logo-refresh').addEventListener('click', async () => {
    state.logos = await wmv.logos.refresh();
    renderStart();
    toast(t('Logos: {n} of {total}.', { n: Object.keys(state.logos).length, total: state.services.length }));
  });
  $('#region').addEventListener('change', (e) => saveSettings({ region: e.target.value }));
  $('#language').addEventListener('change', (e) => saveSettings({ language: e.target.value }));
  $('#ui-language').addEventListener('change', async (e) => {
    await saveSettings({ uiLanguage: e.target.value });
    location.reload(); // najprościej: cały interfejs od nowa w nowym języku
  });
  $('#sync-on').addEventListener('change', async (e) => {
    const r = await wmv.sync.set(e.target.checked);
    if (r.error) {
      toast(t('Couldn’t start sync: {e}', { e: r.error }));
      e.target.checked = false;
    }
    renderSync(r.status);
  });

  $('#svc-home').addEventListener('click', () => wmv.svc.hide());
  $('#svc-close').addEventListener('click', () => wmv.svc.close());
  for (const b of $$('[data-nav-act]')) b.addEventListener('click', () => wmv.svc.nav(b.dataset.navAct));

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-ext]');
    if (a) {
      e.preventDefault();
      wmv.openExternal(a.href);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!$('#ep-dlg').hidden) {
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') {
        e.preventDefault();
        closeEpisodesDialog();
      }
      return;
    }
    if (!$('#site-dlg').hidden) {
      if (e.key === 'Escape' || e.key === 'BrowserBack') {
        e.preventDefault();
        closeSiteDialog();
      }
      return;
    }
    if (state.picker) {
      if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') {
        e.preventDefault();
        closePicker();
      }
      return;
    }
    const typing = e.target.tagName === 'INPUT' && e.target.type !== 'checkbox';
    if (e.key === 'Escape' || (e.key === 'Backspace' && !typing) || e.key === 'BrowserBack') {
      if (typing && e.key === 'Escape') e.target.blur();
      else if (state.screen !== 'start') showScreen('start');
    }
    if (e.key === '/' && !typing) {
      e.preventDefault();
      ({ start: $('#hero-q'), search: $('#search-q') }[state.screen] || $('#q')).focus();
    }
  });

  wmv.on.views(renderViews);
  wmv.on.services((list) => {
    state.services = list;
    loadLogos();
    if (state.screen === 'settings') renderSettings();
  });
  wmv.on.settings((s) => {
    const prevMode = state.settings?.uiMode;
    state.settings = s;
    if (s.uiMode !== prevMode) applyMode(s.uiMode);
    updateLibSwitch();
    renderStart();
    if (state.screen === 'settings') {
      const a = document.activeElement;
      const typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.type !== 'checkbox' && $('#screen-settings')?.contains(a);
      if (!typing) renderSettings();
    }
  });
  wmv.on.continue((list) => {
    renderCont(list);
    if (state.screen === 'settings') renderContSettings();
  });
  wmv.on.widevine((w) => {
    state.widevine = w;
    renderStart();
  });
  $('#update-check').onclick = checkUpdate;
  $('#update-install').onclick = installUpdate;
  wmv.on.update(({ done, total }) => {
    if (total) $('#update-msg').textContent = `${t('Downloading the new version…')} ${Math.floor((done * 100) / total)}%`;
  });
  wmv.on.cloud((st) => {
    if (state.screen === 'settings' && state.settingsTab === 'sync') {
      // Nie przerywamy wpisywania (adres, kod): odświeżamy tylko, gdy pole nie ma fokusu.
      const a = document.activeElement;
      if (!(a && a.tagName === 'INPUT' && $('#cloud-box')?.contains(a))) renderCloud(st);
    }
  });
  wmv.on.sync((m) => {
    if (m.paired) toast(t('Paired: {name}', { name: m.paired }));
    if (state.screen === 'settings') renderSync(m.status);
  });

  applyMode(state.settings.uiMode);
  showScreen('start');
  wmv.svc.state();
  loadLogos();
  renderCont(await wmv.cont.list());
}

async function loadLogos() {
  try {
    state.logos = await wmv.logos.get();
  } catch {
    state.logos = {};
  }
  renderStart();
}

init();
