// SPDX-License-Identifier: GPL-3.0-or-later
// Indeks ocen odcinków seriali z oficjalnych, publicznych zbiorów IMDb (datasets.imdbws.com).
// Bez klucza API i bez scrapowania: pobiera title.ratings.tsv.gz i title.episode.tsv.gz,
// łączy je w jeden binarny plik (~8–9 MB na dysku) i trzyma w pamięci tylko mały indeks (~0,6 MB).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const readline = require('node:readline');
const { Readable } = require('node:stream');

const RATINGS_URL = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const EPISODES_URL = 'https://datasets.imdbws.com/title.episode.tsv.gz';
const MAGIC = Buffer.from('WMVI', 'ascii');
const VERSION = 1;
const HEADER_SIZE = 20;
const INDEX_ENTRY = 12; // parentId:u32, offset:u32, count:u32
const EPISODE_ENTRY = 9; // season:u16, episode:u16, rating10:u8, votes:u32
const REFRESH_MS = 24 * 3600e3;
const RETRY_MS = 10 * 60e3;

function parseImdbId(id) {
  const m = /^tt(\d{5,10})$/i.exec(String(id || '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff ? n : null;
}

class ImdbEpisodes {
  constructor({ dataDir, fetchImpl = globalThis.fetch, now = Date.now, ratingsUrl = RATINGS_URL, episodesUrl = EPISODES_URL }) {
    this.file = path.join(dataDir, 'imdb-episodes.bin');
    this.fetch = fetchImpl;
    this.now = now;
    this.ratingsUrl = ratingsUrl;
    this.episodesUrl = episodesUrl;
    this.index = null; // Buffer: showCount * 12
    this.showCount = 0;
    this.dataOffset = HEADER_SIZE;
    this.updatedAt = 0;
    this.building = null;
    this.lastFailedAt = 0;
    this.loadIndex();
  }

  loadIndex() {
    let fd;
    try {
      fd = fs.openSync(this.file, 'r');
      const header = Buffer.alloc(HEADER_SIZE);
      if (fs.readSync(fd, header, 0, HEADER_SIZE, 0) !== HEADER_SIZE) return false;
      if (!header.subarray(0, 4).equals(MAGIC) || header.readUInt32LE(4) !== VERSION) return false;
      const updatedAt = header.readDoubleLE(8);
      const showCount = header.readUInt32LE(16);
      const idxLen = showCount * INDEX_ENTRY;
      const stat = fs.fstatSync(fd);
      if (stat.size < HEADER_SIZE + idxLen) return false;
      const index = Buffer.alloc(idxLen);
      if (idxLen > 0 && fs.readSync(fd, index, 0, idxLen, HEADER_SIZE) !== idxLen) return false;
      this.index = index;
      this.showCount = showCount;
      this.dataOffset = HEADER_SIZE + idxLen;
      this.updatedAt = updatedAt;
      return true;
    } catch {
      return false;
    } finally {
      if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    }
  }

  // Wyszukiwanie binarne po posortowanej tabeli parentId.
  findShow(parentId) {
    if (!this.index || !this.showCount) return null;
    let lo = 0;
    let hi = this.showCount - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const pos = mid * INDEX_ENTRY;
      const id = this.index.readUInt32LE(pos);
      if (id === parentId) {
        return {
          offset: this.index.readUInt32LE(pos + 4),
          count: this.index.readUInt32LE(pos + 8),
        };
      }
      if (id < parentId) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }

  readEpisodes(parentId) {
    const hit = this.findShow(parentId);
    if (!hit || !hit.count) return [];
    const bytes = hit.count * EPISODE_ENTRY;
    const pos = this.dataOffset + hit.offset * EPISODE_ENTRY;
    let fd;
    try {
      fd = fs.openSync(this.file, 'r');
      const buf = Buffer.alloc(bytes);
      if (fs.readSync(fd, buf, 0, bytes, pos) !== bytes) return [];
      const out = new Array(hit.count);
      for (let i = 0; i < hit.count; i++) {
        const o = i * EPISODE_ENTRY;
        out[i] = {
          season: buf.readUInt16LE(o),
          episode: buf.readUInt16LE(o + 2),
          rating: buf.readUInt8(o + 4) / 10,
          votes: buf.readUInt32LE(o + 5),
        };
      }
      return out;
    } catch {
      return [];
    } finally {
      if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    }
  }

  isFresh() {
    return this.index !== null && (this.now() - this.updatedAt) < REFRESH_MS;
  }

  // Odświeżenie w tle bez blokowania serwera (np. przy starcie lub po upływie 24h).
  refreshInBackground() {
    if (this.building || this.isFresh()) return;
    if (this.lastFailedAt && (this.now() - this.lastFailedAt) < RETRY_MS) return;
    this.rebuild().catch((e) => {
      console.error(new Date().toISOString(), 'imdb-episodes refresh failed:', e.message);
    });
  }

  async rebuild() {
    if (this.building) return this.building;
    this.building = this._build()
      .then(() => { this.lastFailedAt = 0; })
      .catch((e) => { this.lastFailedAt = this.now(); throw e; })
      .finally(() => { this.building = null; });
    return this.building;
  }

  async _streamLines(url) {
    const res = await this.fetch(url, { signal: AbortSignal.timeout(180e3) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
    const nodeStream = typeof res.body.getReader === 'function' ? Readable.fromWeb(res.body) : res.body;
    const gz = zlib.createGunzip();
    nodeStream.on('error', (err) => gz.destroy(err));
    nodeStream.pipe(gz);
    return readline.createInterface({ input: gz, crlfDelay: Infinity });
  }

  async _build() {
    // 1. Odczyt ocen (tconst -> rating10 + votes spakowane w jedną liczbę).
    const ratings = new Map();
    const rl1 = await this._streamLines(this.ratingsUrl);
    let n1 = 0;
    for await (const line of rl1) {
      if (!n1++) continue;
      const t1 = line.indexOf('\t');
      const t2 = line.indexOf('\t', t1 + 1);
      if (t1 < 3 || t2 < 0) continue;
      const id = parseInt(line.slice(2, t1), 10);
      const r10 = Math.round(parseFloat(line.slice(t1 + 1, t2)) * 10);
      const votes = parseInt(line.slice(t2 + 1), 10);
      if (id > 0 && id <= 0xffffffff && r10 > 0 && r10 <= 100 && votes >= 0) {
        ratings.set(id, r10 * 0x1000000 + Math.min(votes, 0xffffff));
      }
    }

    // 2. Odczyt odcinków i połączenie z ocenami (zostają tylko ocenione odcinki seriali).
    const shows = new Map();
    const rl2 = await this._streamLines(this.episodesUrl);
    let n2 = 0;
    let totalEps = 0;
    for await (const line of rl2) {
      if (!n2++) continue;
      const a = line.indexOf('\t');
      const b = line.indexOf('\t', a + 1);
      const c = line.indexOf('\t', b + 1);
      if (a < 3 || b < 0 || c < 0) continue;
      const epId = parseInt(line.slice(2, a), 10);
      const rv = ratings.get(epId);
      if (rv === undefined) continue;
      const sStr = line.slice(b + 1, c);
      const eStr = line.slice(c + 1);
      if (sStr === '\\N' || eStr === '\\N') continue;
      const season = parseInt(sStr, 10);
      const ep = parseInt(eStr, 10);
      if (!(season > 0 && season <= 65535 && ep > 0 && ep <= 65535)) continue;
      const parentId = parseInt(line.slice(a + 3, b), 10);
      if (!(parentId > 0 && parentId <= 0xffffffff)) continue;
      let arr = shows.get(parentId);
      if (!arr) { arr = []; shows.set(parentId, arr); }
      arr.push(season, ep, Math.floor(rv / 0x1000000), rv & 0xffffff);
      totalEps++;
    }
    ratings.clear();

    // 3. Zapis posortowanego binarnego indeksu atomowo przez plik tymczasowy.
    const parentIds = [...shows.keys()].sort((x, y) => x - y);
    const updatedAt = this.now();
    const header = Buffer.alloc(HEADER_SIZE);
    MAGIC.copy(header, 0);
    header.writeUInt32LE(VERSION, 4);
    header.writeDoubleLE(updatedAt, 8);
    header.writeUInt32LE(parentIds.length, 16);

    const indexBuf = Buffer.alloc(parentIds.length * INDEX_ENTRY);
    const dataBuf = Buffer.alloc(totalEps * EPISODE_ENTRY);
    let epOffset = 0;
    for (let i = 0; i < parentIds.length; i++) {
      const pid = parentIds[i];
      const flat = shows.get(pid);
      const count = flat.length / 4;
      const eps = new Array(count);
      for (let j = 0; j < count; j++) {
        const k = j * 4;
        eps[j] = [flat[k], flat[k + 1], flat[k + 2], flat[k + 3]];
      }
      eps.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      // Deduplikacja po (season, episode) – gdyby w zbiorze trafił się duplikat, wygrywa więcej głosów.
      const uniq = [];
      for (const e of eps) {
        const prev = uniq.length ? uniq[uniq.length - 1] : null;
        if (prev && prev[0] === e[0] && prev[1] === e[1]) {
          if (e[3] > prev[3]) uniq[uniq.length - 1] = e;
        } else {
          uniq.push(e);
        }
      }
      const idxPos = i * INDEX_ENTRY;
      indexBuf.writeUInt32LE(pid, idxPos);
      indexBuf.writeUInt32LE(epOffset, idxPos + 4);
      indexBuf.writeUInt32LE(uniq.length, idxPos + 8);
      for (const e of uniq) {
        const dPos = epOffset * EPISODE_ENTRY;
        dataBuf.writeUInt16LE(e[0], dPos);
        dataBuf.writeUInt16LE(e[1], dPos + 2);
        dataBuf.writeUInt8(e[2], dPos + 4);
        dataBuf.writeUInt32LE(e[3], dPos + 5);
        epOffset++;
      }
    }

    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    const fd = fs.openSync(tmp, 'w');
    let closed = false;
    try {
      fs.writeSync(fd, header);
      fs.writeSync(fd, indexBuf);
      fs.writeSync(fd, dataBuf.subarray(0, epOffset * EPISODE_ENTRY));
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      closed = true;
      fs.renameSync(tmp, this.file);
    } catch (e) {
      if (!closed) try { fs.closeSync(fd); } catch {}
      try { fs.unlinkSync(tmp); } catch {}
      throw e;
    }
    this.loadIndex();
  }

  // Zwraca { episodes, updatedAt } dla serialu (np. 'tt0903747').
  // Gdy indeks już jest (nawet starszy niż 24h), odpowiada natychmiast i odświeża w tle.
  async get(imdbId) {
    const pid = parseImdbId(imdbId);
    if (!pid) return { episodes: [], updatedAt: this.updatedAt };
    if (this.index === null) {
      await this.rebuild();
    } else if (!this.isFresh()) {
      this.refreshInBackground();
    }
    return { episodes: this.readEpisodes(pid), updatedAt: this.updatedAt };
  }
}

module.exports = { ImdbEpisodes, parseImdbId };
