// SPDX-License-Identifier: GPL-3.0-or-later
// Wyszukiwanie we własnej bibliotece: Jellyfin i Plex na serwerze użytkownika.
// Logowanie bierzemy z sesji WatchMeVod (aplikacja webowa serwera trzyma token w localStorage),
// więc wystarczy raz zalogować się w kafelku Jellyfin/Plex. Zapytania idą równolegle z JustWatch
// i mają krótki limit czasu – wolny albo wyłączony serwer nie opóźnia wyników z serwisów.
// Bez Electrona: readStorage(origin, key) i fetch są wstrzykiwane (testy w test/library.test.js).
'use strict';

const TIMEOUT = 3000;
const LIMIT = 8;
const CACHE_MS = 5 * 60e3;
const POSTER_H = 240;

// Tytuł do porównań: małe litery, bez polskich znaków, interpunkcji i przedimków na początku.
function normTitle(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'l')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^(the|a|an) /, '')
    .trim();
}

// Czy pozycja z biblioteki to ten sam film/serial co wynik JustWatch (tytuł albo tytuł oryginalny, rok ±1).
function sameTitle(lib, item) {
  const t = normTitle(lib.title);
  if (!t || (t !== normTitle(item.title) && t !== normTitle(item.originalTitle) && normTitle(lib.originalTitle) !== normTitle(item.originalTitle || item.title))) return false;
  if (lib.type && item.type && lib.type !== item.type) return false;
  const a = Number(lib.year);
  const b = Number(item.year);
  return !a || !b || Math.abs(a - b) <= 1;
}

function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

// „S2 · E5 · Tytuł odcinka”
function episodeLabel(season, episode, name) {
  const se = [season != null ? `S${season}` : null, episode != null ? `E${episode}` : null].filter(Boolean).join(' · ');
  return [se, name].filter(Boolean).join(' · ') || null;
}

class Library {
  /**
   * servers: async () => [{ id: 'jellyfin'|'plex', name, base }] – serwery z adresem w ustawieniach
   * readStorage: async (origin, key) => string|null – localStorage strony serwera w sesji serwisów
   */
  /** synced: (id) => { kind, token, … } | null – logowanie z innego komputera (x:lib:<id>), zapasowo */
  constructor({ servers, readStorage, synced = () => null, fetchImpl = globalThis.fetch, now = Date.now, timeout = TIMEOUT }) {
    this.servers = servers;
    this.readStorage = readStorage;
    this.synced = synced;
    this.checked = new Map(); // id -> kiedy ostatnio czytaliśmy logowanie z sesji
    this.fetch = fetchImpl;
    this.now = now;
    this.timeout = timeout;
    this.auth = new Map(); // id -> { base, token, ... } (tylko w pamięci)
    this.cache = new Map(); // id|base|query -> { at, items }
  }

  async get(url, token, kind, accept = 'application/json') {
    const headers = { accept };
    if (kind === 'jellyfin') headers.authorization = `MediaBrowser Client="WatchMeVod", Device="WatchMeVod", DeviceId="watchmevod-desktop", Version="1", Token="${token}"`;
    else headers['x-plex-token'] = token;
    const res = await this.fetch(url, { headers, signal: AbortSignal.timeout(this.timeout) });
    if (res.status === 401 || res.status === 403) {
      const e = new Error('signed_out');
      e.code = 'signed_out';
      throw e;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }

  // ---------- logowanie z sesji ----------

  async jellyfinAuth(base) {
    const raw = await this.readStorage(new URL(base).origin, 'jellyfin_credentials');
    let servers = [];
    try {
      servers = JSON.parse(raw || '{}').Servers || [];
    } catch { /* uszkodzony wpis */ }
    const withToken = servers.filter((s) => s && s.AccessToken && s.UserId);
    const s = withToken.find((x) => [x.ManualAddress, x.LocalAddress, x.RemoteAddress].some((a) => a && sameOrigin(a, base))) || withToken[0];
    return s ? { base, token: s.AccessToken, userId: s.UserId, serverId: s.Id || '' } : null;
  }

  async plexAuth(base) {
    // Plex Web na własnym serwerze albo na app.plex.tv – token konta w localStorage.
    for (const origin of [new URL(base).origin, 'https://app.plex.tv']) {
      let token = await this.readStorage(origin, 'myPlexAccessToken');
      if (!token) {
        try {
          token = JSON.parse((await this.readStorage(origin, 'myPlexUser')) || '{}').authToken || null;
        } catch { /* brak */ }
      }
      token = String(token || '').replace(/^"|"$/g, '');
      if (/^[A-Za-z0-9_-]{8,}$/.test(token)) {
        const res = await this.get(`${base}/identity`, token, 'plex');
        const id = (await res.json())?.MediaContainer?.machineIdentifier || '';
        return { base, token, machine: id };
      }
    }
    return null;
  }

  async authFor(server, fresh = false) {
    const hit = this.auth.get(server.id);
    if (!fresh && hit && hit.base === server.base) return hit;
    this.checked.set(server.id, this.now());
    let a = server.id === 'jellyfin' ? await this.jellyfinAuth(server.base) : await this.plexAuth(server.base);
    if (a) a.local = true;
    else {
      const s = this.synced(server.id);
      if (s && s.kind === server.id && s.token) a = { ...s, base: server.base, local: false };
    }
    if (a) this.auth.set(server.id, a);
    else this.auth.delete(server.id);
    return a;
  }

  /**
   * Logowania z tego komputera do wysłania (zaszyfrowane) na serwer synchronizacji: { id: { kind, token, … } }.
   * Sesję czytamy najwyżej co 10 minut – synchronizacja woła to często.
   */
  async knownAuth() {
    const out = {};
    for (const server of await this.servers()) {
      let a = this.auth.get(server.id);
      if (!a || this.now() - (this.checked.get(server.id) || 0) > 10 * 60e3) a = await this.authFor(server, true).catch(() => a);
      if (!a || !a.local) continue; // nie odsyłamy logowania, które samo przyszło z serwera
      out[server.id] = server.id === 'jellyfin'
        ? { kind: 'jellyfin', token: a.token, userId: a.userId, serverId: a.serverId }
        : { kind: 'plex', token: a.token, machine: a.machine };
    }
    return out;
  }

  // ---------- wyszukiwanie ----------

  async poster(url, token, kind) {
    try {
      const res = await this.get(url, token, kind, 'image/*');
      const type = (res.headers.get('content-type') || 'image/jpeg').split(';')[0];
      if (!/^image\//.test(type)) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length < 600 * 1024 ? `data:${type};base64,${buf.toString('base64')}` : null;
    } catch {
      return null;
    }
  }

  async searchJellyfin(a, q) {
    const params = new URLSearchParams({
      searchTerm: q, IncludeItemTypes: 'Movie,Series', Recursive: 'true', Limit: String(LIMIT),
      Fields: 'ProductionYear,OriginalTitle', EnableTotalRecordCount: 'false', userId: a.userId,
    });
    let res;
    try {
      res = await this.get(`${a.base}/Items?${params}`, a.token, 'jellyfin');
    } catch (e) {
      if (e.code === 'signed_out') throw e;
      params.delete('userId'); // starsze serwery: /Users/{id}/Items
      res = await this.get(`${a.base}/Users/${encodeURIComponent(a.userId)}/Items?${params}`, a.token, 'jellyfin');
    }
    const items = ((await res.json()).Items || []).slice(0, LIMIT);
    return Promise.all(items.map(async (x) => ({
      serviceId: 'jellyfin',
      key: x.Id,
      title: x.Name,
      originalTitle: x.OriginalTitle || null,
      year: x.ProductionYear ? String(x.ProductionYear) : null,
      type: x.Type === 'Series' ? 'tv' : 'movie',
      url: `${a.base}/web/#/details?id=${encodeURIComponent(x.Id)}${a.serverId || x.ServerId ? `&serverId=${encodeURIComponent(a.serverId || x.ServerId)}` : ''}`,
      poster: x.ImageTags?.Primary ? await this.poster(`${a.base}/Items/${encodeURIComponent(x.Id)}/Images/Primary?fillHeight=${POSTER_H}&quality=80`, a.token, 'jellyfin') : null,
    })));
  }

  async searchPlex(a, q) {
    const params = new URLSearchParams({ query: q, limit: String(LIMIT), includeCollections: '0' });
    const res = await this.get(`${a.base}/hubs/search?${params}`, a.token, 'plex');
    const hubs = (await res.json())?.MediaContainer?.Hub || [];
    const items = hubs
      .filter((hub) => hub.type === 'movie' || hub.type === 'show')
      .flatMap((hub) => hub.Metadata || [])
      .filter((x) => x.type === 'movie' || x.type === 'show')
      .slice(0, LIMIT);
    return Promise.all(items.map(async (x) => ({
      serviceId: 'plex',
      key: x.ratingKey,
      title: x.title,
      originalTitle: x.originalTitle || null,
      year: x.year ? String(x.year) : null,
      type: x.type === 'show' ? 'tv' : 'movie',
      url: `${a.base}/web/index.html#!/server/${encodeURIComponent(a.machine)}/details?key=${encodeURIComponent(`/library/metadata/${x.ratingKey}`)}`,
      poster: x.thumb ? await this.poster(`${a.base}/photo/:/transcode?width=${POSTER_H * 2 / 3}&height=${POSTER_H}&minSize=1&upscale=1&url=${encodeURIComponent(x.thumb)}`, a.token, 'plex') : null,
    })));
  }

  async searchOne(server, q) {
    const key = `${server.id}|${server.base}|${q.toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < CACHE_MS) return hit.items;
    const run = async (fresh) => {
      const a = await this.authFor(server, fresh);
      if (!a) {
        const e = new Error('signed_out');
        e.code = 'signed_out';
        throw e;
      }
      return server.id === 'jellyfin' ? this.searchJellyfin(a, q) : this.searchPlex(a, q);
    };
    let items;
    try {
      items = await run(false);
    } catch (e) {
      if (e.code !== 'signed_out' || !this.auth.has(server.id)) throw e;
      items = await run(true); // token wygasł – może w sesji jest już nowy
    }
    this.cache.set(key, { at: this.now(), items });
    return items;
  }

  // ---------- „oglądaj dalej” z biblioteki ----------

  // Rozpoczęte filmy i odcinki (Jellyfin: Resume, Plex: On Deck) – z każdego urządzenia, na którym oglądasz.
  async resumeJellyfin(a) {
    const params = new URLSearchParams({
      Limit: '12', MediaTypes: 'Video', EnableTotalRecordCount: 'false',
      Fields: 'ProductionYear', EnableImageTypes: 'Primary', userId: a.userId,
    });
    let res;
    try {
      res = await this.get(`${a.base}/UserItems/Resume?${params}`, a.token, 'jellyfin');
    } catch (e) {
      if (e.code === 'signed_out') throw e;
      params.delete('userId'); // starsze serwery
      res = await this.get(`${a.base}/Users/${encodeURIComponent(a.userId)}/Items/Resume?${params}`, a.token, 'jellyfin');
    }
    return Promise.all(((await res.json()).Items || []).slice(0, 12).map(async (x) => {
      const ep = x.Type === 'Episode';
      const imgId = ep && x.SeriesId && x.SeriesPrimaryImageTag ? x.SeriesId : x.ImageTags?.Primary ? x.Id : null;
      const pos = (x.UserData?.PlaybackPositionTicks || 0) / 1e7;
      const dur = (x.RunTimeTicks || 0) / 1e7;
      return {
        key: `jellyfin:${x.Id}`,
        serviceId: 'jellyfin',
        url: `${a.base}/web/#/details?id=${encodeURIComponent(x.Id)}${a.serverId || x.ServerId ? `&serverId=${encodeURIComponent(a.serverId || x.ServerId)}` : ''}`,
        title: ep ? x.SeriesName || x.Name : x.Name,
        subtitle: ep ? episodeLabel(x.ParentIndexNumber, x.IndexNumber, x.Name) : x.ProductionYear ? String(x.ProductionYear) : null,
        image: imgId ? await this.poster(`${a.base}/Items/${encodeURIComponent(imgId)}/Images/Primary?fillHeight=${POSTER_H}&quality=80`, a.token, 'jellyfin') : null,
        position: pos || null,
        duration: dur || null,
        progress: x.UserData?.PlayedPercentage > 0 ? Math.min(1, x.UserData.PlayedPercentage / 100) : dur ? Math.min(1, pos / dur) : null,
        updatedAt: Date.parse(x.UserData?.LastPlayedDate || '') || 0,
      };
    }));
  }

  async resumePlex(a) {
    const res = await this.get(`${a.base}/library/onDeck?X-Plex-Container-Start=0&X-Plex-Container-Size=12`, a.token, 'plex');
    const items = ((await res.json())?.MediaContainer?.Metadata || []).filter((x) => x.type === 'movie' || x.type === 'episode').slice(0, 12);
    return Promise.all(items.map(async (x) => {
      const ep = x.type === 'episode';
      const thumb = ep ? x.grandparentThumb || x.thumb : x.thumb;
      const pos = (x.viewOffset || 0) / 1000;
      const dur = (x.duration || 0) / 1000;
      return {
        key: `plex:${x.ratingKey}`,
        serviceId: 'plex',
        url: `${a.base}/web/index.html#!/server/${encodeURIComponent(a.machine)}/details?key=${encodeURIComponent(`/library/metadata/${x.ratingKey}`)}`,
        title: ep ? x.grandparentTitle || x.title : x.title,
        subtitle: ep ? episodeLabel(x.parentIndex, x.index, x.title) : x.year ? String(x.year) : null,
        image: thumb ? await this.poster(`${a.base}/photo/:/transcode?width=${POSTER_H * 2 / 3}&height=${POSTER_H}&minSize=1&upscale=1&url=${encodeURIComponent(thumb)}`, a.token, 'plex') : null,
        position: pos || null,
        duration: dur || null,
        progress: dur ? Math.min(1, pos / dur) : null,
        updatedAt: (x.lastViewedAt || x.addedAt || 0) * 1000,
      };
    }));
  }

  /** { jellyfin: [items], plex: [items] } – tylko serwery, które odpowiedziały (reszta zostaje jak była). */
  async resume() {
    const out = {};
    await Promise.all((await this.servers()).map(async (server) => {
      try {
        const a = await this.authFor(server);
        if (!a) return;
        out[server.id] = server.id === 'jellyfin' ? await this.resumeJellyfin(a) : await this.resumePlex(a);
      } catch { /* serwer niedostępny – następnym razem */ }
    }));
    return out;
  }

  /** { items, errors: [{ serviceId, error: 'signed_out'|'unreachable' }], sources: [serviceId] } */
  async search(query) {
    const q = String(query || '').trim().slice(0, 200);
    const servers = q ? await this.servers() : [];
    const results = await Promise.all(servers.map((s) => this.searchOne(s, q).then(
      (items) => ({ items }),
      (e) => ({ items: [], error: { serviceId: s.id, error: e.code === 'signed_out' ? 'signed_out' : 'unreachable' } }),
    )));
    return {
      items: results.flatMap((r) => r.items),
      errors: results.map((r) => r.error).filter(Boolean),
      sources: servers.map((s) => s.id),
    };
  }
}

module.exports = { Library, normTitle, sameTitle };
