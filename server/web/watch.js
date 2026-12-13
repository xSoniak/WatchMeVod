// SPDX-License-Identifier: GPL-3.0-or-later
// WatchMeVod w przeglądarce: Start (Oglądaj dalej + moje platformy), wyszukiwarka „gdzie obejrzeć”
// i ustawienia wspólne z aplikacjami. Dane to te same rekordy synchronizacji co na komputerze,
// telefonie i telewizorze (shared/sync-protocol-v2.md). Filmy otwierają się na stronach serwisów
// w nowej karcie – odtwarza je przeglądarka (DRM serwisu), serwer niczego nie przesyła.
// Korzysta z funkcji panelu z app.js ($, api, errText, toast, services, loadServices, currentTab).
'use strict';

Object.assign(ERRORS, {
  justwatch_network: 'The server can’t connect to JustWatch – check the internet on the server.',
  justwatch_rate: 'JustWatch is limiting requests for now – try again in a minute.',
  justwatch_http: 'JustWatch didn’t answer properly – try again shortly.',
  justwatch_schema: 'JustWatch changed its data format – the search needs a server update.',
  too_many_requests: 'Too many searches at once – try again in a minute.',
});

const W = { recs: {}, cursor: 0, offset: 0, loaded: false, icons: null, iconsRegion: null, results: null, query: '' };
const ONLY_MINE = 'wmv.onlyMine';

function watchReset() {
  Object.assign(W, { recs: {}, cursor: 0, offset: 0, loaded: false, results: null, query: '' });
}

// --- rekordy synchronizacji ---
async function syncRecs(changes = []) {
  const d = await api('POST', '/v2/sync', { cursor: W.loaded ? W.cursor : 0, changes });
  if (d.full || !W.loaded) W.recs = {};
  for (const r of d.changes) W.recs[r.k] = r;
  W.cursor = d.cursor;
  W.offset = d.time - Date.now();
  W.loaded = true;
}

// Ostatni zapis wygrywa: czas z poprawką na zegar serwera.
async function putRecs(list) {
  const t = Date.now() + W.offset;
  const changes = list.map((x) => (x.del ? { k: x.k, del: true, t } : { k: x.k, v: x.v, t }));
  for (const c of changes) W.recs[c.k] = { ...c, d: 'local' };
  try {
    await syncRecs(changes);
  } catch (e) {
    toast(errText(e.message));
    W.loaded = false;
  }
}

const val = (k, d) => (W.recs[k] && !W.recs[k].del ? W.recs[k].v : d);

function prefs() {
  const mine = val('s:myPlatforms');
  const region = val('s:region');
  const language = val('s:language');
  const per = Number(val('s:continuePerService', 3));
  return {
    mine: Array.isArray(mine) ? mine.filter((x) => typeof x === 'string') : [],
    region: typeof region === 'string' && /^[A-Z]{2}$/.test(region) ? region : 'PL',
    language: typeof language === 'string' && language ? language : 'pl-PL',
    per: Number.isInteger(per) && per >= 1 && per <= 5 ? per : 3,
  };
}

const serviceList = () => Object.values(services);

// Własne strony dodane w aplikacji na komputer (rekordy s:site:<id>); zawsze należą do „Moich platform”.
function customSites() {
  return Object.entries(W.recs)
    .filter(([k, r]) => k.startsWith('s:site:') && !r.del && /^site-[a-z0-9]{6,16}$/.test(k.slice(7)))
    .sort((a, b) => a[1].t - b[1].t)
    .map(([k, r]) => {
      const v = r.v || {};
      const name = typeof v.name === 'string' ? v.name.trim().slice(0, 40) : '';
      if (!name || typeof v.url !== 'string' || !/^https?:\/\//.test(v.url)) return null;
      const color = /^#[0-9a-f]{6}$/i.test(v.color || '') ? v.color : '#7C4DFF';
      const icon = typeof v.icon === 'string' && /^https?:\/\//.test(v.icon) ? v.icon : null;
      return { id: k.slice(7), name, home: v.url, color, icon, custom: true };
    })
    .filter(Boolean);
}

// --- własne strony: te same zasady co desktop/src/main/sites.js (adres, nazwa, id) ---
const SITE_PALETTE = ['#7C4DFF', '#00A8E1', '#E50914', '#1DB954', '#F47521', '#E6007E', '#0B3D91', '#FFB300', '#00897B', '#8E24AA'];

function normalizeSiteUrl(text) {
  let v = String(text || '').trim();
  if (!v || /\s/.test(v)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    if (!/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.password) return null;
    if (!u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    return u.href;
  } catch {
    return null;
  }
}

function siteName(url) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const main = host.split('.').slice(-2, -1)[0] || host;
  return main.charAt(0).toUpperCase() + main.slice(1);
}

// Kolor z nazwy hosta (prosty skrót – panel bywa otwierany po http, bez crypto.subtle).
function siteColor(url) {
  let h = 0;
  for (const ch of new URL(url).hostname) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SITE_PALETTE[h % SITE_PALETTE.length];
}

const newSiteId = () => 'site-' + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');

let siteEditing = null; // id edytowanej strony albo null dla nowej

function openSiteDialog(id = null) {
  const site = id ? customSites().find((x) => x.id === id) : null;
  siteEditing = site ? site.id : null;
  $('#site-title').textContent = site ? t('Edit website') : t('Add website');
  $('#site-url').value = site ? site.home : '';
  $('#site-url').placeholder = 'arte.tv'; // przykład, bez tłumaczenia
  $('#site-name').value = site ? site.name : '';
  $('#site-err').textContent = '';
  $('#site-remove').hidden = !site;
  $('#site-dlg').showModal();
  $('#site-url').focus();
}

async function saveSiteDialog() {
  const url = normalizeSiteUrl($('#site-url').value);
  const others = customSites().filter((x) => x.id !== siteEditing);
  const err = !url ? t('Enter the website address, e.g. arte.tv.')
    : others.some((x) => x.home === url) ? t('This website is already on the list.')
    : !siteEditing && others.length >= 50 ? t('You can add up to 50 websites.') : null;
  if (err) {
    $('#site-err').textContent = err;
    return;
  }
  const old = siteEditing && customSites().find((x) => x.id === siteEditing);
  const name = $('#site-name').value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) || siteName(url);
  const color = old && old.home === url ? old.color : siteColor(url);
  const id = siteEditing || newSiteId();
  const keepIcon = old && old.home === url ? old.icon : null;
  const v = { name, url, color, ...(keepIcon ? { icon: keepIcon } : {}) };
  $('#site-dlg').close();
  await putRecs([{ k: `s:site:${id}`, v }]);
  toast(siteEditing ? t('Saved.') : t('Added: {name}.', { name }));
  refreshSites();
  if (!keepIcon) findSiteIcon(id, v);
}

// Favicon strony szuka serwer (przeglądarka nie może czytać cudzych stron). Tylko ostre ikony (≥ 96 px),
// inaczej kafelek zostaje z literami. Adres trafia do rekordu – komputer, telefon i TV nie szukają go od nowa.
async function findSiteIcon(id, v) {
  const r = await api('GET', '/v2/web/siteicon?url=' + encodeURIComponent(v.url)).catch(() => null);
  if (!r?.icon) return;
  const cur = customSites().find((x) => x.id === id);
  if (!cur || cur.home !== v.url) return; // w międzyczasie zmieniona albo usunięta
  await putRecs([{ k: `s:site:${id}`, v: { name: cur.name, url: cur.home, color: cur.color, icon: r.icon } }]);
  refreshSites();
}

async function removeSite(id) {
  const site = customSites().find((x) => x.id === id);
  if (!site) return;
  $('#site-dlg').close();
  await putRecs([{ k: `s:site:${id}`, del: true }]);
  toast(t('Removed: {name}.', { name: site.name }));
  refreshSites();
}

function refreshSites() {
  if (currentTab === 'start') renderStart();
  else if (currentTab === 'settings') renderSettings();
}

function renderSiteList() {
  const ul = $('#site-list');
  ul.textContent = '';
  for (const site of customSites()) {
    const li = el('li');
    const info = el('div', 'grow');
    info.append(el('div', null, site.name), el('div', 'site-url', site.home));
    const edit = el('button', 'ghost', t('Edit'));
    edit.type = 'button';
    edit.onclick = () => openSiteDialog(site.id);
    li.append(logoEl(site), info, edit);
    ul.append(li);
  }
}

$('#site-add').onclick = () => openSiteDialog();
$('#site-cancel').onclick = () => $('#site-dlg').close();
$('#site-remove').onclick = () => siteEditing && removeSite(siteEditing);
$('#site-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  saveSiteDialog();
});

const svcById = (id) => services[id] || customSites().find((s) => s.id === id);

// --- adresy serwisów (Plex/Jellyfin z adresem własnego serwera, jak w aplikacji) ---
const LOCAL_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.(local|lan)$/;

function normalizeServerUrl(text) {
  let t = String(text || '').trim();
  if (!t) return null;
  if (!/^https?:\/\//i.test(t)) t = `http://${t}`;
  try {
    const u = new URL(t);
    const p = u.pathname.replace(/\/web(\/.*)?$/i, '').replace(/\/+$/, '');
    return `${u.protocol}//${u.host}${p}`;
  } catch {
    return null;
  }
}

function serverBase(svc) {
  const v = val('s:serviceUrl:' + svc.id);
  const o = typeof v === 'string' ? { local: v } : v || {};
  const local = normalizeServerUrl(o.local);
  const remote = normalizeServerUrl(o.remote);
  // Panel otwarty w domu: najpierw adres lokalny; przez domenę: najpierw publiczny.
  return LOCAL_HOST.test(location.hostname) ? local || remote : remote || local;
}

function homeOf(svc) {
  if (svc.server) {
    const base = serverBase(svc);
    if (base) return base + svc.server.webPath;
    if (svc.needsUrl) return null;
  }
  return /^https?:\/\//.test(svc.home || '') ? svc.home : null;
}

function searchUrlOf(svc, q) {
  let tpl = svc.searchUrl;
  if (svc.server) {
    const base = serverBase(svc);
    if (base) tpl = base + svc.server.searchPath;
    else if (svc.needsUrl) return null;
  }
  if (!tpl) return null;
  return tpl.replace('{home}', String(svc.home || '').replace(/\/+$/, '')).replace('{q}', encodeURIComponent(q.trim()));
}

// --- logotypy: ikony z katalogu JustWatch (przez serwer), zapasowo logoUrl z services.json ---
async function loadIcons(region) {
  if (W.icons && W.iconsRegion === region) return;
  try {
    W.icons = (await api('GET', `/v2/web/icons?country=${encodeURIComponent(region)}`)).icons || {};
    W.iconsRegion = region;
  } catch {
    W.icons ||= {};
  }
}

function logoEl(svc, cls = 'logo') {
  const url = W.icons?.[svc.id] || svc.icon || svc.logoUrl;
  const box = document.createElement('div');
  box.className = cls;
  const letters = () => {
    box.textContent = (svc.name || svc.id).slice(0, 2);
    if (/^#[0-9a-f]{6}$/i.test(svc.color || '')) box.style.background = svc.color;
  };
  // http tylko, gdy panel też jest po http (inaczej przeglądarka i tak zablokuje obrazek)
  if (/^https:\/\//.test(url || '') || (location.protocol === 'http:' && /^http:\/\//.test(url || ''))) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      img.remove();
      letters();
    };
    box.append(img);
  } else {
    letters();
  }
  return box;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function extLink(a, url) {
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

// --- Oglądaj dalej: ten sam algorytm co w aplikacjach (desktop/src/main/continue.js) ---
function continueList(recs, perServiceMax, limit = 30) {
  const v = (k, d) => (recs[k] && !recs[k].del ? recs[k].v : d);
  const all = [];
  const hidden = {};
  for (const r of Object.values(recs)) {
    if (r.del) continue;
    if (r.k.startsWith('c:') && v('s:continueHistory', true) !== false) all.push({ ...r.v, key: r.k.slice(2), source: 'history' });
    if (r.k.startsWith('i:') && v('s:continueAccount:' + r.k.slice(2), true) !== false) {
      for (const it of r.v.items || []) all.push({ ...it, source: 'account' });
    }
    if (r.k.startsWith('h:')) hidden[r.k.slice(2)] = r.v;
  }
  all.sort((a, b) => b.updatedAt - a.updatedAt);
  const titleKey = (it) => `${it.serviceId}|${String(it.title || '').trim().toLowerCase()}`;
  const seenKey = new Set();
  const seenTitle = new Set();
  const per = {};
  const out = [];
  for (const it of all) {
    const h = hidden[it.key];
    if (h && (it.source === 'account' || it.updatedAt <= h)) continue;
    if (seenKey.has(it.key) || (it.title && seenTitle.has(titleKey(it)))) continue;
    if ((per[it.serviceId] || 0) >= perServiceMax) continue;
    per[it.serviceId] = (per[it.serviceId] || 0) + 1;
    seenKey.add(it.key);
    if (it.title) seenTitle.add(titleKey(it));
    const progress = it.progress ?? (it.duration ? Math.min(1, (it.position || 0) / it.duration) : null);
    out.push({ ...it, progress });
    if (out.length >= limit) break;
  }
  return out;
}

// Usunięcie z listy jak w aplikacji: pozycja nie wróci z importu, dopóki nie obejrzysz jej znowu.
async function hideItem(it) {
  const list = [{ k: 'h:' + it.key, v: Date.now() + W.offset }];
  if (it.source === 'history') list.push({ k: 'c:' + it.key, del: true });
  await putRecs(list);
  renderStart();
}

function renderContinue(p) {
  const box = $('#continue');
  box.textContent = '';
  const items = continueList(W.recs, p.per);
  if (!items.length) {
    box.append(el('p', 'muted', t('Empty. The list shows up once one of your devices sends what you are watching.')));
    return;
  }
  for (const it of items) {
    const svc = svcById(it.serviceId) || { id: it.serviceId, name: it.serviceId };
    const tile = el('div', 'tile');
    const a = el('a', 'open');
    const url = /^https:\/\//.test(it.url || '') ? it.url : homeOf(svc);
    if (url) extLink(a, url);
    const img = el('div', 'img');
    if (/^https:\/\//.test(it.image || '')) img.style.backgroundImage = `url("${it.image.replace(/["\\]/g, '')}")`;
    else img.append(logoEl(svc));
    const bar = el('div', 'bar');
    if (it.progress != null) {
      const i = el('i');
      i.style.width = `${Math.round(it.progress * 100)}%`;
      bar.append(i);
    }
    const meta = el('div', 'meta');
    meta.append(el('div', 't', it.title || svc.name), el('div', 's', [svc.name, it.subtitle].filter(Boolean).join(' · ')));
    a.append(img, bar, meta);
    const x = el('button', 'hide', '×');
    x.title = t('Remove from list');
    x.setAttribute('aria-label', t('Remove from list: {title}', { title: it.title || svc.name }));
    x.onclick = () => hideItem(it);
    tile.append(a, x);
    box.append(tile);
  }
}

function renderPlatforms(p) {
  const box = $('#platforms');
  box.textContent = '';
  const mine = serviceList().filter((s) => p.mine.includes(s.id)).concat(customSites());
  const add = el('button', 'svc add');
  add.type = 'button';
  add.title = t('Add website');
  const plus = el('div', 'logo', '+');
  add.append(plus, el('span', null, t('Add website')));
  add.onclick = () => openSiteDialog();
  if (!mine.length) {
    const msg = el('p', 'muted', t('No platforms chosen. '));
    const go = el('button', 'ghost', t('Choose in Settings'));
    go.onclick = () => renderTab('settings');
    msg.append(go);
    box.append(msg, add);
    return;
  }
  for (const svc of mine) {
    const home = homeOf(svc);
    const a = el(home ? 'a' : 'div', 'svc' + (home ? '' : ' off'));
    if (home) extLink(a, home);
    else a.title = t('Set the server address in the computer app (Settings → Service accounts).');
    a.append(logoEl(svc), el('span', null, svc.name));
    if (svc.custom) a.title = t('Website');
    box.append(a);
  }
  box.append(add);
}

async function renderStart() {
  const p = prefs();
  await loadIcons(p.region);
  if (currentTab !== 'start') return;
  renderContinue(p);
  renderPlatforms(p);
}

// --- wyszukiwarka ---
const GROUPS = [
  ['Subscription and free', ['flatrate', 'free', 'ads']],
  ['Rent and buy', ['rent', 'buy']],
];

function onMine(r, mine) {
  return ['flatrate', 'free', 'ads'].some((k) => r.providers[k].some((x) => x.serviceId && mine.includes(x.serviceId)));
}

function chip(prov, title, mine) {
  const svc = services[prov.serviceId];
  const url = prov.url || (svc && searchUrlOf(svc, title));
  const a = el(url ? 'a' : 'span', 'chip' + (prov.serviceId && mine.includes(prov.serviceId) ? ' mine' : ''));
  if (url) extLink(a, url);
  if (/^https:\/\//.test(prov.icon || '')) {
    const img = el('img');
    img.src = prov.icon;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    a.append(img);
  }
  a.append(el('span', null, prov.name + (prov.quality ? ` · ${prov.quality}` : '')));
  return a;
}

function renderDirect(p) {
  const box = $('#direct');
  box.textContent = '';
  const q = W.query;
  const list = q ? serviceList().filter((s) => p.mine.includes(s.id)).map((s) => [s, searchUrlOf(s, q)]).filter(([, u]) => u) : [];
  box.hidden = !list.length;
  if (!list.length) return;
  box.append(el('span', 'muted', t('Search directly in:')));
  for (const [s, u] of list) {
    const a = extLink(el('a', 'chip mine'), u);
    a.append(logoEl(s, 'logo xs'), el('span', null, s.name));
    box.append(a);
  }
}

function renderResults() {
  const p = prefs();
  renderDirect(p);
  const box = $('#results');
  box.textContent = '';
  if (!W.results) return;
  const only = $('#only-mine').checked;
  const list = only ? W.results.filter((r) => onMine(r, p.mine)) : W.results;
  if (!list.length) {
    box.append(el('p', 'muted', only && W.results.length ? t('Not on your platforms – untick “only my platforms” to see all offers.') : t('Nothing found.')));
    return;
  }
  for (const r of list) {
    const card = el('article', 'result');
    const poster = el('div', 'poster');
    if (/^https:\/\//.test(r.poster || '')) {
      const img = el('img');
      img.src = r.poster;
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      poster.append(img);
    }
    const body = el('div', 'body');
    const h = el('h3', null, r.title);
    body.append(h, el('div', 'sub', [r.year, r.type === 'tv' ? t('series') : t('movie'), r.originalTitle && r.originalTitle !== r.title ? r.originalTitle : ''].filter(Boolean).join(' · ')));
    if (r.overview) body.append(el('p', 'overview', r.overview));
    let any = false;
    for (const [label, kinds] of GROUPS) {
      const provs = kinds.flatMap((k) => r.providers[k]);
      if (!provs.length) continue;
      any = true;
      provs.sort((a, b) => Number(p.mine.includes(b.serviceId)) - Number(p.mine.includes(a.serviceId)));
      const row = el('div', 'chips');
      row.append(el('span', 'label', t(label)));
      for (const x of provs) row.append(chip(x, r.title, p.mine));
      body.append(row);
    }
    if (!any) body.append(el('p', 'muted', t('No offers in this region.')));
    if (r.link) {
      const jw = extLink(el('a', 'jw', 'JustWatch ↗'), r.link);
      body.append(jw);
    }
    card.append(poster, body);
    box.append(card);
  }
}

async function search(q) {
  const p = prefs();
  W.query = q.trim();
  const err = $('#f-search .err') || $('#t-search .err');
  err.textContent = '';
  $('#results').textContent = t('Searching…');
  try {
    const d = await api('GET', `/v2/web/search?q=${encodeURIComponent(W.query)}&country=${p.region}&language=${encodeURIComponent(p.language)}`);
    W.results = d.results;
  } catch (e) {
    W.results = null;
    $('#results').textContent = '';
    err.textContent = errText(e.message);
    return;
  }
  renderResults();
}

// --- ustawienia wspólne z aplikacjami ---
function renderSettings() {
  const p = prefs();
  renderSiteList();
  const pick = $('#mine-pick');
  pick.textContent = '';
  for (const svc of serviceList()) {
    const on = p.mine.includes(svc.id);
    const b = el('button', 'svc' + (on ? ' on' : ''));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on));
    b.append(logoEl(svc), el('span', null, svc.name));
    b.onclick = async () => {
      const set = new Set(prefs().mine);
      if (set.has(svc.id)) set.delete(svc.id);
      else set.add(svc.id);
      await putRecs([{ k: 's:myPlatforms', v: serviceList().map((s) => s.id).filter((id) => set.has(id)) }]);
      renderSettings();
    };
    pick.append(b);
  }
  const region = $('#region');
  const lang = $('#language');
  region.value = p.region;
  if (!region.value) region.value = 'PL';
  lang.value = p.language;
  if (!lang.value) lang.value = 'pl-PL';
  const seg = $('#per-service');
  seg.textContent = '';
  for (let n = 1; n <= 5; n++) {
    const b = el('button', n === p.per ? 'on' : '', String(n));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(n === p.per));
    b.onclick = async () => {
      await putRecs([{ k: 's:continuePerService', v: n }]);
      renderSettings();
    };
    seg.append(b);
  }
}

$('#region').onchange = async (e) => {
  await putRecs([{ k: 's:region', v: e.target.value }]);
  W.results = null;
  toast(t('Region saved'));
};
$('#language').onchange = async (e) => {
  await putRecs([{ k: 's:language', v: e.target.value }]);
  W.results = null;
  toast(t('Language saved'));
};

$('#f-search').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const q = new FormData(ev.target).get('q');
  if (String(q || '').trim()) search(String(q));
});
$('#only-mine').checked = localStorage.getItem(ONLY_MINE) === '1';
$('#only-mine').onchange = (e) => {
  localStorage.setItem(ONLY_MINE, e.target.checked ? '1' : '0');
  renderResults();
};

// Wejście na zakładkę: dociągnięcie zmian z innych urządzeń, potem widok.
async function watchRender(tab) {
  await loadServices();
  try {
    await syncRecs();
  } catch (e) {
    if (!W.loaded) {
      const box = tab === 'start' ? $('#continue') : tab === 'search' ? $('#results') : $('#mine-pick');
      box.textContent = errText(e.message);
      return;
    }
  }
  if (currentTab !== tab) return;
  if (tab === 'start') return renderStart();
  if (tab === 'search') {
    await loadIcons(prefs().region);
    renderResults();
    $('#f-search input[name=q]').focus();
    return;
  }
  renderSettings();
}

// Powrót do karty (np. po obejrzeniu odcinka na innym urządzeniu): odśwież Start.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && token && currentTab === 'start' && !$('#v-main').hidden) watchRender('start');
});
