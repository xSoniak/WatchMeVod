// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Settings } = require('../src/main/settings');
const { SyncServer, mergeState } = require('../src/main/sync-server');

test('ostatni zapis wygrywa', () => {
  assert.equal(mergeState({ updatedAt: 10 }, { updatedAt: 5, myPlatforms: [] }), null);
  assert.deepEqual(mergeState({ updatedAt: 10 }, { updatedAt: 20, myPlatforms: ['netflix'], tmdbKey: 'x' }), { updatedAt: 20, myPlatforms: ['netflix'] });
  assert.equal(mergeState({ updatedAt: 0 }, { updatedAt: 1, myPlatforms: 'zle' }), null);
});

test('parowanie i wymiana stanu przez HTTP', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-'));
  const settings = new Settings(dir);
  settings.update({ myPlatforms: ['netflix'], tmdbKey: 'sekret', sync: { port: 0 } });
  const srv = new SyncServer({ settings, appVersion: '0.0.0' });
  await srv.start();
  t.after(async () => { await srv.stop(); fs.rmSync(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  const j = (r) => r.json().then((b) => ({ status: r.status, body: b }));

  assert.equal((await j(await fetch(base + '/v1/info'))).body.app, 'WatchMeVod');
  assert.equal((await fetch(base + '/v1/state')).status, 401);
  assert.equal((await fetch(base + '/v1/pair', { method: 'POST', body: '{"code":"1"}' })).status, 403, 'parowanie zamknięte');

  const { pairingCode } = srv.newPairingCode();
  const bad = pairingCode === '000000' ? '111111' : '000000';
  assert.equal((await fetch(base + '/v1/pair', { method: 'POST', body: JSON.stringify({ code: bad }) })).status, 403);
  const pair = await j(await fetch(base + '/v1/pair', { method: 'POST', body: JSON.stringify({ code: pairingCode, deviceName: 'Sharp TV' }) }));
  assert.equal(pair.status, 200);
  assert.deepEqual(pair.body.state.myPlatforms, ['netflix']);
  assert.equal(pair.body.state.tmdbKey, undefined, 'klucz tylko gdy użytkownik pozwoli');
  assert.equal(srv.status().pairingCode, null, 'kod jednorazowy');
  assert.equal(settings.get().sync.devices[0].name, 'Sharp TV');
  assert.ok(!JSON.stringify(settings.get()).includes(pair.body.token), 'token nie jest zapisany jawnie');

  const auth = { authorization: `Bearer ${pair.body.token}` };
  const put = await j(await fetch(base + '/v1/state', { method: 'PUT', headers: auth, body: JSON.stringify({ updatedAt: Date.now() + 1000, myPlatforms: ['max', 'disney'] }) }));
  assert.deepEqual(put.body.myPlatforms, ['max', 'disney']);
  assert.deepEqual(settings.get().myPlatforms, ['max', 'disney']);

  settings.update({ sync: { shareTmdbKey: true } });
  assert.equal((await j(await fetch(base + '/v1/state', { headers: auth }))).body.tmdbKey, 'sekret');

  srv.removeDevice(settings.get().sync.devices[0].id);
  assert.equal((await fetch(base + '/v1/state', { headers: auth })).status, 401);
});

test('5 złych kodów zamyka parowanie', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-'));
  const settings = new Settings(dir);
  settings.update({ sync: { port: 0 } });
  const srv = new SyncServer({ settings, appVersion: '0' });
  await srv.start();
  t.after(async () => { await srv.stop(); fs.rmSync(dir, { recursive: true }); });
  const base = `http://127.0.0.1:${srv.server.address().port}`;
  const { pairingCode } = srv.newPairingCode();
  const wrong = String((Number(pairingCode) + 1) % 1e6).padStart(6, '0');
  for (let i = 0; i < 5; i++) await fetch(base + '/v1/pair', { method: 'POST', body: JSON.stringify({ code: wrong }) });
  assert.equal((await fetch(base + '/v1/pair', { method: 'POST', body: JSON.stringify({ code: pairingCode }) })).status, 403);
});
