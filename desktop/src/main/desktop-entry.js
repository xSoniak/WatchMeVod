// SPDX-License-Identifier: GPL-3.0-or-later
// Ikona programu w panelu (Wayland). Na Waylandzie okno nie przekazuje ikony: panel szuka pliku
// .desktop o nazwie programu (app_id = „watchmevod”). AppImage takiego pliku nie instaluje, więc
// panel pokazywał samą literę „W”. Przy starcie z AppImage zapisujemy plik .desktop i ikonę
// w katalogu użytkownika (~/.local/share) – tylko gdy czegoś brakuje albo AppImage zmienił miejsce.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP_ID = 'watchmevod';

function dataHome(env = process.env) {
  return env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
}

function desktopFile(appImage) {
  // Ścieżka w cudzysłowie: AppImage może leżeć w katalogu ze spacjami.
  const exec = `"${appImage.replace(/(["`$\\])/g, '\\$1')}"`;
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=WatchMeVod',
    'Comment=All your VOD services in one app',
    'Comment[pl]=Wszystkie serwisy VOD w jednym programie',
    `Exec=${exec} %U`,
    `TryExec=${appImage}`,
    `Icon=${APP_ID}`,
    `StartupWMClass=${APP_ID}`,
    'Categories=AudioVideo;Video;Player;',
    'Terminal=false',
    '# Written by WatchMeVod (AppImage) – remove it together with the app.',
    '',
  ].join('\n');
}

function writeIfChanged(file, data) {
  try {
    if (Buffer.compare(fs.readFileSync(file), Buffer.from(data)) === 0) return false;
  } catch { /* brak pliku */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return true;
}

// Zwraca listę zapisanych plików (pusta, gdy wszystko było aktualne albo to nie AppImage).
function integrate({ appImage = process.env.APPIMAGE, assetsDir, env = process.env } = {}) {
  if (!appImage || process.platform !== 'linux') return [];
  const home = dataHome(env);
  const written = [];
  const files = [
    [path.join(home, 'applications', `${APP_ID}.desktop`), desktopFile(appImage)],
    [path.join(home, 'icons', 'hicolor', 'scalable', 'apps', `${APP_ID}.svg`), fs.readFileSync(path.join(assetsDir, 'logo.svg'))],
    [path.join(home, 'icons', 'hicolor', '512x512', 'apps', `${APP_ID}.png`), fs.readFileSync(path.join(assetsDir, 'logo.png'))],
  ];
  for (const [file, data] of files) if (writeIfChanged(file, data)) written.push(file);
  return written;
}

module.exports = { integrate, desktopFile, APP_ID };
