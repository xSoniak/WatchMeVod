// SPDX-License-Identifier: GPL-3.0-or-later
// server/web/wmv-crypto.js: wariant w czystym JS (panel po http) musi dawać to samo co Node i desktop.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load({ subtle }) {
  const ctx = {
    TextEncoder, TextDecoder, btoa, atob, Uint8Array, Int32Array, Uint32Array, DataView, Math, String, JSON, Error,
    crypto: subtle ? globalThis.crypto : { getRandomValues: (a) => globalThis.crypto.getRandomValues(a) },
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../web/wmv-crypto.js'), 'utf8'), ctx);
  return ctx.WmvCrypto;
}

const js = load({ subtle: false });
const sub = load({ subtle: true });
const hex = (b) => Buffer.from(b).toString('hex');

test('SHA-256, PBKDF2 i AES-256-GCM w czystym JS = Node', async () => {
  for (const s of ['', 'abc', 'x'.repeat(55), 'y'.repeat(64), 'zażółć'.repeat(40)]) {
    assert.equal(hex(js._js.sha256(new TextEncoder().encode(s))), crypto.createHash('sha256').update(s).digest('hex'), s.slice(0, 10));
  }
  const salt = crypto.randomBytes(16);
  assert.equal(hex(await js.pbkdf2('hasło-ż', salt, 1000)), crypto.pbkdf2Sync('hasło-ż'.normalize('NFC'), salt, 1000, 32, 'sha256').toString('hex'));
  assert.equal(hex(await js.pbkdf2('k'.repeat(100), salt, 3)), crypto.pbkdf2Sync('k'.repeat(100), salt, 3, 32, 'sha256').toString('hex'), 'długie hasło');

  const key = crypto.randomBytes(32);
  for (const n of [0, 1, 15, 16, 17, 100]) {
    const iv = crypto.randomBytes(12);
    const plain = crypto.randomBytes(n);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from('x:lib:jellyfin'));
    const node = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
    assert.equal(hex(await js.seal(key, iv, plain, 'x:lib:jellyfin')), node.toString('hex'), `seal ${n}`);
    assert.equal(hex(await js.open(key, iv, node, 'x:lib:jellyfin')), plain.toString('hex'), `open ${n}`);
    await assert.rejects(js.open(key, iv, node, 'x:lib:plex'), /bad_tag/, 'inne AAD');
  }
});

test('klucz konta: pakowanie z desktopu odpakowuje panel (oba warianty) i odwrotnie', async () => {
  const { wrapKey, unwrapKey, seal } = require('../../desktop/src/main/cloud-sync');
  const dek = crypto.randomBytes(32);
  const ring = await wrapKey(dek, 'tajnehaslo1');
  for (const C of [js, sub]) {
    assert.equal(hex(await C.unwrapKeyring(ring, 'tajnehaslo1')), dek.toString('hex'));
    await assert.rejects(C.unwrapKeyring(ring, 'złe hasło'));
    const back = await C.wrapKeyring(dek, 'nowehaslo12', 1000);
    assert.equal((await unwrapKey(back, 'nowehaslo12')).toString('hex'), dek.toString('hex'));
    const rec = { v: 1, at: 1, ...seal(dek, Buffer.from('{"kind":"plex","token":"t"}'), 'x:lib:plex') };
    assert.deepEqual(JSON.parse(JSON.stringify(await C.openRecord(dek, 'x:lib:plex', rec))), { kind: 'plex', token: 't' });
    assert.equal(await C.openRecord(dek, 'x:lib:jellyfin', rec), null);
  }
});

test('PBKDF2 600 000 w czystym JS – rozsądny czas', async () => {
  const t = Date.now();
  await js.pbkdf2('tajnehaslo1', crypto.randomBytes(16), 600000);
  const ms = Date.now() - t;
  assert.ok(ms < 8000, `${ms} ms`);
  console.log(`# PBKDF2 600k (JS): ${ms} ms`);
});
