// SPDX-License-Identifier: GPL-3.0-or-later
// Panel serwera synchronizacji: konto, urządzenia, łączenie telewizora, podgląd „Oglądaj dalej”.
'use strict';

const $ = (s) => document.querySelector(s);
const TOKEN = 'wmv.token';
let token = localStorage.getItem(TOKEN);
let me = null;
let services = {};
let pendingLink = null;

const ERRORS = {
  bad_credentials: 'Zła nazwa konta albo hasło.',
  too_many_attempts: 'Za dużo nieudanych prób. Spróbuj za 15 minut.',
  weak_password: 'Hasło musi mieć co najmniej 8 znaków.',
  bad_username: 'Nazwa konta: litery, cyfry, kropka, myślnik lub podkreślnik (do 40 znaków).',
  user_exists: 'Takie konto już istnieje.',
  bad_code: 'Nie ma takiego kodu albo wygasł. Sprawdź kod na telewizorze.',
  already_setup: 'Konto administratora już istnieje – zaloguj się.',
  cannot_delete_self: 'Nie możesz usunąć własnego konta.',
  network: 'Brak połączenia z serwerem.',
};
const errText = (e) => ERRORS[e] || (/\s/.test(e) ? e : `Błąd: ${e}`);

async function api(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  let r;
  try {
    r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('network');
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && token) {
    setToken(null);
    route();
  }
  if (!r.ok) throw new Error(data.error || String(r.status));
  return data;
}

function setToken(t) {
  token = t;
  if (t) localStorage.setItem(TOKEN, t);
  else localStorage.removeItem(TOKEN);
}

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 2600);
}

function ask(text, { input = false, ok = 'OK' } = {}) {
  const dlg = $('#dlg');
  $('#dlg-text').textContent = text;
  $('#dlg-ok').textContent = ok;
  const inp = $('#dlg-input');
  inp.hidden = !input;
  inp.value = '';
  dlg.showModal();
  if (input) inp.focus();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes' ? (input ? inp.value : true) : null), { once: true });
  });
}

function show(view) {
  for (const id of ['v-setup', 'v-login', 'v-main']) $('#' + id).hidden = id !== view;
}

const deviceName = () => {
  const ua = navigator.userAgent;
  const b = /Firefox/.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'przeglądarka';
  return `Panel www (${b})`;
};

// --- ekrany ---
async function route() {
  const m = /#link=([0-9A-Za-z-]+)/.exec(location.hash);
  if (m) {
    pendingLink = m[1];
    history.replaceState(null, '', '/');
  }
  let info;
  try {
    info = await api('GET', '/v2/info');
  } catch {
    show('v-login');
    $('#f-login .err').textContent = errText('network');
    return;
  }
  document.title = info.name && info.name !== 'WatchMeVod' ? `${info.name} – WatchMeVod Sync` : 'WatchMeVod Sync';
  if (info.setup) return show('v-setup');
  if (!token) {
    $('#login-link-hint').hidden = !pendingLink;
    $('#who').hidden = true;
    return show('v-login');
  }
  try {
    me = await api('GET', '/v2/me');
  } catch {
    return show('v-login');
  }
  $('#who').hidden = false;
  $('#who-name').textContent = me.user.name;
  $('#tab-users').hidden = !me.user.admin;
  $('#pass-warn').hidden = !!crypto.subtle;
  show('v-main');
  loadServices();
  renderTab(currentTab);
  if (pendingLink) {
    const code = pendingLink;
    pendingLink = null;
    linkDevice(code);
  }
}

let currentTab = 'continue';
function renderTab(tab) {
  currentTab = tab;
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const t of ['continue', 'devices', 'account', 'users']) $('#t-' + t).hidden = t !== tab;
  if (tab === 'continue') renderContinue();
  if (tab === 'devices') renderDevices();
  if (tab === 'users') renderUsers();
}

async function loadServices() {
  if (Object.keys(services).length) return;
  try {
    const d = await (await fetch('/services.json')).json();
    services = Object.fromEntries(d.services.map((s) => [s.id, s]));
  } catch { /* nazwy serwisów zostaną jako identyfikatory */ }
}

// --- Oglądaj dalej: ten sam algorytm co w aplikacjach (desktop/src/main/continue.js) ---
function continueList(recs, limit = 30) {
  const val = (k, d) => (recs[k] && !recs[k].del ? recs[k].v : d);
  const n = Number(val('s:continuePerService', 3));
  const perServiceMax = Number.isInteger(n) && n >= 1 && n <= 5 ? n : 3;
  const all = [];
  const hidden = {};
  for (const r of Object.values(recs)) {
    if (r.del) continue;
    if (r.k.startsWith('c:') && val('s:continueHistory', true) !== false) all.push({ ...r.v, key: r.k.slice(2), source: 'history' });
    if (r.k.startsWith('i:') && val('s:continueAccount:' + r.k.slice(2), true) !== false) {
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

async function renderContinue() {
  const box = $('#continue');
  box.textContent = 'Wczytywanie…';
  let data;
  try {
    data = await api('POST', '/v2/sync', { cursor: 0, changes: [] });
  } catch (e) {
    box.textContent = errText(e.message);
    return;
  }
  await loadServices();
  const recs = Object.fromEntries(data.changes.map((r) => [r.k, r]));
  const items = continueList(recs);
  box.textContent = '';
  if (!items.length) {
    box.textContent = 'Pusto. Lista pojawi się, gdy komputer z WatchMeVod wyśle to, co oglądasz.';
    return;
  }
  for (const it of items) {
    const a = document.createElement('a');
    a.className = 'tile';
    a.href = /^https:\/\//.test(it.url) ? it.url : '#';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    const img = document.createElement('div');
    img.className = 'img';
    const svc = services[it.serviceId];
    if (/^https:\/\//.test(it.image || '')) img.style.backgroundImage = `url("${it.image.replace(/["\\]/g, '')}")`;
    else img.textContent = svc?.name || it.serviceId;
    const bar = document.createElement('div');
    bar.className = 'bar';
    if (it.progress != null) {
      const i = document.createElement('i');
      i.style.width = `${Math.round(it.progress * 100)}%`;
      bar.append(i);
    }
    const meta = document.createElement('div');
    meta.className = 'meta';
    const t = document.createElement('div');
    t.className = 't';
    t.textContent = it.title || svc?.name || it.serviceId;
    const s = document.createElement('div');
    s.className = 's';
    s.textContent = [svc?.name || it.serviceId, it.subtitle].filter(Boolean).join(' · ');
    meta.append(t, s);
    a.append(img, bar, meta);
    box.append(a);
  }
}

// --- urządzenia ---
const KIND = { pc: 'komputer', tv: 'telewizor', phone: 'telefon', web: 'panel www' };
const fmt = (t) => (t ? new Date(t).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' }) : '–');

async function renderDevices() {
  const ul = $('#devices');
  try {
    me = await api('GET', '/v2/me');
  } catch (e) {
    ul.textContent = errText(e.message);
    return;
  }
  ul.textContent = '';
  for (const d of me.devices.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0))) {
    const li = document.createElement('li');
    const g = document.createElement('div');
    g.className = 'grow';
    const n = document.createElement('div');
    n.textContent = d.name;
    const b = document.createElement('span');
    b.className = 'badge';
    b.textContent = d.current ? 'ta przeglądarka' : KIND[d.kind] || d.kind;
    n.append(b);
    const s = document.createElement('div');
    s.className = 'sub';
    s.textContent = `Ostatnio: ${fmt(d.lastSeen)} · dodane ${fmt(d.createdAt)}`;
    g.append(n, s);
    const del = document.createElement('button');
    del.className = 'danger ghost';
    del.textContent = d.current ? 'Wyloguj' : 'Usuń';
    del.onclick = async () => {
      if (!(await ask(`Wylogować „${d.name}”? Urządzenie przestanie się synchronizować, dopóki nie zalogujesz go ponownie.`, { ok: 'Wyloguj' }))) return;
      await api('DELETE', `/v2/devices/${d.id}`);
      if (d.current) {
        setToken(null);
        return route();
      }
      renderDevices();
    };
    li.append(g, del);
    ul.append(li);
  }
}

async function linkDevice(code) {
  $('#link-err').textContent = '';
  try {
    const d = await api('POST', '/v2/link/check', { userCode: code });
    if (!(await ask(`Połączyć urządzenie „${d.deviceName}” z kontem ${me.user.name}?`, { ok: 'Połącz' }))) return;
    await api('POST', '/v2/link/approve', { userCode: code });
    toast(`Połączono: ${d.deviceName}`);
    $('#f-link').reset();
    renderTab('devices');
  } catch (e) {
    renderTab('devices');
    $('#link-err').textContent = errText(e.message);
  }
}

// --- konta domowników ---
async function renderUsers() {
  const ul = $('#users');
  let d;
  try {
    d = await api('GET', '/v2/admin/users');
  } catch (e) {
    ul.textContent = errText(e.message);
    return;
  }
  ul.textContent = '';
  for (const u of d.users) {
    const li = document.createElement('li');
    const g = document.createElement('div');
    g.className = 'grow';
    const n = document.createElement('div');
    n.textContent = u.name;
    if (u.admin) {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = 'administrator';
      n.append(b);
    }
    const s = document.createElement('div');
    s.className = 'sub';
    s.textContent = `Urządzeń: ${u.devices} · od ${fmt(u.createdAt)}`;
    g.append(n, s);
    const reset = document.createElement('button');
    reset.className = 'ghost';
    reset.textContent = 'Nowe hasło';
    reset.onclick = async () => {
      const p = await ask(`Nowe hasło dla ${u.name}. Zapisane logowania do serwisów tego konta przepadną (zaszyfrowane starym hasłem).`, { input: true, ok: 'Ustaw' });
      if (!p) return;
      try {
        await api('POST', `/v2/admin/users/${u.id}/password`, { password: p });
        toast('Hasło zmienione');
      } catch (e) {
        $('#user-err').textContent = errText(e.message);
      }
    };
    li.append(g, reset);
    if (u.id !== me.user.id) {
      const del = document.createElement('button');
      del.className = 'danger ghost';
      del.textContent = 'Usuń';
      del.onclick = async () => {
        if (!(await ask(`Usunąć konto ${u.name} razem z jego danymi synchronizacji?`, { ok: 'Usuń' }))) return;
        await api('DELETE', `/v2/admin/users/${u.id}`);
        renderUsers();
      };
      li.append(del);
    }
    ul.append(li);
  }
}

// --- klucz logowań: przepakowanie przy zmianie hasła (tylko w bezpiecznym kontekście: HTTPS / localhost) ---
const b64u = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

async function kek(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function rewrap(ring, oldPass, newPass) {
  const aad = new TextEncoder().encode('wmv-keyring');
  const oldKey = await kek(oldPass, b64u.dec(ring.salt), ring.iter);
  const dek = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.dec(ring.iv), additionalData: aad }, oldKey, b64u.dec(ring.ct));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const iter = 600000;
  const newKey = await kek(newPass, salt, iter);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, newKey, dek);
  return { v: 1, salt: b64u.enc(salt), iter, iv: b64u.enc(iv), ct: b64u.enc(ct) };
}

// --- formularze ---
function form(sel, fn) {
  const f = $(sel);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = f.querySelector('.err') || f.nextElementSibling;
    if (err) err.textContent = '';
    const btn = f.querySelector('button.primary');
    btn.disabled = true;
    try {
      await fn(Object.fromEntries(new FormData(f)), f);
    } catch (e) {
      if (err) err.textContent = errText(e.message);
    } finally {
      btn.disabled = false;
    }
  });
}

form('#f-setup', async (v) => {
  if (v.password !== v.password2) throw new Error('Hasła się różnią.');
  const r = await api('POST', '/v2/setup', { username: v.username, password: v.password, deviceName: deviceName(), kind: 'web' });
  setToken(r.token);
  route();
});

form('#f-login', async (v, f) => {
  const r = await api('POST', '/v2/login', { username: v.username, password: v.password, deviceName: deviceName(), kind: 'web' });
  setToken(r.token);
  f.reset();
  route();
});

form('#f-link', async (v) => linkDevice(v.code));

form('#f-pass', async (v, f) => {
  if (v.new !== v.new2) throw new Error('Hasła się różnią.');
  const body = { oldPassword: v.old, newPassword: v.new };
  const { keyring } = await api('GET', '/v2/keyring');
  if (keyring && crypto.subtle) {
    try {
      body.keyring = await rewrap(keyring, v.old, v.new);
    } catch {
      throw new Error('bad_credentials');
    }
  }
  await api('POST', '/v2/password', body);
  f.reset();
  toast('Hasło zmienione. Inne urządzenia pozostają zalogowane.');
});

form('#f-user', async (v, f) => {
  await api('POST', '/v2/admin/users', { username: v.username, password: v.password, admin: v.admin === 'on' });
  f.reset();
  toast('Konto dodane');
  renderUsers();
});

$('#logout').onclick = async () => {
  try {
    await api('POST', '/v2/logout', {});
  } catch { /* token i tak usuwamy */ }
  setToken(null);
  route();
};

for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => renderTab(b.dataset.tab);
window.addEventListener('hashchange', route);
route();
