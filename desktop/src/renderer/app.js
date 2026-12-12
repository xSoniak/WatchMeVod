// SPDX-License-Identifier: GPL-3.0-or-later
// WatchMeVod – interfejs (bez frameworka, żeby łatwo było go czytać i rozwijać).
'use strict';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

const state = {
  services: [],
  settings: null,
  views: { activeId: null, open: [] },
  screen: 'start',
  lastResults: [],
  lastQuery: '',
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

// 1 wynik, 2–4 wyniki, 5+ wyników (12–14 też „wyników”)
function plural(n, one, few, many) {
  const w = n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;
  return `${n} ${w}`;
}

const svc = (id) => state.services.find((s) => s.id === id);
const isMine = (id) => state.settings.myPlatforms.includes(id);

// ---------- ekrany ----------

function showScreen(name) {
  state.screen = name;
  for (const s of $$('.screen')) s.hidden = s.id !== `screen-${name}`;
  for (const b of $$('.tab')) b.classList.toggle('active', b.dataset.screen === name);
  document.body.classList.toggle('on-start', name === 'start');
  // Na ekranie Szukaj jest własny, duży pasek – mały w nagłówku byłby zdublowany.
  document.body.classList.toggle('on-search', name === 'search');
  if (name === 'search' && !state.lastQuery && !document.body.classList.contains('tv')) setTimeout(() => $('#search-q').focus(), 0);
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
      title: s.name + (s.drm ? '' : ' (bez DRM)') + (open ? ' – otwarty' : ''),
      onclick: () => openService(s.id),
      onmouseenter: () => ambient(s.color),
      onfocus: () => ambient(s.color),
    },
    h('span', { class: 'tile-inner' },
      state.logos[s.id]
        ? h('img', { class: 'tile-logo', src: state.logos[s.id], alt: '' })
        : h('span', { class: 'tile-mono', 'aria-hidden': 'true' }, s.name.slice(0, 1)),
      h('span', { class: 'tile-name' }, s.name)),
    open ? h('span', { class: 'tile-dot' }, 'otwarty') : null,
  );
}

function greeting() {
  const hr = new Date().getHours();
  return hr >= 5 && hr < 18 ? 'Dzień dobry' : 'Dobry wieczór';
}

function renderStart() {
  const mine = state.services.filter((s) => isMine(s.id));
  const others = state.services.filter((s) => !isMine(s.id));
  // Przerysowanie nie może zgubić fokusu (pilot / pad w trybie TV).
  const focusedId = document.activeElement?.closest?.('.tile')?.dataset.id;
  $('#tiles-mine').replaceChildren(
    ...(mine.length ? mine.map(tile) : [h('p', { class: 'muted' }, 'Nie wybrano jeszcze platform – zrób to w Ustawieniach, wtedy trafią tutaj.')]),
  );
  $('#tiles-others').replaceChildren(...others.map(tile));
  if (focusedId) $(`.tile[data-id="${focusedId}"]`)?.focus({ preventScroll: true });
  $('#others-h').hidden = !others.length;
  $('#hello').textContent = greeting();
  renderCont();
  const wv = state.widevine?.status;
  $('#hero-facts').replaceChildren(...[
    h('span', { class: 'fact' }, h('b', {}, String(mine.length)), ` z ${state.services.length} platform w Twoim zestawie`),
    state.views.open.length ? h('span', { class: 'fact' }, 'Otwarte: ', h('b', {}, state.views.open.map((id) => svc(id).name).join(', '))) : null,
    h('span', { class: 'fact' }, 'DRM (Widevine): ', h('b', {}, wv === 'ready' ? 'gotowy' : wv === 'error' ? 'niedostępny' : 'przygotowanie…')),
  ].filter(Boolean));

  const notice = [];
  if (state.widevine?.status === 'error') {
    notice.push(h('div', { class: 'notice warn' }, `Widevine (DRM) niedostępny: ${state.widevine.message}. Netflix, Disney+ i inne nie odtworzą filmów.`));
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
      title: 'Usuń z „Oglądaj dalej”',
      'aria-label': 'Usuń z listy',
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
      const note = !on ? 'wyłączone' : imp.error ? imp.error : imp.count != null ? plural(imp.count, 'pozycja', 'pozycje', 'pozycji') : '';
      // Serwisy z profilami (Netflix): lista należy do profilu – wybierz swój.
      const profile = imp.profiles?.length && on
        ? h('select', {
            title: 'Profil, z którego brać listę',
            onchange: (e) => saveSettings({ continueWatching: { ...c, profiles: { ...c.profiles, [imp.id]: e.target.value || undefined } } }),
          },
          h('option', { value: '' }, 'Profil…'),
          ...imp.profiles.map((p) => h('option', { value: p, selected: p === imp.profile }, p)))
        : null;
      return h('label', { class: 'check', style: { '--c': s.color }, title: imp.error || '' },
        h('input', { type: 'checkbox', checked: on, onchange: (e) => save({ ...(c.accounts || {}), [imp.id]: e.target.checked }) }),
        s.name, profile, note ? h('small', { class: 'muted' }, note) : null);
    }),
  );
  enhanceSelects();
  $('#cont-status').textContent = st.running ? 'Pobieranie z kont…' : '';
}

async function openService(id, query, url) {
  const res = await wmv.svc.open(id, query, url);
  if (res.needsUrl) {
    toast(`${svc(id).name}: najpierw wpisz adres swojego serwera.`, 5000);
    state.settingsTab = 'konta';
    showScreen('settings');
    setTimeout(() => $(`#url-${id}`)?.focus(), 50);
    return;
  }
  if (res.copied) toast(`${svc(id).name}: tytuł „${query}” skopiowany – wklej go w wyszukiwarkę serwisu (Ctrl+V).`, 6000);
}

// ---------- wyszukiwarka ----------

const KIND_LABEL = {
  flatrate: 'Abonament', free: 'Za darmo', ads: 'Z reklamami', rent: 'Wypożyczenie', buy: 'Kupno', cinema: 'W kinie',
};

function providerChip(p, item) {
  const s = p.serviceId && svc(p.serviceId);
  const icon = p.icon && state.settings.logoSource !== 'off' ? h('img', { class: 'chip-icon', src: p.icon, alt: '' }) : null;
  const label = [s ? s.name : p.name, p.quality ? h('small', {}, p.quality) : null];
  if (!s) {
    // Serwis spoza naszej listy (np. Rakuten, kino) – otwieramy w zwykłej przeglądarce.
    return h('button', {
      class: 'chip other',
      title: p.url ? `${p.name}: otwórz w przeglądarce` : p.name,
      disabled: !p.url,
      onclick: () => wmv.openExternal(p.url),
    }, icon, label);
  }
  return h(
    'button',
    {
      class: 'chip' + (isMine(s.id) ? ' mine' : ''),
      style: { '--c': s.color },
      title: p.url ? `Otwórz „${item.title}” w ${s.name}` : `Otwórz ${s.name} i wyszukaj „${item.title}”`,
      onclick: () => openService(s.id, item.title, p.url),
    },
    icon,
    label,
  );
}

function resultCard(item) {
  const groups = Object.keys(KIND_LABEL)
    .filter((k) => item.providers[k].length)
    .map((k) => h('div', { class: 'pgroup' },
      h('span', { class: 'plabel' }, KIND_LABEL[k]),
      h('div', { class: 'pchips' }, ...item.providers[k].map((p) => providerChip(p, item)))));
  return h(
    'article',
    { class: 'result' },
    item.poster ? h('img', { class: 'poster', src: item.poster, alt: '', loading: 'lazy' }) : h('div', { class: 'poster none' }, '🎬'),
    h(
      'div',
      { class: 'rbody' },
      h('h3', {}, item.title, item.year ? h('span', { class: 'year' }, ` (${item.year})`) : null),
      h('div', { class: 'meta' }, item.type === 'tv' ? 'Serial' : 'Film', item.originalTitle && item.originalTitle !== item.title ? ` · ${item.originalTitle}` : ''),
      groups.length ? groups : h('div', { class: 'muted' }, 'Brak w serwisach VOD w wybranym regionie.'),
      h('p', { class: 'overview' }, item.overview || ''),
      item.link ? h('a', { class: 'jwlink', href: item.link, 'data-ext': true }, 'Szczegóły na JustWatch') : null,
    ),
  );
}

function availableOnMine(item) {
  return ['flatrate', 'free', 'ads'].some((k) => item.providers[k].some((p) => p.serviceId && isMine(p.serviceId)));
}

function renderResults() {
  const onlyMine = $('#only-mine').checked;
  let items = state.lastResults;
  if (onlyMine) items = items.filter(availableOnMine);
  $('#results').replaceChildren(...items.map(resultCard));
  if (state.lastQuery) {
    const hidden = state.lastResults.length - items.length;
    $('#search-status').textContent =
      `„${state.lastQuery}”: ${plural(items.length, 'wynik', 'wyniki', 'wyników')}` +
      (hidden ? ` (ukryte: ${hidden} – nie ma ich w abonamencie na Twoich platformach)` : '');
  }
}

async function runSearch(q) {
  q = q.trim();
  if (!q) return;
  state.lastQuery = q;
  showScreen('search');
  $('#screen-search').classList.remove('empty');
  for (const id of ['#q', '#hero-q', '#search-q']) $(id).value = q;
  $('#search-status').textContent = `Szukam „${q}”…`;
  $('#results').replaceChildren();
  const res = await wmv.search(q);
  if (res.error) {
    state.lastResults = [];
    $('#search-status').textContent = res.error;
    toast(res.error);
    return;
  }
  state.lastResults = res.items;
  renderResults();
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
  const title = sel.closest('label')?.firstChild?.textContent?.trim() || 'Wybierz';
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
  syncPickers();
  $('#platform-checks').replaceChildren(
    ...state.services.map((x) =>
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
  $('#svc-data').replaceChildren(
    ...state.services.map((x) =>
      h('div', { class: 'check' }, x.name,
        h('button', {
          class: 'ghost small',
          onclick: async () => {
            await wmv.svc.clear(x.id);
            toast(`${x.name}: dane wyczyszczone.`);
          },
        }, 'Wyczyść')),
    ),
  );
  $('#sync-on').checked = s.sync.enabled;
  renderSync();
  renderCloud();
  renderContSettings();
  wmv.info().then((i) => {
    const wv = i.widevine.status === 'ready' ? 'gotowy' : i.widevine.status === 'pending' ? 'pobieranie…' : `błąd: ${i.widevine.message}`;
    $('#about').textContent = `WatchMeVod ${i.version} · Electron ${i.electron} (castLabs) · Chromium ${i.chrome} · Widevine: ${wv} · licencja GPL-3.0`;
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
          field('local', 'W domu (sieć lokalna)', x.server.localHint),
          field('remote', 'Poza domem (adres publiczny)', x.server.remoteHint)),
        h('div', { class: 'row', style: { 'margin-top': '10px' } },
          h('button', {
            onclick: async () => {
              const r = await wmv.svc.setUrl(x.id, $(`#url-${x.id}`).value, $(`#url-${x.id}-remote`).value);
              if (r.error) return toast(r.error, 5000);
              $(`#url-${x.id}`).value = r.local;
              $(`#url-${x.id}-remote`).value = r.remote;
              toast(`${x.name}: zapisano.`);
              checkServer(x);
              loadLogos();
            },
          }, 'Zapisz'),
          h('button', { class: 'ghost', onclick: () => checkServer(x) }, 'Sprawdź połączenie')),
        x.needsUrl ? null : h('p', { class: 'muted small-note' }, `Bez adresów ${x.name} otwiera się przez ${new URL(x.home).host} (logowanie kontem ${x.name}).`),
        status);
    }),
  );
  for (const x of state.services.filter((y) => y.server)) checkServer(x, true);
}

async function checkServer(x, quiet = false) {
  const box = $(`#srv-status-${x.id}`);
  if (!box) return;
  if (!quiet) box.textContent = 'Sprawdzam…';
  const st = await wmv.svc.serverStatus(x.id);
  if (!st || (!st.local && !st.remote)) {
    box.textContent = x.needsUrl ? 'Nie podano adresu.' : '';
    return;
  }
  const part = (label, r) => (r ? [`${label}: `, h('span', { class: r.ok ? 'ok' : 'bad' }, r.ok ? 'odpowiada' : 'brak połączenia'), ' · '] : []);
  const using = { local: 'adres w domu', remote: 'adres publiczny' }[st.using] || '—';
  box.replaceChildren(...part('W domu', st.local), ...part('Poza domem', st.remote), 'Teraz WatchMeVod użyje: ', h('b', {}, using));
}

async function renderAdblock(st) {
  st = st || (await wmv.adblock.status());
  const when = st.updatedAt ? new Date(st.updatedAt).toLocaleString('pl-PL') : '—';
  const label = { idle: 'nieużywane', loading: 'pobieranie list…', ready: `listy z ${when}`, error: 'błąd' }[st.status];
  $('#adblock-status').textContent = `Filtry: ${label}` + (st.error ? ` (${st.error})` : '') +
    (st.active.length ? ` · aktywne w: ${st.active.map((id) => svc(id)?.name || id).join(', ')}` : '');
}

async function renderExtensions(list) {
  const box = $('#ext-list');
  try {
    list = list || (await wmv.ext.list());
  } catch (e) {
    box.replaceChildren(h('li', { class: 'muted' }, `Dodatki niedostępne: ${e.message}`));
    return;
  }
  box.replaceChildren(
    ...(list.length
      ? list.map((x) =>
          h('li', {},
            x.icon ? h('img', { src: x.icon, alt: '' }) : null,
            h('span', {}, x.name, h('small', { class: 'muted' }, ` ${x.version}`)),
            x.hasPopup ? h('button', { class: 'small', onclick: () => openExtPage(x, 'popup') }, 'Otwórz') : null,
            x.hasOptions ? h('button', { class: 'ghost small', onclick: () => openExtPage(x, 'options') }, 'Ustawienia') : null,
            h('button', {
              class: 'ghost small',
              onclick: async () => {
                renderExtensions(await wmv.ext.remove(x.id));
                toast(`Usunięto: ${x.name}`);
              },
            }, 'Usuń')))
      : [h('li', { class: 'muted' }, 'Brak zainstalowanych dodatków.')]),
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
    box.replaceChildren(h('p', { class: 'muted' }, 'Wyłączona.'));
    return;
  }
  const addr = status.addresses.map((a) => `${a}:${status.port}`).join(', ') || `port ${status.port}`;
  box.replaceChildren(
    h('p', {}, 'Adres komputera: ', h('b', {}, addr)),
    status.pairingCode
      ? h('p', {}, 'Kod parowania: ', h('b', { class: 'code' }, status.pairingCode), h('span', { class: 'muted' }, ' (ważny 10 min)'))
      : h('p', { class: 'muted' }, 'Brak aktywnego kodu.'),
    h('button', { class: 'ghost small', onclick: async () => renderSync(await wmv.sync.pair()) }, 'Nowy kod parowania'),
    h('h4', {}, 'Sparowane urządzenia'),
    status.devices.length
      ? h('ul', {}, ...status.devices.map((d) =>
          h('li', {}, `${d.name} – ${new Date(d.pairedAt).toLocaleString('pl-PL')} `,
            h('button', { class: 'ghost small', onclick: async () => renderSync(await wmv.sync.remove(d.id)) }, 'Usuń'))))
      : h('p', { class: 'muted' }, 'Brak.'),
  );
}

// ---------- serwer synchronizacji (protokół 2) ----------
const CLOUD_ERRORS = {
  network: 'Brak połączenia z serwerem. Program działa dalej na danych z tego komputera.',
  no_address: 'Brak adresu serwera.',
  bad_address: 'To nie wygląda na adres serwera (np. 192.168.1.20:47800 albo https://wmv.twojadomena.pl).',
  not_wmv: 'Pod tym adresem nie ma serwera WatchMeVod Sync.',
  other_server: 'Pod tym adresem odpowiada inny serwer WatchMeVod Sync.',
  needs_setup: 'Serwer nie ma jeszcze kont. Otwórz panel serwera w przeglądarce i utwórz konto administratora.',
  bad_credentials: 'Zła nazwa konta albo hasło.',
  too_many_attempts: 'Za dużo nieudanych prób logowania. Spróbuj za 15 minut.',
  unauthorized: 'Serwer wylogował ten komputer (usunięty w panelu albo zmienione konto). Zaloguj się ponownie.',
  bad_code: 'Nie ma takiego kodu albo wygasł. Sprawdź kod na telewizorze.',
};
const cloudErr = (e) => CLOUD_ERRORS[e] || `Błąd: ${e}`;

async function renderCloud(st) {
  st = st || (await wmv.cloud.status());
  const box = $('#cloud-box');
  if (!box) return;
  const focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : null;
  if (!st.loggedIn) {
    const msg = h('p', { class: 'muted small-note', id: 'cloud-msg' }, st.error ? cloudErr(st.error) : '');
    const login = async () => {
      msg.textContent = 'Łączenie…';
      const addr = readAddrFields();
      if (addr == null) return (msg.textContent = 'Popraw adres serwera – przykład: 192.168.1.20:47800 albo wmv.twojadomena.pl.');
      const r = await wmv.cloud.login(addr, $('#cloud-user').value, $('#cloud-pass').value);
      if (r.error) {
        msg.textContent = cloudErr(r.error);
        if (r.error === 'needs_setup') msg.append(' ', h('button', { class: 'ghost small', onclick: () => wmv.cloud.panel(normalizeAddr(readAddrFields() || '')) }, 'Otwórz panel'));
        return;
      }
      $('#cloud-pass').value = '';
      toast(`Połączono z serwerem jako ${r.user?.name}.`);
      renderCloud(r);
    };
    box.replaceChildren(
      addrFields(st.urls),
      h('div', { class: 'row', style: { 'margin-top': '10px' } },
        h('label', { class: 'grow' }, 'Nazwa konta', h('input', { id: 'cloud-user', type: 'text', spellcheck: 'false', autocomplete: 'username', value: st.user?.name || '' })),
        h('label', { class: 'grow' }, 'Hasło', h('input', { id: 'cloud-pass', type: 'password', autocomplete: 'current-password', onkeydown: (e) => e.key === 'Enter' && login() }))),
      h('div', { class: 'row-btns' }, h('button', { onclick: login }, 'Zaloguj')),
      msg,
    );
  } else {
    const when = st.lastSync ? new Date(st.lastSync).toLocaleString('pl-PL') : 'jeszcze nie';
    const linkMsg = h('p', { class: 'muted small-note' });
    const approve = async () => {
      const code = $('#cloud-code').value;
      const c = await wmv.cloud.linkCheck(code);
      if (c.error) return (linkMsg.textContent = cloudErr(c.error));
      if (!confirm(`Połączyć urządzenie „${c.deviceName}” z kontem ${st.user.name}?`)) return;
      const r = await wmv.cloud.linkApprove(code);
      if (r.error) return (linkMsg.textContent = cloudErr(r.error));
      $('#cloud-code').value = '';
      linkMsg.textContent = '';
      toast(`Połączono: ${c.deviceName}`);
    };
    box.replaceChildren(
      h('p', {}, 'Połączono z ', h('b', {}, st.serverName || 'WatchMeVod Sync'), ' jako ', h('b', {}, st.user?.name || '?'), '.'),
      h('p', { class: 'muted small-note' },
        st.syncing ? 'Synchronizacja…' : `Ostatnia synchronizacja: ${when}`,
        st.usingUrl ? ` · adres: ${st.usingUrl}` : ''),
      st.error ? h('p', { class: 'small-note warn' }, cloudErr(st.error)) : '',
      addrFields(st.urls, { 'margin-top': '12px' }),
      h('div', { class: 'row-btns' },
        h('button', { class: 'ghost small', onclick: async () => {
          const addr = readAddrFields();
          if (addr == null) return toast('Popraw adres serwera – przykład: 192.168.1.20:47800 albo wmv.twojadomena.pl.', 5000);
          const r = await wmv.cloud.setUrls(addr);
          if (r.error) return toast(cloudErr(r.error), 5000);
          toast('Adresy zapisane.');
          renderCloud(r);
        } }, 'Zapisz adresy'),
        h('button', { class: 'ghost small', onclick: async () => renderCloud(await wmv.cloud.sync()) }, 'Synchronizuj teraz'),
        h('button', { class: 'ghost small', onclick: () => wmv.cloud.panel() }, 'Otwórz panel serwera'),
        h('button', { class: 'ghost small', onclick: async () => {
          if (!confirm('Wylogować ten komputer z serwera? Dane zostają na komputerze.')) return;
          renderCloud(await wmv.cloud.logout());
        } }, 'Wyloguj')),
      h('label', { class: 'switch', style: { 'margin-top': '14px' } },
        h('input', { type: 'checkbox', checked: st.sessions, disabled: !st.canSessions, onchange: async (e) => renderCloud(await wmv.cloud.setSessions(e.target.checked)) }),
        ' Synchronizuj logowania do serwisów między komputerami'),
      h('p', { class: 'muted small-note' }, st.canSessions
        ? 'Ciasteczka logowania są szyfrowane na komputerze kluczem z Twojego hasła – serwer ich nie odczyta. Logowanie trafia tylko na komputer, który w danym serwisie nie jest zalogowany. Telefon i telewizor otwierają serwisy w ich aplikacjach, więc tam logujesz się osobno.'
        : 'Niedostępne: klucz szyfrowania powstaje przy logowaniu hasłem. Wyloguj się i zaloguj ponownie.'),
      h('h4', {}, 'Połącz telewizor'),
      h('p', { class: 'muted small-note' }, 'Na telewizorze: Ustawienia → Serwer synchronizacji → Połącz kodem. Wpisz tu kod z ekranu.'),
      h('div', { class: 'row', style: { 'margin-top': '8px' } },
        h('input', { id: 'cloud-code', type: 'text', spellcheck: 'false', placeholder: 'ABCD-EFGH', maxlength: '9', onkeydown: (e) => e.key === 'Enter' && approve() }),
        h('button', { class: 'ghost small', onclick: approve }, 'Połącz')),
      linkMsg,
    );
  }
  if (focused && $('#' + focused)) $('#' + focused).focus();
}

// Dwa pola: adres lokalny (w domu) i zewnętrzny (np. domena). Port po dwukropku – np. 192.168.1.20:48000.
// Bez schematu: lokalny dostaje http:// (i domyślny port 47800), zewnętrzny https://.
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
    h('label', { class: 'grow' }, 'Adres lokalny (w domu)',
      h('input', { id: 'cloud-local', type: 'text', spellcheck: 'false', placeholder: '192.168.1.20 (port domyślnie 47800)', value: local.replace(/^http:\/\//, ''), oninput: check })),
    h('label', { class: 'grow' }, 'Adres zewnętrzny (poza domem, opcjonalnie)',
      h('input', { id: 'cloud-ext', type: 'text', spellcheck: 'false', placeholder: 'wmv.twojadomena.pl', value: external.replace(/^https:\/\//, ''), oninput: check })));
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
    $('#svc-title').textContent = v.loading ? 'Wczytywanie…' : v.title || '';
    $('[data-nav-act=back]').disabled = !v.canGoBack;
    $('[data-nav-act=forward]').disabled = !v.canGoForward;
    if (v.activeTab) $('#ext-actions').setAttribute('tab', String(v.activeTab));
    $('#svc-tabs').replaceChildren(
      ...v.open.filter((id) => id !== v.activeId).map((id) =>
        h('button', { class: 'svcbtn mini', style: { '--c': svc(id).color }, title: `Przełącz na ${svc(id).name}`, onclick: () => wmv.svc.show(id) }, svc(id).name)),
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
          title: `Wróć do: ${s.name}`,
          onclick: () => wmv.svc.show(m.id),
        },
        state.logos[s.id] ? h('img', { src: state.logos[s.id], alt: '' }) : h('span', { class: 'pill-dot' }),
        h('span', { class: 'pill-text' },
          h('b', {}, s.name),
          h('span', {}, m.title ? ` · ${m.title}` : ''),
          m.artist ? h('small', {}, ` · ${m.artist}`) : null),
        h('span', { class: 'pill-state' }, m.playing ? 'gra' : 'pauza')),
        h('button', {
          class: 'pill-ctl',
          title: m.playing ? 'Pauza' : 'Wznów',
          onclick: () => wmv.svc.media(m.id, 'toggle'),
        }, m.playing ? '⏸' : '▶'),
        h('button', { class: 'pill-ctl', title: 'Zamknij serwis', onclick: () => wmv.svc.close(m.id) }, '✕'),
      );
    }),
  );
}

function applyMode(mode) {
  document.body.classList.toggle('tv', mode === 'tv');
  $('#mode-toggle').textContent = mode === 'tv' ? '🖥 Tryb desktop' : '📺 Tryb TV';
  renderViews(state.views);
  if (mode === 'tv') setTimeout(() => window.SpatialNav.focusFirst(), 50);
}

// ---------- start ----------

async function init() {
  [state.services, state.settings] = await Promise.all([wmv.services(), wmv.settings.get()]);
  state.widevine = (await wmv.info()).widevine;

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
  $('#picker').addEventListener('click', (e) => e.target.id === 'picker' && closePicker());
  $('#only-mine').addEventListener('change', renderResults);
  $('#mode-toggle').addEventListener('click', () => saveSettings({ uiMode: state.settings.uiMode === 'tv' ? 'desktop' : 'tv' }).then(() => applyMode(state.settings.uiMode)));

  for (const b of $$('#settings-tabs button')) b.addEventListener('click', () => showSettingsTab(b.dataset.tab));
  $('#pause-on-leave').addEventListener('change', (e) => saveSettings({ pauseOnLeave: e.target.checked }));
  $('#remote-overlay').addEventListener('change', (e) => saveSettings({ remoteOverlay: e.target.checked }));
  $('#cont-history').addEventListener('change', (e) =>
    saveSettings({ continueWatching: { ...(state.settings.continueWatching || {}), history: e.target.checked } }));
  $('#cont-per-service').addEventListener('change', (e) => saveSettings({ continuePerService: Number(e.target.value) }));
  $('#cont-refresh').addEventListener('click', async () => {
    $('#cont-status').textContent = 'Pobieranie z kont…';
    renderContSettings(await wmv.cont.refresh());
  });
  $('#cont-clear').addEventListener('click', async () => {
    renderCont(await wmv.cont.clearHistory());
    toast('Historia oglądania wyczyszczona.');
  });
  initContRow();
  $('#ext-store').addEventListener('click', () => wmv.ext.store());
  $('#ext-reload').addEventListener('click', () => renderExtensions());
  $('#ext-install').addEventListener('click', async () => {
    const btn = $('#ext-install');
    btn.disabled = true;
    btn.textContent = 'Instaluję…';
    const r = await wmv.ext.install($('#ext-id').value.trim());
    btn.disabled = false;
    btn.textContent = 'Zainstaluj';
    renderExtensions(r.list);
    if (r.error) toast(r.error, 6000);
    else {
      $('#ext-id').value = '';
      toast('Dodatek zainstalowany – ikona jest na pasku serwisu.');
    }
  });
  window.addEventListener('focus', () => state.screen === 'settings' && renderExtensions());
  $('#adblock-refresh').addEventListener('click', async () => {
    $('#adblock-status').textContent = 'Filtry: pobieranie list…';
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
    toast(`Logotypy: ${Object.keys(state.logos).length} z ${state.services.length}.`);
  });
  $('#logo-refresh').addEventListener('click', async () => {
    state.logos = await wmv.logos.refresh();
    renderStart();
    toast(`Logotypy: ${Object.keys(state.logos).length} z ${state.services.length}.`);
  });
  $('#region').addEventListener('change', (e) => saveSettings({ region: e.target.value }));
  $('#language').addEventListener('change', (e) => saveSettings({ language: e.target.value }));
  $('#sync-on').addEventListener('change', async (e) => {
    const r = await wmv.sync.set(e.target.checked);
    if (r.error) {
      toast(`Nie udało się uruchomić synchronizacji: ${r.error}`);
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
  wmv.on.settings((s) => {
    state.settings = s;
    renderStart();
    if (state.screen === 'settings') renderSettings();
  });
  wmv.on.continue((list) => {
    renderCont(list);
    if (state.screen === 'settings') renderContSettings();
  });
  wmv.on.widevine((w) => {
    state.widevine = w;
    renderStart();
  });
  wmv.on.cloud((st) => {
    if (state.screen === 'settings' && state.settingsTab === 'sync') {
      // Nie przerywamy wpisywania (adres, kod): odświeżamy tylko, gdy pole nie ma fokusu.
      const a = document.activeElement;
      if (!(a && a.tagName === 'INPUT' && $('#cloud-box')?.contains(a))) renderCloud(st);
    }
  });
  wmv.on.sync((m) => {
    if (m.paired) toast(`Sparowano: ${m.paired}`);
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
