// SPDX-License-Identifier: GPL-3.0-or-later
// Szyfrowanie logowań w panelu www – zgodne z desktop/src/main/cloud-sync.js (PBKDF2-SHA256 + AES-256-GCM).
// Przez HTTPS używa crypto.subtle. Panel otwarty po http w sieci domowej nie ma crypto.subtle (przeglądarka
// daje je tylko „bezpiecznym” stronom), więc wtedy działa ta sama matematyka w czystym JS poniżej.
// Testy: server/test/crypto.test.js porównuje oba warianty z modułem crypto z Node.
'use strict';

(function (root) {
  const te = new TextEncoder();
  const b64u = {
    enc(bytes) {
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    dec(str) {
      const s = atob(String(str).replace(/-/g, '+').replace(/_/g, '/'));
      return Uint8Array.from(s, (c) => c.charCodeAt(0));
    },
  };

  // ---------- SHA-256 / HMAC / PBKDF2 ----------
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const Wt = new Int32Array(64);

  // Jeden blok 64 B (jako 16 słów) do stanu st (8 słów).
  function compress(st, w16) {
    for (let i = 0; i < 16; i++) Wt[i] = w16[i];
    for (let i = 16; i < 64; i++) {
      const a = Wt[i - 15];
      const b = Wt[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      Wt[i] = (Wt[i - 16] + s0 + Wt[i - 7] + s1) | 0;
    }
    let a = st[0]; let b = st[1]; let c = st[2]; let d = st[3]; let e = st[4]; let f = st[5]; let g = st[6]; let h = st[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + Wt[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    st[0] = (st[0] + a) | 0; st[1] = (st[1] + b) | 0; st[2] = (st[2] + c) | 0; st[3] = (st[3] + d) | 0;
    st[4] = (st[4] + e) | 0; st[5] = (st[5] + f) | 0; st[6] = (st[6] + g) | 0; st[7] = (st[7] + h) | 0;
  }

  // SHA-256 od stanu początkowego `from` (dla HMAC: stan po bloku klucza), `prefix` = bajty już przetworzone.
  function sha256(bytes, from = IV, prefix = 0) {
    const st = Int32Array.from(from);
    const len = bytes.length;
    const total = Math.ceil((len + 9) / 64) * 64;
    const buf = new Uint8Array(total);
    buf.set(bytes);
    buf[len] = 0x80;
    const bits = (len + prefix) * 8;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor(bits / 2 ** 32));
    dv.setUint32(total - 4, bits >>> 0);
    const w = new Int32Array(16);
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getInt32(o + i * 4);
      compress(st, w);
    }
    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) ov.setInt32(i * 4, st[i]);
    return out;
  }

  function hmacStates(key) {
    let k = key.length > 64 ? sha256(key) : key;
    const pad = (x) => {
      const b = new Uint8Array(64);
      for (let i = 0; i < 64; i++) b[i] = (k[i] || 0) ^ x;
      const st = Int32Array.from(IV);
      const w = new Int32Array(16);
      const dv = new DataView(b.buffer);
      for (let i = 0; i < 16; i++) w[i] = dv.getInt32(i * 4);
      compress(st, w);
      return st;
    };
    return { inner: pad(0x36), outer: pad(0x5c) };
  }

  function pbkdf2Js(password, salt, iter) {
    const { inner, outer } = hmacStates(password);
    const out = new Uint8Array(32);
    // Blok 1 (32 B = długość klucza AES-256).
    const first = new Uint8Array(salt.length + 4);
    first.set(salt);
    first[salt.length + 3] = 1;
    let u = sha256(sha256(first, inner, 64), outer, 64);
    out.set(u);
    // Kolejne iteracje: wiadomość 32 B mieści się w jednym bloku – stałe dopełnienie, bez alokacji.
    const w = new Int32Array(16);
    w[8] = 0x80000000 | 0;
    w[15] = (64 + 32) * 8;
    const st = new Int32Array(8);
    const acc = new Int32Array(8);
    const uv = new DataView(u.buffer);
    for (let i = 0; i < 8; i++) {
      w[i] = uv.getInt32(i * 4);
      acc[i] = w[i];
    }
    for (let n = 1; n < iter; n++) {
      st.set(inner);
      compress(st, w);
      for (let i = 0; i < 8; i++) w[i] = st[i];
      st.set(outer);
      compress(st, w);
      for (let i = 0; i < 8; i++) {
        w[i] = st[i];
        acc[i] ^= st[i];
      }
    }
    const ov = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) ov.setInt32(i * 4, acc[i]);
    return out;
  }

  // ---------- AES-256 (tylko szyfrowanie bloku – GCM go nie potrzebuje w drugą stronę) ----------
  const SBOX = new Uint8Array(256);
  (function initSbox() {
    let p = 1;
    let q = 1;
    do {
      p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
      q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
      if (q & 0x80) q ^= 0x09;
      const x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
      SBOX[p] = (x ^ 0x63) & 0xff;
    } while (p !== 1);
    SBOX[0] = 0x63;
  })();
  const xt = (b) => ((b << 1) ^ (b & 0x80 ? 0x1b : 0)) & 0xff;

  function expandKey(key) {
    const w = new Uint8Array(240);
    w.set(key);
    let rcon = 1;
    for (let i = 32; i < 240; i += 4) {
      let t0 = w[i - 4]; let t1 = w[i - 3]; let t2 = w[i - 2]; let t3 = w[i - 1];
      if (i % 32 === 0) {
        [t0, t1, t2, t3] = [SBOX[t1] ^ rcon, SBOX[t2], SBOX[t3], SBOX[t0]];
        rcon = xt(rcon);
      } else if (i % 32 === 16) {
        [t0, t1, t2, t3] = [SBOX[t0], SBOX[t1], SBOX[t2], SBOX[t3]];
      }
      w[i] = w[i - 32] ^ t0; w[i + 1] = w[i - 31] ^ t1; w[i + 2] = w[i - 30] ^ t2; w[i + 3] = w[i - 29] ^ t3;
    }
    return w;
  }

  function encryptBlock(rk, input) {
    const s = Uint8Array.from(input);
    for (let i = 0; i < 16; i++) s[i] ^= rk[i];
    for (let r = 1; r <= 14; r++) {
      for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      // ShiftRows (stan kolumnami: s[c*4 + r])
      let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
      if (r < 14) {
        for (let c = 0; c < 16; c += 4) {
          const a0 = s[c]; const a1 = s[c + 1]; const a2 = s[c + 2]; const a3 = s[c + 3];
          const all = a0 ^ a1 ^ a2 ^ a3;
          s[c] ^= all ^ xt(a0 ^ a1); s[c + 1] ^= all ^ xt(a1 ^ a2); s[c + 2] ^= all ^ xt(a2 ^ a3); s[c + 3] ^= all ^ xt(a3 ^ a0);
        }
      }
      for (let i = 0; i < 16; i++) s[i] ^= rk[r * 16 + i];
    }
    return s;
  }

  // ---------- GCM ----------
  function gmul(x, y) { // GF(2^128), bajty big-endian
    const z = new Uint8Array(16);
    const v = Uint8Array.from(y);
    for (let i = 0; i < 128; i++) {
      if (x[i >> 3] & (0x80 >> (i & 7))) for (let j = 0; j < 16; j++) z[j] ^= v[j];
      const lsb = v[15] & 1;
      for (let j = 15; j > 0; j--) v[j] = (v[j] >> 1) | ((v[j - 1] & 1) << 7);
      v[0] >>= 1;
      if (lsb) v[0] ^= 0xe1;
    }
    return z;
  }

  function ghash(h, aad, ct) {
    let y = new Uint8Array(16);
    const feed = (data) => {
      for (let o = 0; o < data.length; o += 16) {
        for (let j = 0; j < 16 && o + j < data.length; j++) y[j] ^= data[o + j];
        y = gmul(y, h);
      }
    };
    feed(aad);
    feed(ct);
    const lens = new Uint8Array(16);
    const dv = new DataView(lens.buffer);
    dv.setUint32(4, aad.length * 8);
    dv.setUint32(12, ct.length * 8);
    for (let j = 0; j < 16; j++) y[j] ^= lens[j];
    return gmul(y, h);
  }

  function ctr(rk, iv, data) {
    const out = new Uint8Array(data.length);
    const cb = new Uint8Array(16);
    cb.set(iv);
    for (let o = 0, n = 2; o < data.length; o += 16, n++) {
      new DataView(cb.buffer).setUint32(12, n);
      const ks = encryptBlock(rk, cb);
      for (let j = 0; j < 16 && o + j < data.length; j++) out[o + j] = data[o + j] ^ ks[j];
    }
    return out;
  }

  function tagOf(rk, iv, aad, ct) {
    const h = encryptBlock(rk, new Uint8Array(16));
    const j0 = new Uint8Array(16);
    j0.set(iv);
    j0[15] = 1;
    const s = ghash(h, aad, ct);
    const e = encryptBlock(rk, j0);
    for (let j = 0; j < 16; j++) s[j] ^= e[j];
    return s;
  }

  function gcmSealJs(key, iv, plain, aad) {
    const rk = expandKey(key);
    const ct = ctr(rk, iv, plain);
    const out = new Uint8Array(ct.length + 16);
    out.set(ct);
    out.set(tagOf(rk, iv, aad, ct), ct.length);
    return out;
  }

  function gcmOpenJs(key, iv, data, aad) {
    if (data.length < 16) throw new Error('bad_ciphertext');
    const rk = expandKey(key);
    const ct = data.subarray(0, data.length - 16);
    const want = tagOf(rk, iv, aad, ct);
    let diff = 0;
    for (let j = 0; j < 16; j++) diff |= want[j] ^ data[ct.length + j];
    if (diff) throw new Error('bad_tag');
    return ctr(rk, iv, ct);
  }

  // ---------- X25519 (RFC 7748) + HKDF-SHA256: klucz konta dla telewizora łączonego kodem ----------
  // Telewizor przy /v2/link/start podaje swój jednorazowy klucz publiczny; zatwierdzający szyfruje klucz konta
  // pod ten klucz („koperta”), więc serwer, który ją przekazuje, nie może jej otworzyć.
  const P25519 = (1n << 255n) - 19n;
  const md = (a) => {
    const r = a % P25519;
    return r < 0n ? r + P25519 : r;
  };
  function powmod(b, e) {
    let r = 1n;
    b = md(b);
    while (e > 0n) {
      if (e & 1n) r = (r * b) % P25519;
      b = (b * b) % P25519;
      e >>= 1n;
    }
    return r;
  }
  const leToBig = (bytes) => {
    let n = 0n;
    for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]);
    return n;
  };
  const bigToLe = (n) => {
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      out[i] = Number(n & 255n);
      n >>= 8n;
    }
    return out;
  };
  function x25519(k, u) {
    const kb = Uint8Array.from(k);
    kb[0] &= 248;
    kb[31] &= 127;
    kb[31] |= 64;
    const ub = Uint8Array.from(u);
    ub[31] &= 127;
    const n = leToBig(kb);
    const x1 = leToBig(ub) % P25519;
    let x2 = 1n, z2 = 0n, x3 = x1, z3 = 1n, swap = 0n;
    for (let t = 254n; t >= 0n; t--) {
      const kt = (n >> t) & 1n;
      swap ^= kt;
      if (swap) {
        [x2, x3] = [x3, x2];
        [z2, z3] = [z3, z2];
      }
      swap = kt;
      const A = md(x2 + z2), AA = (A * A) % P25519, B = md(x2 - z2), BB = (B * B) % P25519, E = md(AA - BB);
      const C = md(x3 + z3), D = md(x3 - z3), DA = (D * A) % P25519, CB = (C * B) % P25519;
      x3 = md((DA + CB) * (DA + CB));
      z3 = md(x1 * md((DA - CB) * (DA - CB)));
      x2 = (AA * BB) % P25519;
      z2 = md(E * (AA + 121665n * E));
    }
    if (swap) {
      [x2, x3] = [x3, x2];
      [z2, z3] = [z3, z2];
    }
    return bigToLe(md(x2 * powmod(z2, P25519 - 2n)));
  }
  const BASE9 = (() => {
    const b = new Uint8Array(32);
    b[0] = 9;
    return b;
  })();
  function hmac(key, msg) {
    const { inner, outer } = hmacStates(key);
    return sha256(sha256(msg, inner, 64), outer, 64);
  }
  function hkdf32(ikm, salt, info) {
    const prk = hmac(salt, ikm);
    const m = new Uint8Array(info.length + 1);
    m.set(info);
    m[info.length] = 1;
    return hmac(prk, m);
  }
  const LINK_INFO = 'wmv-link-key v1';
  function linkKek(shared, epk, pub) {
    if (shared.every((b) => b === 0)) throw new Error('bad_pub');
    const salt = new Uint8Array(64);
    salt.set(epk);
    salt.set(pub, 32);
    return hkdf32(shared, salt, te.encode(LINK_INFO));
  }

  // ---------- API: crypto.subtle, gdy jest; inaczej czysty JS ----------
  const subtle = () => (root.crypto && root.crypto.subtle) || null;

  async function pbkdf2(password, salt, iter) {
    const pw = te.encode(String(password).normalize('NFC'));
    const s = subtle();
    if (s) {
      const base = await s.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']);
      return new Uint8Array(await s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256));
    }
    return pbkdf2Js(pw, salt, iter);
  }

  async function open(key, iv, data, aad) {
    const s = subtle();
    if (s) {
      const k = await s.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
      return new Uint8Array(await s.decrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, k, data));
    }
    return gcmOpenJs(key, iv, data, te.encode(aad));
  }

  async function seal(key, iv, plain, aad) {
    const s = subtle();
    if (s) {
      const k = await s.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
      return new Uint8Array(await s.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, k, plain));
    }
    return gcmSealJs(key, iv, plain, te.encode(aad));
  }

  const random = (n) => root.crypto.getRandomValues(new Uint8Array(n));

  root.WmvCrypto = {
    b64u,
    pbkdf2,
    open,
    seal,
    // Klucz danych konta z `GET /v2/keyring` i hasła (desktop: wrapKey/unwrapKey).
    async unwrapKeyring(ring, password) {
      if (!ring || ring.v !== 1) throw new Error('bad_keyring');
      const kek = await pbkdf2(password, b64u.dec(ring.salt), ring.iter);
      return open(kek, b64u.dec(ring.iv), b64u.dec(ring.ct), 'wmv-keyring');
    },
    async wrapKeyring(dek, password, iter) {
      const salt = random(16);
      const iv = random(12);
      const kek = await pbkdf2(password, salt, iter);
      return { v: 1, salt: b64u.enc(salt), iter, iv: b64u.enc(iv), ct: b64u.enc(await seal(kek, iv, dek, 'wmv-keyring')) };
    },
    // Rekord x:<…> (logowanie) – JSON albo null.
    async openRecord(dek, key, v) {
      if (!v || v.v !== 1) return null;
      try {
        return JSON.parse(new TextDecoder().decode(await open(dek, b64u.dec(v.iv), b64u.dec(v.ct), key)));
      } catch {
        return null;
      }
    },
    // Koperta z kluczem konta dla urządzenia łączonego kodem (pub z /v2/link/check). AAD = kod z ekranu TV.
    async linkSeal(dek, pubB64, userCode) {
      const pub = b64u.dec(pubB64);
      if (pub.length !== 32) throw new Error('bad_pub');
      const e = random(32);
      const epk = x25519(e, BASE9);
      const kek = linkKek(x25519(e, pub), epk, pub);
      const iv = random(12);
      return { v: 1, epk: b64u.enc(epk), iv: b64u.enc(iv), ct: b64u.enc(await seal(kek, iv, dek, 'wmv-link-key:' + userCode)) };
    },
    // Strona telewizora (w panelu nieużywana, dla testów i zgodności z Androidem).
    linkKeyPair() {
      const priv = random(32);
      return { priv, pub: b64u.enc(x25519(priv, BASE9)) };
    },
    async linkOpen(priv, env, userCode) {
      if (!env || env.v !== 1) throw new Error('bad_key');
      const epk = b64u.dec(env.epk);
      const pub = x25519(priv, BASE9);
      const kek = linkKek(x25519(priv, epk), epk, pub);
      return open(kek, b64u.dec(env.iv), b64u.dec(env.ct), 'wmv-link-key:' + userCode);
    },
    _js: { sha256, pbkdf2Js, gcmSealJs, gcmOpenJs, x25519, hkdf32 }, // dla testów
  };
})(typeof window !== 'undefined' ? window : globalThis);
