// SPDX-License-Identifier: GPL-3.0-or-later
// Panel serwera synchronizacji: konto, urządzenia, łączenie telewizora, konta domowników.
// Start, wyszukiwarka i ustawienia (WatchMeVod w przeglądarce): watch.js.
'use strict';

// Teksty po angielsku, polski słownik w pl.js. Język: localStorage „wmv.lang” (system/pl/en).
const { t } = window.I18n;
const LANG = 'wmv.lang';
document.documentElement.lang = I18n.setLang(I18n.resolve(localStorage.getItem(LANG) || 'system', navigator.language));
I18n.applyDom(document);

const $ = (s) => document.querySelector(s);
const TOKEN = 'wmv.token';
const DEK = 'wmv.dek'; // klucz danych konta na czas karty (keepKey)
let token = localStorage.getItem(TOKEN);
let me = null;
let services = {};
let pendingLink = null;

const ERRORS = {
  bad_credentials: 'Wrong account name or password.',
  too_many_attempts: 'Too many failed attempts. Try again in 15 minutes.',
  weak_password: 'The password must have at least 8 characters.',
  bad_username: 'Account name: letters, digits, dot, hyphen or underscore (up to 40 characters).',
  user_exists: 'That account already exists.',
  bad_code: 'No such code, or it has expired. Check the code on the TV.',
  already_setup: 'The admin account already exists – sign in.',
  cannot_delete_self: 'You can’t delete your own account.',
  network: 'No connection to the server.',
  password_mismatch: 'The passwords don’t match.',
  no_platforms: 'Tick your platforms in Settings first – the draw only uses those.',
};
const errText = (e) => (ERRORS[e] ? t(ERRORS[e]) : /\s/.test(e) ? e : t('Error: {e}', { e }));

async function api(method, path, body, { timeout = 25e3 } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl && timeout > 0 ? setTimeout(() => ctl.abort(), timeout) : null;
  let r;
  try {
    r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl?.signal });
  } catch {
    throw new Error('network');
  } finally {
    if (timer) clearTimeout(timer);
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
  if (!t) sessionStorage.removeItem(DEK);
  token = t;
  if (t) localStorage.setItem(TOKEN, t);
  else localStorage.removeItem(TOKEN);
  watchReset();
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
  dlg.returnValue = '';
  dlg.showModal();
  if (input) inp.focus();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'yes' ? (input ? inp.value : true) : null), { once: true });
  });
}
$('#dlg-cancel').onclick = () => $('#dlg').close('no');

function show(view) {
  for (const id of ['v-setup', 'v-login', 'v-main']) $('#' + id).hidden = id !== view;
}

const deviceName = () => {
  const ua = navigator.userAgent;
  const b = /Firefox/.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'browser';
  return `Web panel (${b})`;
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
  document.title = info.name && info.name !== 'WatchMeVod' ? `${info.name} – WatchMeVod` : 'WatchMeVod';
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
  show('v-main');
  loadServices();
  renderTab(currentTab);
  if (pendingLink) {
    const code = pendingLink;
    pendingLink = null;
    linkDevice(code);
  }
}

let currentTab = 'start';
function renderTab(tab) {
  currentTab = tab;
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const t of ['start', 'tonight', 'search', 'settings', 'devices', 'account', 'users']) $('#t-' + t).hidden = t !== tab;
  if (tab === 'start' || tab === 'tonight' || tab === 'search' || tab === 'settings') watchRender(tab);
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

// --- urządzenia ---
const KIND = { pc: 'computer', tv: 'TV', phone: 'phone', web: 'web panel' };
const fmt = (ms) => (ms ? new Date(ms).toLocaleString(I18n.locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '–');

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
    b.textContent = d.current ? t('this browser') : KIND[d.kind] ? t(KIND[d.kind]) : d.kind;
    n.append(b);
    const s = document.createElement('div');
    s.className = 'sub';
    s.textContent = t('Last seen: {last} · added {added}', { last: fmt(d.lastSeen), added: fmt(d.createdAt) });
    g.append(n, s);
    const del = document.createElement('button');
    del.className = 'danger ghost';
    del.textContent = d.current ? t('Sign out') : t('Remove');
    del.onclick = async () => {
      if (!(await ask(t('Sign out “{name}”? The device stops syncing until you sign it in again.', { name: d.name }), { ok: t('Sign out') }))) return;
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
    const q = { device: d.deviceName, name: me.user.name };
    // Urządzenie z kluczem publicznym (TV od 26.18.0) może dostać klucz konta – wtedy otworzy logowania z komputera
    // (Plex/Jellyfin w wyszukiwarce, własne strony). Bez klucza w tej karcie pytamy o hasło; puste = bez logowań.
    if (d.pub && !dataKey()) {
      for (;;) {
        const pw = await ask(t('Connect the device “{device}” to the account {name}? Type your account password to also pass it your sign-ins from the computer (Plex / Jellyfin in search, your sites) – or leave it empty.', q), { input: true, ok: t('Connect') });
        if (pw === null) return;
        if (!pw || (await keepKey(pw))) break;
        toast(t('Wrong account name or password.'));
      }
    } else if (!(await ask(t('Connect the device “{device}” to the account {name}?', q), { ok: t('Connect') }))) return;
    const dek = d.pub ? dataKey() : null;
    const key = dek ? await WmvCrypto.linkSeal(dek, d.pub, d.userCode || code) : undefined;
    await api('POST', '/v2/link/approve', { userCode: code, key });
    toast(key ? t('Connected with your sign-ins: {device}', { device: d.deviceName }) : t('Connected: {device}', { device: d.deviceName }));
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
      b.textContent = t('administrator');
      n.append(b);
    }
    const s = document.createElement('div');
    s.className = 'sub';
    s.textContent = t('Devices: {n} · since {since}', { n: u.devices, since: fmt(u.createdAt) });
    g.append(n, s);
    const reset = document.createElement('button');
    reset.className = 'ghost';
    reset.textContent = t('New password');
    reset.onclick = async () => {
      const p = await ask(t('New password for {name}. The saved service sign-ins of this account will be lost (they are encrypted with the old password).', { name: u.name }), { input: true, ok: t('Set') });
      if (!p) return;
      try {
        await api('POST', `/v2/admin/users/${u.id}/password`, { password: p });
        toast(t('Password changed'));
      } catch (e) {
        $('#user-err').textContent = errText(e.message);
      }
    };
    li.append(g, reset);
    if (u.id !== me.user.id) {
      const del = document.createElement('button');
      del.className = 'danger ghost';
      del.textContent = t('Remove');
      del.onclick = async () => {
        if (!(await ask(t('Delete the account {name} together with its sync data?', { name: u.name }), { ok: t('Remove') }))) return;
        await api('DELETE', `/v2/admin/users/${u.id}`);
        renderUsers();
      };
      li.append(del);
    }
    ul.append(li);
  }
}

// --- klucz logowań (wmv-crypto.js: crypto.subtle przez HTTPS, czysty JS po http w domu) ---
async function rewrap(ring, oldPass, newPass) {
  const dek = await WmvCrypto.unwrapKeyring(ring, oldPass);
  return WmvCrypto.wrapKeyring(dek, newPass, 600000);
}

// Klucz danych konta na czas tej karty (sessionStorage znika po zamknięciu przeglądarki) – potrzebny,
// żeby odczytać i zapisać logowanie do Plex/Jellyfin (x:lib:<id>). Serwer go nie widzi.
// Konto bez komputera nie ma jeszcze klucza: panel zakłada go sam (serwer sprawdza, że hasło jest właściwe).
async function keepKey(password) {
  try {
    let { keyring } = await api('GET', '/v2/keyring');
    if (!keyring) {
      const dek = crypto.getRandomValues(new Uint8Array(32));
      try {
        await api('PUT', '/v2/keyring', { keyring: await WmvCrypto.wrapKeyring(dek, password, 600000), password });
        sessionStorage.setItem(DEK, WmvCrypto.b64u.enc(dek));
        return true;
      } catch (e) {
        if (e.message !== 'keyring_exists') return false;
        ({ keyring } = await api('GET', '/v2/keyring')); // w tej chwili założyło go inne urządzenie
      }
    }
    sessionStorage.setItem(DEK, WmvCrypto.b64u.enc(await WmvCrypto.unwrapKeyring(keyring, password)));
    return true;
  } catch {
    return false;
  }
}

function dataKey() {
  const v = sessionStorage.getItem(DEK);
  return v ? WmvCrypto.b64u.dec(v) : null;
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
  if (v.password !== v.password2) throw new Error('password_mismatch');
  const r = await api('POST', '/v2/setup', { username: v.username, password: v.password, deviceName: deviceName(), kind: 'web' });
  setToken(r.token);
  await keepKey(v.password);
  route();
});

form('#f-login', async (v, f) => {
  const r = await api('POST', '/v2/login', { username: v.username, password: v.password, deviceName: deviceName(), kind: 'web' });
  setToken(r.token);
  await keepKey(v.password);
  f.reset();
  route();
});

form('#f-link', async (v) => linkDevice(v.code));

form('#f-pass', async (v, f) => {
  if (v.new !== v.new2) throw new Error('password_mismatch');
  const body = { oldPassword: v.old, newPassword: v.new };
  const { keyring } = await api('GET', '/v2/keyring');
  if (keyring) {
    try {
      body.keyring = await rewrap(keyring, v.old, v.new);
    } catch {
      throw new Error('bad_credentials');
    }
  }
  await api('POST', '/v2/password', body);
  f.reset();
  toast(t('Password changed. Other devices stay signed in.'));
});

form('#f-user', async (v, f) => {
  await api('POST', '/v2/admin/users', { username: v.username, password: v.password, admin: v.admin === 'on' });
  f.reset();
  toast(t('Account added'));
  renderUsers();
});

$('#logout').onclick = async () => {
  try {
    await api('POST', '/v2/logout', {});
  } catch { /* token i tak usuwamy */ }
  setToken(null);
  route();
};

$('#ui-language').value = localStorage.getItem(LANG) || 'system';
$('#ui-language').onchange = (e) => {
  if (e.target.value === 'system') localStorage.removeItem(LANG);
  else localStorage.setItem(LANG, e.target.value);
  location.reload();
};

for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => renderTab(b.dataset.tab);
window.addEventListener('hashchange', route);
route();
