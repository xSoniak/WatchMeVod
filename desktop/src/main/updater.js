// SPDX-License-Identifier: GPL-3.0-or-later
// Aktualizacja AppImage z serwera WatchMeVod Sync: nowy plik obok obecnego, sprawdzenie SHA-256,
// usunięcie starego i ponowne uruchomienie.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const APP = 'pc';
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const NAME_RE = /^WatchMeVod-\d{1,4}\.\d{1,4}\.\d{1,4}-x86_64\.AppImage$/;

function compareVersions(a, b) {
  const p = (v) => String(v || '').replace(/-.*$/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const x = p(a);
  const y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

class Updater {
  /** cloud: CloudSync, current: wersja tej aplikacji, appImage: ścieżka z $APPIMAGE (pusta poza AppImage) */
  constructor({ cloud, current, appImage, onProgress = () => {}, relaunch }) {
    this.cloud = cloud;
    this.current = current;
    this.appImage = appImage || null;
    this.onProgress = onProgress;
    this.relaunch = relaunch;
    this.busy = false;
  }

  async check() {
    if (!this.cloud.loggedIn) return { current: this.current, error: 'not_logged_in' };
    const info = await this.cloud.updateInfo(APP);
    const latest = info.version || null;
    return { current: this.current, latest, size: info.size || 0, newer: !!latest && compareVersions(latest, this.current) > 0, info };
  }

  async install() {
    if (this.busy) return { error: 'busy' };
    if (!this.appImage) return { current: this.current, error: 'not_appimage' };
    this.busy = true;
    try {
      const c = await this.check();
      if (c.error || !c.newer) return c;
      if (!VERSION_RE.test(String(c.latest || '')) || !c.info?.sha256) return { ...c, error: 'bad_checksum' };
      const name = NAME_RE.test(c.info.name || '') ? c.info.name : `WatchMeVod-${c.latest}-x86_64.AppImage`;
      const dir = path.dirname(this.appImage);
      try {
        fs.accessSync(dir, fs.constants.W_OK);
      } catch {
        return { ...c, error: 'not_writable' };
      }
      const dest = path.join(dir, name);
      const tmp = path.join(dir, `.${name}.new`);
      const sha = await this.cloud.downloadUpdate(APP, c.latest, tmp, (done, total) => this.onProgress({ done, total: total || c.size }));
      if (sha !== c.info.sha256) {
        fs.rmSync(tmp, { force: true });
        return { ...c, error: 'bad_checksum' };
      }
      fs.chmodSync(tmp, 0o755);
      fs.renameSync(tmp, dest);
      if (path.resolve(dest) !== path.resolve(this.appImage)) fs.rmSync(this.appImage, { force: true });
      this.relaunch(dest);
      return { ...c, installed: dest };
    } finally {
      this.busy = false;
    }
  }
}

// Uruchamia nowy plik, gdy ten proces się zakończy (blokada jednej instancji musi być już zwolniona).
function relaunchAfterExit(file, args = [], pid = process.pid) {
  const env = { ...process.env };
  for (const k of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'CHROME_DESKTOP']) delete env[k];
  // Pliki otwarte przez starego Electrona (bez O_CLOEXEC) zamykamy, inaczej stary obraz AppImage zostałby zamontowany.
  const script = 'for f in /proc/$$/fd/*; do n=${f##*/}; [ "$n" -gt 2 ] 2>/dev/null && eval "exec $n>&-" 2>/dev/null; done; ' +
    'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; shift; exec "$@"';
  const shell = fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
  const child = spawn(shell, ['-c', script, 'wmv-update', String(pid), file, ...args], {
    detached: true,
    stdio: 'ignore',
    env,
  });
  child.unref();
}

module.exports = { Updater, compareVersions, relaunchAfterExit, NAME_RE };
