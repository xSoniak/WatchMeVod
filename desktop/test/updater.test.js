// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Updater, compareVersions } = require('../src/main/updater');

test('porównanie wersji', () => {
  assert.equal(compareVersions('26.21.0', '26.20.9'), 1);
  assert.equal(compareVersions('26.9.0', '26.10.0'), -1);
  assert.equal(compareVersions('26.21.0', '26.21.0-dev'), 0);
});

function fakeCloud(files, { loggedIn = true } = {}) {
  return {
    loggedIn,
    async updateInfo() {
      return files.info;
    },
    async downloadUpdate(_app, _v, dest, onProgress) {
      fs.writeFileSync(dest, files.body);
      onProgress(files.body.length, files.body.length);
      return crypto.createHash('sha256').update(files.body).digest('hex');
    },
  };
}

test('podmienia AppImage, usuwa stary i uruchamia nowy', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-upd-'));
  const old = path.join(dir, 'WatchMeVod-26.20.0-x86_64.AppImage');
  fs.writeFileSync(old, 'old');
  const body = Buffer.from('new appimage');
  const info = { app: 'pc', version: '26.21.0', size: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex'), name: 'WatchMeVod-26.21.0-x86_64.AppImage' };
  let launched = null;
  const u = new Updater({ cloud: fakeCloud({ info, body }), current: '26.20.0', appImage: old, relaunch: (f) => (launched = f) });
  assert.equal((await u.check()).newer, true);
  const r = await u.install();
  const dest = path.join(dir, info.name);
  assert.equal(r.installed, dest);
  assert.equal(launched, dest);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.readFileSync(dest, 'utf8'), 'new appimage');
  assert.equal(fs.statSync(dest).mode & 0o111, 0o111);
  fs.rmSync(dir, { recursive: true });
});

test('zła suma kontrolna i brak nowszej wersji niczego nie ruszają', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wmv-upd-'));
  const old = path.join(dir, 'WatchMeVod-26.20.0-x86_64.AppImage');
  fs.writeFileSync(old, 'old');
  const body = Buffer.from('x');
  let launched = false;
  const bad = new Updater({ cloud: fakeCloud({ info: { version: '26.21.0', sha256: '00', name: 'WatchMeVod-26.21.0-x86_64.AppImage' }, body }), current: '26.20.0', appImage: old, relaunch: () => (launched = true) });
  assert.equal((await bad.install()).error, 'bad_checksum');
  const same = new Updater({ cloud: fakeCloud({ info: { version: '26.20.0' }, body }), current: '26.20.0', appImage: old, relaunch: () => (launched = true) });
  assert.equal((await same.install()).newer, false);
  assert.equal((await new Updater({ cloud: fakeCloud({ info: {} }, { loggedIn: false }), current: '26.20.0', appImage: old }).check()).error, 'not_logged_in');
  assert.equal((await new Updater({ cloud: fakeCloud({ info: {} }), current: '26.20.0', appImage: null }).install()).error, 'not_appimage');
  assert.equal(launched, false);
  assert.deepEqual(fs.readdirSync(dir), ['WatchMeVod-26.20.0-x86_64.AppImage']);
  fs.rmSync(dir, { recursive: true });
});
