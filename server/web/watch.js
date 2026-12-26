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
  lib_bad_login: 'Jellyfin didn’t accept this user name or password.',
  lib_unreachable: 'Jellyfin doesn’t answer at this address. Check the address and port (usually 8096).',
  lib_not_jellyfin: 'There is no Jellyfin server at this address.',
  lib_no_address: 'Enter the Jellyfin address.',
  lib_bad_address: 'That doesn’t look like an address, e.g. 192.168.1.20:8096 or https://jellyfin.example.com.',
  lib_https_only: 'This page works over https, so it can’t reach an http address. Add an https address away from home, or open the panel at its local http address at home.',
  lib_bad_account: 'Wrong WatchMeVod account password.',
  plex_network: 'No connection to plex.tv. Check the internet and try again.',
  plex_denied: 'Plex didn’t accept the sign-in. Try again.',
  plex_expired: 'The Plex sign-in has expired. Try again.',
  plex_no_server: 'There is no Plex Media Server on this Plex account.',
  episodes_unavailable: 'Couldn’t load episode ratings – try again shortly.',
  bad_imdb: 'No IMDb identifier for this series.',
});

const W = { recs: {}, cursor: 0, offset: 0, loaded: false, icons: null, iconsRegion: null, results: null, query: '', lib: null, libSeq: 0, libCont: [], libContAt: 0 };
const ONLY_MINE = 'wmv.onlyMine';
const WITH_LIB = 'wmv.withLibrary';

function watchReset() {
  Object.assign(W, { recs: {}, cursor: 0, offset: 0, loaded: false, results: null, query: '', libCont: [], libContAt: 0 });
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

// Ostatni zapis wygrywa: czas z poprawką na zegar serwera. Zwraca false przy błędzie (lub rzuca, gdy throwOnError).
async function putRecs(list, { throwOnError = false } = {}) {
  const t = Date.now() + W.offset;
  const changes = list.map((x) => (x.del ? { k: x.k, del: true, t } : { k: x.k, v: x.v, t }));
  const prev = new Map(changes.map((c) => [c.k, W.recs[c.k]]));
  for (const c of changes) W.recs[c.k] = { ...c, d: 'local' };
  try {
    await syncRecs(changes);
    return true;
  } catch (e) {
    for (const [k, old] of prev) {
      if (old === undefined) delete W.recs[k];
      else W.recs[k] = old;
    }
    W.loaded = false;
    if (throwOnError) throw e;
    toast(errText(e.message));
    return false;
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
  if (!(await putRecs([{ k: `s:site:${id}`, v }]))) return;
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
  if (!(await putRecs([{ k: `s:site:${id}`, del: true }]))) return;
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
// library – pozycje z własnego Plex/Jellyfin pobrane w tej karcie (libResume); adresy http dozwolone.
function continueList(recs, perServiceMax, limit = 30, library = []) {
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
  for (const it of library) if (v('s:continueAccount:' + it.serviceId, true) !== false) all.push({ ...it, source: 'library' });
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
  const items = continueList(W.recs, p.per, 30, W.libCont);
  if (!items.length) {
    box.append(el('p', 'muted', t('Empty. The list shows up once one of your devices sends what you are watching.')));
    return;
  }
  for (const it of items) {
    const svc = svcById(it.serviceId) || { id: it.serviceId, name: it.serviceId };
    const tile = el('div', 'tile');
    const a = el('a', 'open');
    const lib = it.source === 'library';
    const url = (lib ? /^https?:\/\//.test(it.url || '') : /^https:\/\//.test(it.url || '')) ? it.url : homeOf(svc);
    if (url) extLink(a, url);
    const img = el('div', 'img');
    if ((lib ? /^https?:\/\//.test(it.image || '') : /^https:\/\//.test(it.image || ''))) img.style.backgroundImage = `url("${it.image.replace(/["\\]/g, '')}")`;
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
  refreshLibCont();
}

// „Oglądaj dalej” z Twojego Plex/Jellyfin (Resume / On Deck) – najwyżej co 3 minuty; serwer, który nie
// odpowiada, zostawia poprzednie pozycje. Ten sam kształt co android-tv MediaLibrary.resume i desktop library.js.
async function refreshLibCont() {
  const dek = dataKey();
  if (!dek || Date.now() - W.libContAt < 3 * 60e3) return;
  W.libContAt = Date.now();
  const servers = libServers();
  const got = {};
  await Promise.all(servers.map(async (s) => {
    const a = await WmvCrypto.openRecord(dek, 'x:lib:' + s.id, s.rec);
    if (!a || a.kind !== s.id || !a.token) return;
    for (const base of s.bases) {
      try {
        got[s.id] = s.id === 'jellyfin' ? await jellyfinResume(base, a) : await plexResume(base, a);
        return;
      } catch (e) {
        if (e.code === 'signed_out') return;
      }
    }
  }));
  const ids = new Set(servers.map((s) => s.id));
  W.libCont = [...W.libCont.filter((x) => ids.has(x.serviceId) && !(x.serviceId in got)), ...Object.values(got).flat()];
  if (currentTab === 'start') renderContinue(prefs());
}

const episodeLabel = (season, episode, name) =>
  [[season != null ? `S${season}` : null, episode != null ? `E${episode}` : null].filter(Boolean).join(' · '), name].filter(Boolean).join(' · ') || null;

async function jellyfinResume(base, a) {
  const headers = { accept: 'application/json', authorization: `MediaBrowser Client="WatchMeVod", Device="WatchMeVod web", DeviceId="watchmevod-web", Version="1", Token="${a.token}"` };
  const params = new URLSearchParams({ Limit: '12', MediaTypes: 'Video', EnableTotalRecordCount: 'false', Fields: 'ProductionYear', EnableImageTypes: 'Primary' });
  let d;
  try {
    d = await libFetch(`${base}/UserItems/Resume?${params}&userId=${encodeURIComponent(a.userId || '')}`, headers);
  } catch (e) {
    if (e.code === 'signed_out') throw e;
    d = await libFetch(`${base}/Users/${encodeURIComponent(a.userId || '')}/Items/Resume?${params}`, headers); // starsze serwery
  }
  return (d.Items || []).slice(0, 12).map((x) => {
    const ep = x.Type === 'Episode';
    const ud = x.UserData || {};
    const pos = (ud.PlaybackPositionTicks || 0) / 1e7;
    const dur = (x.RunTimeTicks || 0) / 1e7;
    const imgId = ep && x.SeriesId && x.SeriesPrimaryImageTag ? x.SeriesId : x.ImageTags?.Primary ? x.Id : null;
    return {
      key: `jellyfin:${x.Id}`, serviceId: 'jellyfin',
      url: `${base}/web/#/details?id=${encodeURIComponent(x.Id)}${a.serverId ? `&serverId=${encodeURIComponent(a.serverId)}` : ''}`,
      title: ep ? x.SeriesName || x.Name : x.Name,
      subtitle: ep ? episodeLabel(x.ParentIndexNumber, x.IndexNumber, x.Name) : x.ProductionYear ? String(x.ProductionYear) : null,
      image: imgId ? `${base}/Items/${encodeURIComponent(imgId)}/Images/Primary?fillHeight=300&quality=80` : null,
      progress: ud.PlayedPercentage > 0 ? Math.min(1, ud.PlayedPercentage / 100) : dur ? Math.min(1, pos / dur) : null,
      updatedAt: Date.parse(ud.LastPlayedDate || '') || 0,
    };
  }).filter((x) => x.title);
}

async function plexResume(base, a) {
  const tok = encodeURIComponent(a.token);
  const d = await libFetch(`${base}/library/onDeck?X-Plex-Container-Start=0&X-Plex-Container-Size=12&X-Plex-Token=${tok}`, { accept: 'application/json' });
  return (d.MediaContainer?.Metadata || []).filter((x) => x.type === 'movie' || x.type === 'episode').slice(0, 12).map((x) => {
    const ep = x.type === 'episode';
    const thumb = ep ? x.grandparentThumb || x.thumb : x.thumb;
    const pos = (x.viewOffset || 0) / 1000;
    const dur = (x.duration || 0) / 1000;
    return {
      key: `plex:${x.ratingKey}`, serviceId: 'plex',
      url: `${base}/web/index.html#!/server/${encodeURIComponent(a.machine || '')}/details?key=${encodeURIComponent(`/library/metadata/${x.ratingKey}`)}`,
      title: ep ? x.grandparentTitle || x.title : x.title,
      subtitle: ep ? episodeLabel(x.parentIndex, x.index, x.title) : x.year ? String(x.year) : null,
      image: thumb ? `${base}/photo/:/transcode?width=200&height=300&minSize=1&upscale=1&url=${encodeURIComponent(thumb)}&X-Plex-Token=${tok}` : null,
      progress: dur ? Math.min(1, pos / dur) : null,
      updatedAt: (x.lastViewedAt || x.addedAt || 0) * 1000,
    };
  }).filter((x) => x.title);
}

// --- wyszukiwarka ---
const GROUPS = [
  ['Subscription and free', ['flatrate', 'free', 'ads']],
  ['Rent and buy', ['rent', 'buy']],
  ['In cinemas', ['cinema']],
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

// --- biblioteka Plex/Jellyfin: logowanie z komputera (x:lib:<id>, odszyfrowane w przeglądarce kluczem konta),
// zapytania z przeglądarki prosto do serwera multimediów (oba pozwalają na to przez CORS) ---
const LIB_IDS = ['jellyfin', 'plex'];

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
  const n = normTitle(lib.title);
  if (!n || (n !== normTitle(item.title) && n !== normTitle(item.originalTitle) && normTitle(lib.originalTitle) !== normTitle(item.originalTitle || item.title))) return false;
  if (lib.type && item.type && lib.type !== item.type) return false;
  const a = Number(lib.year);
  const b = Number(item.year);
  return !a || !b || Math.abs(a - b) <= 1;
}

// Serwery z adresem i zapisanym logowaniem; adresy w kolejności: w domu najpierw, gdy panel jest w domu.
function libConfigured() {
  return LIB_IDS.map((id) => {
    const v = val('s:serviceUrl:' + id);
    const o = typeof v === 'string' ? { local: v } : v || {};
    const local = normalizeServerUrl(o.local);
    const remote = normalizeServerUrl(o.remote);
    const all = (LOCAL_HOST.test(location.hostname) ? [local, remote] : [remote, local]).filter(Boolean);
    // Strona https nie może pytać adresu http (mixed content), więc takie adresy odpadają.
    const bases = location.protocol === 'https:' ? all.filter((b) => b.startsWith('https:')) : all;
    return { id, bases, all, rec: val('x:lib:' + id) };
  }).filter((s) => s.all.length && s.rec);
}

const libServers = () => libConfigured().filter((s) => s.bases.length);
// Serwery, których panel otwarty przez https nie zapyta, bo mają tylko adresy http.
const libHttpOnly = () => libConfigured().filter((s) => !s.bases.length);

const libraryOn = () => libServers().length > 0 && localStorage.getItem(WITH_LIB) !== '0';

async function libFetch(url, headers) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 3000);
  try {
    const r = await fetch(url, { headers, signal: ctl.signal, referrerPolicy: 'no-referrer' });
    if (r.status === 401 || r.status === 403) throw Object.assign(new Error('signed_out'), { code: 'signed_out' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

async function libSearchOne(s, a, q) {
  let last = new Error('unreachable');
  for (const base of s.bases) {
    try {
      if (s.id === 'jellyfin') {
        const headers = { accept: 'application/json', authorization: `MediaBrowser Client="WatchMeVod", Device="WatchMeVod web", DeviceId="watchmevod-web", Version="1", Token="${a.token}"` };
        const params = new URLSearchParams({ searchTerm: q, IncludeItemTypes: 'Movie,Series', Recursive: 'true', Limit: '8', Fields: 'ProductionYear,OriginalTitle', EnableTotalRecordCount: 'false', userId: a.userId || '' });
        const d = await libFetch(`${base}/Items?${params}`, headers);
        return (d.Items || []).slice(0, 8).map((x) => ({
          serviceId: 'jellyfin', key: x.Id, title: x.Name, originalTitle: x.OriginalTitle || null,
          year: x.ProductionYear ? String(x.ProductionYear) : null, type: x.Type === 'Series' ? 'tv' : 'movie',
          url: `${base}/web/#/details?id=${encodeURIComponent(x.Id)}${a.serverId ? `&serverId=${encodeURIComponent(a.serverId)}` : ''}`,
          poster: x.ImageTags?.Primary ? `${base}/Items/${encodeURIComponent(x.Id)}/Images/Primary?fillHeight=300&quality=80` : null,
        }));
      }
      // Plex: token w adresie (bez nagłówka – bez zapytania wstępnego CORS)
      const tok = encodeURIComponent(a.token);
      const d = await libFetch(`${base}/hubs/search?${new URLSearchParams({ query: q, limit: '8', includeCollections: '0' })}&X-Plex-Token=${tok}`, { accept: 'application/json' });
      return (d.MediaContainer?.Hub || [])
        .filter((h) => h.type === 'movie' || h.type === 'show').flatMap((h) => h.Metadata || [])
        .filter((x) => x.type === 'movie' || x.type === 'show').slice(0, 8)
        .map((x) => ({
          serviceId: 'plex', key: x.ratingKey, title: x.title, originalTitle: x.originalTitle || null,
          year: x.year ? String(x.year) : null, type: x.type === 'show' ? 'tv' : 'movie',
          url: `${base}/web/index.html#!/server/${encodeURIComponent(a.machine || '')}/details?key=${encodeURIComponent(`/library/metadata/${x.ratingKey}`)}`,
          poster: x.thumb ? `${base}/photo/:/transcode?width=200&height=300&minSize=1&upscale=1&url=${encodeURIComponent(x.thumb)}&X-Plex-Token=${tok}` : null,
        }));
    } catch (e) {
      if (e.code === 'signed_out') throw e;
      last = e; // w domu nie odpowiada – następny adres
    }
  }
  throw last;
}

/** { items, errors: [{ serviceId, error: 'signed_out'|'unreachable'|'locked' }] } */
async function libSearch(q) {
  const dek = dataKey();
  const out = { items: [], errors: [] };
  await Promise.all(libServers().map(async (s) => {
    if (!dek) return out.errors.push({ serviceId: s.id, error: 'locked' });
    const a = await WmvCrypto.openRecord(dek, 'x:lib:' + s.id, s.rec);
    if (!a || a.kind !== s.id || !a.token) return out.errors.push({ serviceId: s.id, error: 'locked' });
    try {
      out.items.push(...await libSearchOne(s, a, q));
    } catch (e) {
      out.errors.push({ serviceId: s.id, error: e.code === 'signed_out' ? 'signed_out' : 'unreachable' });
    }
  }));
  return out;
}

async function runLibSearch() {
  const seq = ++W.libSeq;
  W.lib = null;
  if (!W.query || !libraryOn()) return renderResults();
  const lib = await libSearch(W.query);
  if (seq !== W.libSeq) return;
  W.lib = lib;
  renderResults();
}

function renderLibNote() {
  const box = $('#lib-note');
  box.textContent = '';
  $('#lib-check').hidden = !libServers().length;
  $('#with-lib').checked = libraryOn();
  const errs = W.lib?.errors || [];
  const httpOnly = W.query ? libHttpOnly() : [];
  box.hidden = !errs.length && !W.lib?.items.length && !httpOnly.length;
  if (box.hidden) return;
  for (const s of httpOnly) {
    const name = services[s.id]?.name || s.id;
    box.append(t('{name} has only an http address, which this https page can’t reach, so the library isn’t searched. In Settings give {name} an https address away from home, or at home open the panel at its local http address.', { name }), ' ');
  }
  if (!errs.length && !W.lib?.items.length) return;
  const parts = [];
  if (W.lib.items.length) parts.push(t('On your server: {n}', { n: W.lib.items.length }));
  for (const e of errs.filter((x) => x.error !== 'locked')) {
    const name = services[e.serviceId]?.name || e.serviceId;
    parts.push(e.error === 'signed_out' ? t('{name}: the sign-in has expired – connect it again in Settings', { name }) : t('{name}: server not responding', { name }));
  }
  box.append(parts.join(' · '));
  if (errs.some((x) => x.error === 'locked')) {
    box.append(document.createTextNode(parts.length ? ' · ' : ''), t('Enter your account password once in this tab to search your Plex / Jellyfin.'));
    const b = el('button', 'ghost', t('Enter password'));
    b.type = 'button';
    b.onclick = async () => {
      const pw = await ask(t('Your WatchMeVod account password (it stays in this browser tab):'), { input: true, ok: t('Unlock') });
      if (!pw) return;
      if (await keepKey(pw)) runLibSearch();
      else toast(t('Wrong account name or password.'));
    };
    box.append(b);
  }
}

function libChips(list, title) {
  const row = el('div', 'chips lib');
  row.append(el('span', 'label', t('Your server')));
  for (const x of list) {
    const svc = services[x.serviceId];
    const a = extLink(el('a', 'chip lib'), x.url);
    if (svc?.color) a.style.setProperty('--c', svc.color);
    a.title = t('Open “{title}” in {name}', { title, name: svc?.name || x.serviceId });
    if (svc) a.append(logoEl(svc, 'logo xs'));
    a.append(el('span', null, svc?.name || x.serviceId));
    row.append(a);
  }
  return row;
}

function posterBox(url) {
  const poster = el('div', 'poster');
  if (/^https?:\/\//.test(url || '')) {
    const img = el('img');
    img.src = url;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    poster.append(img);
  }
  return poster;
}

function renderResults() {
  const p = prefs();
  renderDirect(p);
  renderLibNote();
  const box = $('#results');
  box.textContent = '';
  if (!W.results && !W.lib?.items.length) return;
  const only = $('#only-mine').checked;
  const lib = W.lib?.items || [];
  const used = new Set();
  const all = (W.results || []).map((r) => {
    const mine = lib.filter((x) => sameTitle(x, r));
    mine.forEach((x) => used.add(x));
    return { r, lib: mine };
  });
  let rows = only ? all.filter((x) => x.lib.length || onMine(x.r, p.mine)) : all;
  rows = [...rows.filter((x) => x.lib.length), ...rows.filter((x) => !x.lib.length)]; // najpierw to, co masz na serwerze
  const libOnly = lib.filter((x) => !used.has(x));
  for (const x of libOnly) {
    const card = el('article', 'result lib-only');
    const body = el('div', 'body');
    body.append(el('h3', null, x.title), el('div', 'sub', [x.year, x.type === 'tv' ? t('series') : t('movie')].filter(Boolean).join(' · ')), libChips([x], x.title));
    card.append(posterBox(x.poster), body);
    box.append(card);
  }
  if (!rows.length) {
    if (!libOnly.length) box.append(el('p', 'muted', only && W.results?.length ? t('Not on your platforms – untick “only my platforms” to see all offers.') : t('Nothing found.')));
    return;
  }
  for (const { r, lib: mineLib } of rows) {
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
    const head = el('div', 'rhead');
    head.append(el('h3', null, r.title));
    const badge = imdbBadge(r);
    if (badge) head.append(badge);
    body.append(head, el('div', 'sub', [r.year, r.type === 'tv' ? t('series') : t('movie'), r.originalTitle && r.originalTitle !== r.title ? r.originalTitle : ''].filter(Boolean).join(' · ')));
    const ov = r.overview || (r.overviewForeign ? t('No description in the chosen language.') : '');
    if (ov) body.append(el('p', 'overview', ov));
    if (mineLib.length) body.append(libChips(mineLib, r.title));
    let any = !!mineLib.length;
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

let searchSeq = 0;
async function search(q) {
  const seq = ++searchSeq;
  const p = prefs();
  W.query = q.trim();
  const err = $('#f-search .err') || $('#t-search .err');
  err.textContent = '';
  $('#results').textContent = t('Searching…');
  // Biblioteka równolegle z JustWatch – wyniki serwisów nie czekają na serwer domowy.
  const lib = runLibSearch();
  try {
    const d = await api('GET', `/v2/web/search?q=${encodeURIComponent(W.query)}&country=${p.region}&language=${encodeURIComponent(p.language)}`);
    if (seq !== searchSeq) return;
    W.results = d.results;
  } catch (e) {
    if (seq !== searchSeq) return;
    W.results = null;
    $('#results').textContent = '';
    err.textContent = errText(e.message);
    await lib;
    return;
  }
  renderResults();
}

// --- oceny IMDb i siatka odcinków serialu ---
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
  return Number(n).toLocaleString(prefs().language || undefined);
}

function imdbBadge(r) {
  const hasScore = Number(r.imdb) > 0;
  const clickable = r.type === 'tv' && !!r.imdbId;
  if (!hasScore && !clickable) return null;
  const node = clickable ? el('button', 'imdb-badge clickable') : el('span', 'imdb-badge');
  if (clickable) {
    node.type = 'button';
    node.title = t('Episode ratings');
    node.onclick = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      openEpisodesDialog(r);
    };
  }
  const top = el('span', 'imdb-top');
  top.append(el('span', 'imdb-star', '★'), el('span', 'imdb-val', hasScore ? fmtScore(r.imdb) : '—'));
  node.append(top);
  const sub = el('span', 'imdb-sub', clickable ? t('Episodes') + ' ▸' : 'IMDb');
  node.append(sub);
  return node;
}

let epSeq = 0;
async function openEpisodesDialog(item) {
  const seq = ++epSeq;
  const dlg = $('#ep-dlg');
  const box = $('#ep-body');
  box.textContent = '';
  box.append(el('div', 'ep-state', t('Loading episode ratings…')));
  if (!dlg.open) dlg.showModal();
  const p = prefs();
  let data;
  try {
    const qs = new URLSearchParams({ imdb: item.imdbId, country: p.region, language: p.language });
    if (item.id) qs.set('jw', item.id);
    data = await api('GET', `/v2/episodes?${qs}`);
  } catch (e) {
    if (seq !== epSeq) return;
    box.textContent = '';
    box.append(el('div', 'ep-state err', errText(e.message)));
    return;
  }
  if (seq !== epSeq) return;
  renderEpisodesDialog(item, data);
}

function renderEpisodesDialog(item, data) {
  const box = $('#ep-body');
  box.textContent = '';
  const seasons = (data?.seasons || []).filter((s) => s.episodes?.length);
  const side = el('aside', 'ep-side');
  const head = el('div', 'ep-side-head');
  head.append(posterBox(item.poster));
  const titleWrap = el('div', 'ep-side-title');
  titleWrap.append(el('h2', null, item.title));
  if (item.year) titleWrap.append(el('div', 'muted small', item.year));
  if (Number(item.imdb) > 0) {
    const sc = el('div', 'ep-overall');
    sc.append(el('span', 'imdb-star', '★'), el('strong', null, fmtScore(item.imdb)), el('span', 'muted small', item.imdbVotes ? ` (${fmtVotes(item.imdbVotes)})` : ' IMDb'));
    titleWrap.append(sc);
  }
  titleWrap.append(el('div', 'muted small ep-src', t('Ratings: {source}', { source: data?.source === 'tvmaze' ? 'TVMaze' : 'IMDb' })));
  head.append(titleWrap);
  side.append(head);

  const rated = [];
  for (const s of seasons) {
    for (const e of s.episodes) if (e.rating != null) rated.push({ season: s.season, ...e });
  }
  if (rated.length >= 2) {
    const byHigh = [...rated].sort((a, b) => b.rating - a.rating || b.votes - a.votes).slice(0, 3);
    const byLow = [...rated].sort((a, b) => a.rating - b.rating || b.votes - a.votes).slice(0, 3);
    const addRank = (heading, list) => {
      const sec = el('div', 'ep-rank');
      sec.append(el('div', 'ep-rank-h', heading));
      for (const e of list) {
        const row = el('div', 'ep-rank-row');
        row.append(
          el('span', `ep-rank-score ep-c-${epTier(e.rating)}`, fmtScore(e.rating)),
          el('span', 'ep-rank-name', `S${e.season}E${e.episode}${e.title ? ` ${e.title}` : ''}`),
        );
        sec.append(row);
      }
      side.append(sec);
    };
    addRank(t('Highest rated'), byHigh);
    addRank(t('Lowest rated'), byLow);
  }

  const main = el('div', 'ep-main');
  const legend = el('div', 'ep-legend');
  for (const tier of EP_TIERS) {
    const it = el('span', 'ep-leg-item');
    it.append(el('i', `ep-dot ep-c-${tier.id}`), el('span', null, tier.label()));
    legend.append(it);
  }
  main.append(legend);

  if (!seasons.length) {
    main.append(el('div', 'ep-state muted', t('No episode ratings available for this series.')));
    box.append(side, main);
    return;
  }

  const detail = el('div', 'ep-detail muted', t('Select an episode to see details.'));
  main.append(detail);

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

  const gridWrap = el('div', 'ep-grid-wrap');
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
    const table = el('table', 'ep-table');
    const thead = el('thead');
    const hrow = el('tr');
    hrow.append(el('th', 'ep-corner', ''));
    for (const s of seasons) hrow.append(el('th', 'ep-sh', `S${s.season}`));
    thead.append(hrow);
    table.append(thead);

    const tbody = el('tbody');
    for (let r = from; r < to; r++) {
      const tr = el('tr');
      tr.append(el('th', 'ep-eh', continuous ? `#${r + 1}` : `E${r + 1}`));
      for (let si = 0; si < seasons.length; si++) {
        const td = el('td');
        const ep = continuous ? seasons[si].episodes[r] : byMap[si].get(r + 1);
        if (ep) {
          const sNum = seasons[si].season;
          const btn = el('button', `ep-cell ep-c-${epTier(ep.rating)}`, fmtScore(ep.rating));
          btn.type = 'button';
          btn.title = `S${sNum}E${ep.episode}${ep.title ? ` · ${ep.title}` : ''}${ep.rating != null ? ` (${fmtScore(ep.rating)})` : ''}`;
          btn.onclick = () => showDetail(sNum, ep, btn);
          btn.onmouseenter = () => showDetail(sNum, ep, btn);
          td.append(btn);
        }
        tr.append(td);
      }
      tbody.append(tr);
    }
    table.append(tbody);
    gridWrap.textContent = '';
    gridWrap.append(table);
    gridWrap.scrollTop = 0;
  };

  if (pages > 1) {
    const pager = el('div', 'ep-pages');
    const prefix = continuous ? '#' : 'E';
    const btns = [];
    for (let p = 0; p < pages; p++) {
      const a = p * PAGE + 1;
      const b = Math.min(totalRows, (p + 1) * PAGE);
      const btn = el('button', 'ghost' + (p === 0 ? ' on' : ''), `${prefix}${a}–${b}`);
      btn.type = 'button';
      btn.onclick = () => {
        page = p;
        for (let k = 0; k < btns.length; k++) btns[k].classList.toggle('on', k === p);
        renderPage();
      };
      btns.push(btn);
      pager.append(btn);
    }
    main.append(pager);
  }
  renderPage();
  main.append(gridWrap);
  box.append(side, main);
}

$('#ep-close').onclick = () => $('#ep-dlg').close();
$('#ep-dlg').addEventListener('click', (ev) => { if (ev.target === $('#ep-dlg')) $('#ep-dlg').close(); });

// --- Na wieczór: losowanie i „dla dwojga” tylko z moich platform (zasady: shared/tonight.js na serwerze) ---
const TN = {
  opts: null, mode: 'random', picked: [null, null], deck: [], index: 0, loading: false, error: '', seq: 0,
  filter: { type: 'MOVIE', genres: [], years: 'any', length: 'any', subscriptionOnly: true },
};

const TN_KIND = { flatrate: 'Subscription', free: 'Free', ads: 'With ads', rent: 'Rent', buy: 'Buy' };

function tnChips(label, list, isOn, onPick) {
  const row = el('div', 'tn-group');
  const chips = el('div', 'tn-chips');
  for (const [k, name] of list) {
    const b = el('button', 'tn-chip' + (isOn(k) ? ' on' : ''), name);
    b.type = 'button';
    b.setAttribute('aria-pressed', isOn(k) ? 'true' : 'false');
    b.onclick = () => { onPick(k); renderTonight(); };
    chips.append(b);
  }
  row.append(el('span', 'label', label), chips);
  return row;
}

function tnField(i) {
  const box = el('div', 'tn-field');
  const picked = TN.picked[i];
  if (picked) {
    const row = el('div', 'tn-picked');
    row.append(posterBox(picked.poster), el('span', null, picked.title + (picked.year ? ` (${picked.year})` : '')));
    const change = el('button', 'ghost', t('Change'));
    change.type = 'button';
    change.onclick = () => { TN.picked[i] = null; renderTonight(); $(`#tn-q${i}`)?.focus(); };
    row.append(change);
    box.append(row);
    return box;
  }
  const input = el('input');
  input.id = `tn-q${i}`;
  input.type = 'search';
  input.autocomplete = 'off';
  input.maxLength = 100;
  input.placeholder = i === 0 ? t('First title (e.g. what you like)') : t('Second title (what the other person likes)');
  const list = el('div', 'tn-suggest');
  let timer;
  let seq = 0;
  input.oninput = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { list.textContent = ''; return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      const p = prefs();
      const d = await api('GET', `/v2/web/search?q=${encodeURIComponent(q)}&country=${p.region}&language=${encodeURIComponent(p.language)}`).catch(() => ({ results: [] }));
      if (my !== seq) return;
      list.textContent = '';
      for (const r of d.results.slice(0, 6)) {
        const b = el('button', 'tn-sugg');
        b.type = 'button';
        b.append(posterBox(r.poster), el('span', null, `${r.title}${r.year ? ` (${r.year})` : ''} · ${r.type === 'tv' ? t('series') : t('movie')}`));
        b.onclick = () => {
          TN.picked[i] = r;
          renderTonight();
          (i === 0 && !TN.picked[1] ? $('#tn-q1') : $('#tn-go'))?.focus();
        };
        list.append(b);
      }
    }, 350);
  };
  box.append(input, list);
  return box;
}

function tnGo(i) {
  TN.index = i;
  renderTonightDeck();
  $('#tn-deck .tn-card.top')?.focus();
}

function tnCard(c, i) {
  const r = c.title;
  const svc = c.offer?.serviceId && services[c.offer.serviceId];
  const url = c.offer?.url || (svc && searchUrlOf(svc, r.title));
  const top = i === TN.index;
  const card = el('div', 'tn-card' + (top ? ' top' : ''));
  card.style.setProperty('--k', String(i - TN.index));
  const openCard = () => {
    if (url && /^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
  };
  if (top && url) {
    card.setAttribute('role', 'link');
    card.onclick = (e) => { if (!e.target.closest('.imdb-badge')) openCard(); };
  } else if (!top) {
    card.onclick = () => tnGo(i);
  }
  if (top) {
    card.tabIndex = 0;
    card.onkeydown = (e) => {
      if (e.target !== card) return;
      const to = TN.index + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
      if (to !== TN.index && to >= 0 && to < TN.deck.length) { e.preventDefault(); tnGo(to); }
      else if (e.key === 'Enter' && url) { e.preventDefault(); openCard(); }
    };
  }
  const genre = (g) => { const n = TN.opts?.genres.find(([k]) => k === g)?.[1]; return n ? t(n) : null; };
  const body = el('div', 'body');
  if (c.both) body.append(el('span', 'tn-both', t('Suits you both')));
  const head = el('div', 'rhead');
  head.append(el('h3', null, r.title));
  const badge = imdbBadge(r);
  if (badge) head.append(badge);
  body.append(head, el('div', 'sub', [r.year, r.type === 'tv' ? t('series') : t('movie'), r.runtime ? `${r.runtime} min` : '',
    ...(r.genres || []).slice(0, 3).map(genre)].filter(Boolean).join(' · ')));
  const ov = r.overview || (r.overviewForeign ? t('No description in the chosen language.') : '');
  if (ov) body.append(el('p', 'overview', ov));
  if (c.offer) {
    const offer = el('div', 'tn-offer');
    // Bez linku w środku – cała karta jest linkiem.
    const name = el('span', 'chip mine');
    if (svc) name.append(logoEl(svc, 'logo xs'));
    name.append(el('span', null, svc ? svc.name : c.offer.name));
    offer.append(name, el('span', 'muted small', t(TN_KIND[c.offer.kind] || 'Subscription')));
    if (top && url) offer.append(el('span', 'muted small', t('Click to open')));
    body.append(offer);
  }
  card.append(posterBox(r.poster), body);
  return card;
}

function renderTonightDeck() {
  const box = $('#tn-deck');
  if (!box) return;
  const go = $('#tn-go');
  if (go) go.textContent = tnGoLabel();
  box.textContent = '';
  if (TN.loading) return box.append(el('p', 'muted', TN.mode === 'pair' ? t('Looking for titles you both may like…') : t('Drawing…')));
  if (TN.error) return box.append(el('p', 'err', TN.error));
  if (!TN.deck.length) return;
  // Wierzchnia karta i najwyżej 3 następne, wystające w prawo.
  const stack = el('div', 'tn-stack');
  for (let i = Math.min(TN.deck.length - 1, TN.index + 3); i >= TN.index; i--) stack.append(tnCard(TN.deck[i], i));
  const nav = el('div', 'row tn-nav');
  const prev = el('button', 'ghost', '← ' + t('Previous'));
  const next = el('button', 'ghost', t('Next') + ' →');
  prev.type = next.type = 'button';
  prev.disabled = TN.index === 0;
  next.disabled = TN.index >= TN.deck.length - 1;
  prev.onclick = () => tnGo(TN.index - 1);
  next.onclick = () => tnGo(TN.index + 1);
  nav.append(prev, el('span', 'muted', `${TN.index + 1} / ${TN.deck.length}`), next);
  box.append(stack, nav);
}

// Para tytułów i kryteria – ta sama co przy obecnej talii: przycisk daje inne propozycje.
// Filtr „Tylko polskie” działa tylko w polskim interfejsie (w innym języku go nie widać).
const tnPolish = () => !!TN.filter.polish && I18n.lang() === 'pl';
const tnPairKey = () => (TN.picked[0] && TN.picked[1] ? [TN.picked[0].id, TN.picked[1].id].sort().join('|') + JSON.stringify({ ...TN.filter, polish: tnPolish() }) : null);

function tnGoLabel() {
  if (TN.mode !== 'pair') return TN.deck.length ? t('Draw again') : t('Draw');
  return TN.deck.length && TN.pairKey && TN.pairKey === tnPairKey() ? t('Show other suggestions') : t('Find for us two');
}

async function tonightRun() {
  if (TN.mode === 'pair' && !(TN.picked[0] && TN.picked[1])) {
    TN.error = t('Pick both titles first.');
    return renderTonightDeck();
  }
  const my = ++TN.seq;
  const pairKey = TN.mode === 'pair' ? tnPairKey() : null;
  Object.assign(TN, { loading: true, error: '', deck: [], index: 0 });
  renderTonightDeck();
  const p = prefs();
  const f = TN.filter;
  const q = new URLSearchParams({
    mine: p.mine.filter((id) => services[id]).join(','), type: f.type, genres: f.genres.join(','), years: f.years, length: f.length,
    sub: f.subscriptionOnly ? '1' : '0', country: p.region, language: p.language,
  });
  if (tnPolish()) q.set('pl', '1');
  if (TN.mode === 'pair') {
    for (const [k, x] of [['a', TN.picked[0]], ['b', TN.picked[1]]]) {
      q.set(k, x.id);
      q.set('t' + k, x.title || '');
      q.set('o' + k, x.originalTitle || '');
      q.set('g' + k, (x.genres || []).join(','));
    }
  }
  try {
    const d = await api('GET', `/v2/web/tonight?${q}`);
    if (my !== TN.seq) return;
    TN.deck = d.cards;
    TN.pairKey = TN.deck.length ? pairKey : null;
    if (!TN.deck.length) TN.error = t('Nothing found on your platforms – loosen the criteria.');
  } catch (e) {
    if (my !== TN.seq) return;
    TN.error = errText(e.message);
  }
  TN.loading = false;
  renderTonightDeck();
  $('#tn-deck .tn-card.top')?.focus();
}

async function renderTonight() {
  if (!TN.opts) {
    try {
      TN.opts = await api('GET', '/v2/web/tonight/options');
    } catch (e) {
      $('#tonight').textContent = errText(e.message);
      return;
    }
  }
  const o = TN.opts;
  const f = TN.filter;
  const tr = (list) => list.map(([k, name]) => [k, t(name)]);
  const mine = prefs().mine.filter((id) => services[id]).map((id) => services[id].name);
  const box = $('#tonight');
  const focused = document.activeElement?.closest('#tonight') ? document.activeElement.textContent : null;
  box.textContent = '';
  box.append(el('p', 'muted', mine.length
    ? t('Draws only from your platforms: {list}.', { list: mine.join(', ') })
    : t('Tick your platforms in Settings first – the draw only uses those.')));
  box.append(tnChips(t('Mode'), [['random', t('Random pick')], ['pair', t('For two')]], (k) => TN.mode === k, (k) => {
    if (TN.mode !== k) { TN.mode = k; TN.deck = []; TN.index = 0; TN.error = ''; }
  }));
  if (TN.mode === 'pair') {
    const fields = el('div', 'tn-fields');
    fields.append(tnField(0), el('span', 'tn-plus', '+'), tnField(1));
    box.append(el('p', 'muted', t('Enter one title each – I’ll find 5 similar ones that may suit you both.')), fields);
  }
  box.append(tnChips(t('What'), tr(o.types), (k) => f.type === k, (k) => (f.type = k)));
  if (TN.mode === 'random') {
    box.append(tnChips(t('Genre'), tr(o.genres), (k) => f.genres.includes(k),
      (k) => (f.genres = f.genres.includes(k) ? f.genres.filter((g) => g !== k) : [...f.genres, k])));
  }
  box.append(tnChips(t('Years'), tr(o.years), (k) => f.years === k, (k) => (f.years = k)));
  if (f.type === 'MOVIE') box.append(tnChips(t('Length'), tr(o.lengths), (k) => f.length === k, (k) => (f.length = k)));
  box.append(tnChips(t('Offers'), [['sub', t('Subscription only')], ['all', t('Also rent and buy')]],
    (k) => f.subscriptionOnly === (k === 'sub'), (k) => (f.subscriptionOnly = k === 'sub')));
  if (I18n.lang() === 'pl') {
    box.append(tnChips(t('Origin'), [['any', t('Any country')], ['pl', t('Polish only')]],
      (k) => !!f.polish === (k === 'pl'), (k) => (f.polish = k === 'pl')));
  }
  const go = el('button', 'primary', tnGoLabel());
  go.id = 'tn-go';
  go.type = 'button';
  go.disabled = !mine.length;
  go.onclick = tonightRun;
  const deck = el('div');
  deck.id = 'tn-deck';
  const actions = el('div', 'row tn-actions');
  actions.append(go);
  box.append(actions, deck);
  renderTonightDeck();
  if (focused) [...box.querySelectorAll('.tn-chip')].find((b) => b.textContent === focused)?.focus();
}

// --- ustawienia wspólne z aplikacjami ---
// --- własny Jellyfin: logowanie wpisane tutaj (bez komputera) ---
// Zapis jak na komputerze (desktop/src/main/library.js knownAuth): adres w s:serviceUrl:jellyfin,
// token w x:lib:jellyfin zaszyfrowany kluczem konta – telefon, TV i komputer szukają z nim w bibliotece.
const JF_AUTH = 'MediaBrowser Client="WatchMeVod", Device="WatchMeVod web", DeviceId="watchmevod-web", Version="1"';

function jfUrls() {
  const v = val('s:serviceUrl:jellyfin');
  const o = typeof v === 'string' ? { local: v } : v || {};
  return { local: normalizeServerUrl(o.local) || '', remote: normalizeServerUrl(o.remote) || '' };
}

function renderLibSetup() {
  const u = jfUrls();
  const signed = !!val('x:lib:jellyfin');
  const address = [u.local, u.remote].filter(Boolean).join(' · ');
  $('#lib-status').textContent = signed
    ? t('Connected: {address}', { address: address || '–' })
    : address ? t('Address: {address} – not signed in yet.', { address }) : t('Not connected.');
  $('#lib-connect').textContent = signed ? t('Change') : t('Connect Jellyfin');
  $('#lib-forget').hidden = !signed;
}

function openLibDialog() {
  const u = jfUrls();
  $('#lib-local').value = u.local;
  $('#lib-remote').value = u.remote;
  $('#lib-local').placeholder = '192.168.1.20:8096'; // przykłady, bez tłumaczenia
  $('#lib-remote').placeholder = 'https://jellyfin.example.com';
  for (const id of ['#lib-user', '#lib-pass', '#lib-acct']) $(id).value = '';
  $('#lib-acct-row').hidden = !!dataKey();
  $('#lib-err').textContent = '';
  $('#lib-dlg').showModal();
  (u.local || u.remote ? $('#lib-user') : $('#lib-local')).focus();
}

async function jfSignIn(bases, user, pass) {
  let last = 'lib_unreachable';
  for (const base of bases) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    let r;
    try {
      r = await fetch(`${base}/Users/AuthenticateByName`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: JF_AUTH },
        body: JSON.stringify({ Username: user, Pw: pass }),
        referrerPolicy: 'no-referrer',
        signal: ctl.signal,
      });
    } catch {
      continue; // w domu nie odpowiada – następny adres
    } finally {
      clearTimeout(timer);
    }
    if (r.status === 401 || r.status === 403) throw new Error('lib_bad_login');
    const d = r.ok ? await r.json().catch(() => null) : null;
    if (!d?.AccessToken || !d.User?.Id) {
      last = 'lib_not_jellyfin';
      continue;
    }
    return { token: d.AccessToken, userId: d.User.Id, serverId: d.ServerId || d.User.ServerId || '' };
  }
  throw new Error(last);
}

// Adres (s:serviceUrl:<id>) i logowanie zaszyfrowane kluczem konta (x:lib:<id>) – jak desktop knownAuth.
async function saveLib(id, local, remote, auth) {
  W.libContAt = 0; // „Oglądaj dalej” pobierze się od nowa
  const k = 'x:lib:' + id;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await WmvCrypto.seal(dataKey(), iv, new TextEncoder().encode(JSON.stringify(auth)), k);
  await putRecs([
    { k: 's:serviceUrl:' + id, v: { ...(local ? { local } : {}), ...(remote ? { remote } : {}) } },
    { k, v: { v: 1, at: Date.now(), iv: WmvCrypto.b64u.enc(iv), ct: WmvCrypto.b64u.enc(ct) } },
  ], { throwOnError: true });
}

async function saveLibDialog() {
  const raw = { local: $('#lib-local').value.trim(), remote: $('#lib-remote').value.trim() };
  const local = raw.local ? normalizeServerUrl(raw.local) : null;
  const remote = raw.remote ? normalizeServerUrl(raw.remote) : null;
  if ((raw.local && !local) || (raw.remote && !remote)) throw new Error('lib_bad_address');
  if (!local && !remote) throw new Error('lib_no_address');
  const all = (LOCAL_HOST.test(location.hostname) ? [local, remote] : [remote, local]).filter(Boolean);
  const bases = location.protocol === 'https:' ? all.filter((b) => b.startsWith('https:')) : all;
  if (!bases.length) throw new Error('lib_https_only');
  if (!dataKey() && !(await keepKey($('#lib-acct').value))) throw new Error('lib_bad_account');
  const a = await jfSignIn(bases, $('#lib-user').value.trim(), $('#lib-pass').value);
  await saveLib('jellyfin', local, remote, { kind: 'jellyfin', ...a });
  $('#lib-dlg').close();
  toast(t('Jellyfin connected. The search on all your devices now also looks in your library.'));
  renderSettings();
}

$('#lib-connect').onclick = () => openLibDialog();
$('#lib-cancel').onclick = () => $('#lib-dlg').close();
$('#lib-forget').onclick = async () => {
  if (!(await ask(t('Forget the Jellyfin sign-in on all your devices? The search stops looking in your library until you connect it again.'), { ok: t('Forget') }))) return;
  await putRecs([{ k: 'x:lib:jellyfin', del: true }]);
  renderSettings();
};
$('#lib-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('#lib-err').textContent = '';
  const btn = $('#lib-ok');
  btn.disabled = true;
  try {
    await saveLibDialog();
  } catch (e) {
    $('#lib-err').textContent = errText(e.message);
  } finally {
    btn.disabled = false;
  }
});

// --- Plex bez komputera: PIN plex.tv (logowanie na stronie Plex, panel nie widzi hasła) ---
// Ta sama droga co android-tv/core/.../PlexLogin.kt. WMV_PLEX_TV – tylko dla testów.
const plexTv = () => window.WMV_PLEX_TV || 'https://plex.tv';
let plexRun = 0;

function plexClientId() {
  let id = localStorage.getItem('wmv.plexClient');
  if (!id) {
    id = 'wmv-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('wmv.plexClient', id);
  }
  return id;
}

async function plexApi(method, path, token) {
  const headers = { accept: 'application/json', 'x-plex-product': 'WatchMeVod', 'x-plex-client-identifier': plexClientId() };
  if (token) headers['x-plex-token'] = token;
  const r = await fetch(plexTv() + path, { method, headers, referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(r.status === 401 ? 'plex_denied' : 'plex_network');
  return r.json();
}

// Serwery z /api/v2/resources: najpierw własne; w domu http na adres lokalny, poza domem https serwera (bez przekaźnika).
function plexServers(list, accountToken) {
  return (Array.isArray(list) ? list : [])
    .filter((r) => String(r.provides || '').split(',').includes('server') && r.clientIdentifier)
    .map((r) => {
      const conns = (r.connections || []).filter((c) => !c.relay && !c.IPv6);
      const lc = conns.find((c) => c.local && c.address);
      const rc = conns.find((c) => !c.local && /^https:\/\//.test(c.uri || ''));
      return {
        name: r.name || 'Plex', machine: r.clientIdentifier, token: r.accessToken || accountToken, owned: !!r.owned,
        local: lc ? `http://${lc.address}:${lc.port || 32400}` : null, remote: rc ? rc.uri.replace(/\/+$/, '') : null,
      };
    })
    .filter((s) => s.local || s.remote)
    .sort((a, b) => Number(b.owned) - Number(a.owned));
}

function plexWaiting(url) {
  $('#plex-wait').hidden = !url;
  $('#plex-cancel').hidden = !url;
  $('#plex-connect').disabled = !!url;
  if (url) $('#plex-link').href = url;
}

async function connectPlex() {
  const run = ++plexRun;
  if (!dataKey()) {
    const pw = await ask(t('Your WatchMeVod account password (it stays in this browser tab):'), { input: true, ok: t('Unlock') });
    if (!pw) return;
    if (!(await keepKey(pw))) return toast(t('Wrong WatchMeVod account password.'));
  }
  const win = window.open('', '_blank'); // jeszcze w geście kliknięcia – inaczej przeglądarka zablokuje kartę
  let navigated = false;
  try {
    const pin = await plexApi('POST', '/api/v2/pins?strong=true');
    const url = `https://app.plex.tv/auth#?clientID=${encodeURIComponent(plexClientId())}&code=${encodeURIComponent(pin.code)}&context%5Bdevice%5D%5Bproduct%5D=WatchMeVod`;
    if (win) {
      win.opener = null;
      win.location.href = url;
      navigated = true;
    }
    plexWaiting(url);
    const until = Date.now() + 10 * 60e3;
    let token = null;
    while (!token && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 2000));
      if (run !== plexRun) return;
      token = (await plexApi('GET', `/api/v2/pins/${encodeURIComponent(pin.id)}`).catch(() => ({}))).authToken || null;
    }
    if (!token) throw new Error('plex_expired');
    const s = plexServers(await plexApi('GET', '/api/v2/resources?includeHttps=1&includeRelay=0', token), token)[0];
    if (!s) throw new Error('plex_no_server');
    await saveLib('plex', s.local, s.remote, { kind: 'plex', token: s.token, machine: s.machine });
    toast(t('Plex connected: {name}. The search on all your devices now also looks in your library.', { name: s.name }));
  } catch (e) {
    if (win && !win.closed && !navigated) try { win.close(); } catch { /* okno już nawigowało */ }
    if (run === plexRun) toast(errText(e.message === 'Failed to fetch' ? 'plex_network' : e.message));
  } finally {
    if (run === plexRun) {
      plexWaiting(null);
      renderSettings();
    }
  }
}

$('#plex-connect').onclick = () => connectPlex();
$('#plex-cancel').onclick = () => {
  plexRun++;
  plexWaiting(null);
};
$('#plex-forget').onclick = async () => {
  if (!(await ask(t('Forget the Plex sign-in on all your devices? The search stops looking in your library until you connect it again.'), { ok: t('Forget') }))) return;
  await putRecs([{ k: 'x:lib:plex', del: true }]);
  renderSettings();
};

function renderPlexSetup() {
  const v = val('s:serviceUrl:plex');
  const o = typeof v === 'string' ? { local: v } : v || {};
  const address = [normalizeServerUrl(o.local), normalizeServerUrl(o.remote)].filter(Boolean).join(' · ');
  const signed = !!val('x:lib:plex');
  $('#plex-status').textContent = signed ? t('Connected: {address}', { address: address || '–' }) : t('Not connected.');
  $('#plex-connect').textContent = signed ? t('Change') : t('Connect Plex');
  $('#plex-forget').hidden = !signed;
}

function renderSettings() {
  const p = prefs();
  renderSiteList();
  renderLibSetup();
  renderPlexSetup();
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
  if (!(await putRecs([{ k: 's:region', v: e.target.value }]))) return renderSettings();
  W.results = null;
  toast(t('Region saved'));
};
$('#language').onchange = async (e) => {
  if (!(await putRecs([{ k: 's:language', v: e.target.value }]))) return renderSettings();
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
$('#with-lib').onchange = (e) => {
  localStorage.setItem(WITH_LIB, e.target.checked ? '1' : '0');
  runLibSearch();
};

// Wejście na zakładkę: dociągnięcie zmian z innych urządzeń, potem widok.
async function watchRender(tab) {
  await loadServices();
  try {
    await syncRecs();
  } catch (e) {
    if (!W.loaded) {
      const box = tab === 'start' ? $('#continue') : tab === 'search' ? $('#results') : tab === 'tonight' ? $('#tonight') : $('#mine-pick');
      box.textContent = errText(e.message);
      return;
    }
  }
  if (currentTab !== tab) return;
  if (tab === 'start') return renderStart();
  if (tab === 'tonight') return renderTonight();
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
