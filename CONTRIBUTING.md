# Contributing to WatchMeVod

Thanks for helping! Issues and pull requests are welcome, in English or Polish.

## Before you start

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- WatchMeVod only opens the official websites and apps of streaming services. Contributions that bypass DRM,
  download content, or share accounts will not be accepted.
- Do not add service logos or other trademarked artwork to the repository; logos are downloaded at runtime.

## Project layout and checks

| Part | Folder | Tests |
|---|---|---|
| Linux app (Electron) | `desktop/` | `cd desktop && npm ci && npm test` |
| Sync server and web panel | `server/` | `cd server && npm test` |
| Android TV and phone | `android-tv/` | `cd android-tv && ./gradlew :core:testDebugUnitTest :app:assembleRelease :phone:assembleRelease` |

Node.js 22+ and JDK 21 are required. The same checks run on every pull request.

## Guidelines

- **Strings:** user-facing text is written in English in the code and goes through `t()` (desktop, web panel)
  or `tr()` (Android). Add the Polish translation to `desktop/src/i18n/pl.js`, `server/web/pl.js`
  or `android-tv/core/.../Pl.kt`; tests fail when a translation is missing or unused.
  `desktop/src/i18n/i18n.js` and `server/web/i18n.js` must stay identical.
- **New service:** one entry in `shared/services.json`.
- **License header:** every new source file starts with `SPDX-License-Identifier: GPL-3.0-or-later`.
- **No private data:** never commit real IP addresses, domains, accounts, tokens, signing keys or personal paths.
  Use examples such as `192.168.1.20` and `wmv.example.com`.
- **Versions** follow `RR.G.P` (see the README); maintainers bump them when releasing.

By contributing you agree that your work is licensed under the GPL-3.0-or-later.
