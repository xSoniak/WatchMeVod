#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Start serwera synchronizacji. Konfiguracja przez zmienne środowiskowe (server/README.md).
'use strict';

const { createApp } = require('./app');
const { version } = require('../package.json');

const env = process.env;
const port = Number(env.WMV_PORT || 47800);
const host = env.WMV_HOST || '0.0.0.0';
const publicUrls = String(env.WMV_PUBLIC_URLS || '')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter((s) => /^https?:\/\/[^\s/]+$/i.test(s));

const { server, db, imdbEpisodes } = createApp({
  dataDir: env.WMV_DATA || '/data',
  version,
  name: env.WMV_NAME || 'WatchMeVod',
  publicUrls,
  trustProxy: env.WMV_TRUST_PROXY === '1' || env.WMV_TRUST_PROXY === 'true',
  sharedDir: env.WMV_SHARED,
  updatesDir: env.WMV_UPDATES,
});

server.listen(port, host, () => {
  console.log(`WatchMeVod Sync ${version} listening on ${host}:${port}`);
  if (publicUrls.length) console.log(`Addresses for devices: ${publicUrls.join(", ")}`);
  if (!db.users().length) console.log("No accounts yet: open the panel in a browser and create the admin account.");
  imdbEpisodes.refreshInBackground();
});

function shutdown() {
  server.close();
  server.closeAllConnections();
  db.flush();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
