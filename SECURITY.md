# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through
GitHub: **Security → Report a vulnerability** on this repository. You will get a reply as soon as possible,
and the fix will be released before the details are made public.

Especially relevant areas:

- the sync server (`server/`): accounts, sessions, device linking codes, the web panel;
- encrypted service logins synced between devices;
- the local PC ↔ TV pairing protocol;
- handling of Chrome extensions in the desktop app.

## Supported versions

Only the latest release of each part (Linux app, Android apps, sync server) receives security fixes.

## Known issues

- `adm-zip`, used by `electron-chrome-web-store` to unpack Chrome extensions, has published advisories without
  a fixed release yet. It only unpacks extensions downloaded from the Chrome Web Store.
