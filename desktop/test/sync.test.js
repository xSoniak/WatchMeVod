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
  assert.deepEqual(mergeState({ updatedAt: 10 }, { updatedAt: 20, myPlatforms: ['netflix'], uiMode: 'tv' }), { updatedAt: 20, myPlatforms: ['netflix'] });
  assert.equal(mergeState({ updatedAt: 0 }, { updatedAt: 1, myPlatforms: 'zle' }), null);
  assert.deepEqual(mergeState({ updatedAt: 0 }, { updatedAt: 2, continuePerService: 5 }), { updatedAt: 2, continuePerService: 5 });
  assert.deepEqual(mergeState({ updatedAt: 0 }, { updatedAt: 2, continuePerService: 0 }), { updatedAt: 2 });
});

test('parowanie i wymiana stanu przez HTTP', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-'));
  const settings = new Settings(dir);
  settings.update({ myPlatforms: ['netflix'], sync: { port: 0 } });
  const cont = [{ key: 'netflix:netflix.com/watch/1', serviceId: 'netflix', title: 'Film', subtitle: null, image: null, url: 'https://www.netflix.com/watch/1', resumeUrl: null, progress: 0.5, updatedAt: 5, position: 1, extra: 'x' }];
  const srv = new SyncServer({ settings, appVersion: '0.0.0', getContinue: () => cont });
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
  const pair = await j(await fetch(base + '/v1/pair', { method: 'POST', body: JSON.stringify({ code: pairingCode, deviceName: 'Living room TV' }) }));
  assert.equal(pair.status, 200);
  assert.deepEqual(pair.body.state.myPlatforms, ['netflix']);
  assert.equal(srv.status().pairingCode, null, 'kod jednorazowy');
  assert.equal(settings.get().sync.devices[0].name, 'Living room TV');
  assert.ok(!JSON.stringify(settings.get()).includes(pair.body.token), 'token nie jest zapisany jawnie');

  const auth = { authorization: `Bearer ${pair.body.token}` };
  const put = await j(await fetch(base + '/v1/state', { method: 'PUT', headers: auth, body: JSON.stringify({ updatedAt: Date.now() + 1000, myPlatforms: ['max', 'disney'] }) }));
  assert.deepEqual(put.body.myPlatforms, ['max', 'disney']);
  assert.deepEqual(settings.get().myPlatforms, ['max', 'disney']);

  assert.equal((await j(await fetch(base + '/v1/state', { headers: auth }))).body.region, 'PL');

  assert.equal((await fetch(base + '/v1/continue')).status, 401);
  const c = await j(await fetch(base + '/v1/continue', { headers: auth }));
  assert.deepEqual(c.body.items, [{ key: 'netflix:netflix.com/watch/1', serviceId: 'netflix', title: 'Film', subtitle: null, image: null, url: 'https://www.netflix.com/watch/1', progress: 0.5, updatedAt: 5 }]);

  assert.equal((await fetch(base + '/v1/sites')).status, 401);
  settings.update({ customSites: [{ id: 'site-0a1b2c3d4e', name: 'Arte', url: 'https://www.arte.tv/', color: '#7C4DFF', at: 1 }, { id: 'zle', name: 'X', url: 'javascript:1' }] });
  const sites = await j(await fetch(base + '/v1/sites', { headers: auth }));
  assert.deepEqual(sites.body.items, [{ id: 'site-0a1b2c3d4e', name: 'Arte', url: 'https://www.arte.tv/', color: '#7C4DFF', icon: null }]);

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
