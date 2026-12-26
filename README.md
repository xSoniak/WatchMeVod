<p align="center">
  <img src="desktop/src/assets/logo.svg" alt="WatchMeVod logo" width="128" height="128">
</p>

<h1 align="center">WatchMeVod</h1>

<p align="center">All your streaming services in one app – and an answer to “where can I watch this?”</p>

<p align="center"><b>English</b> · <a href="README.pl.md">Polski</a></p>

No more clicking through every platform to find a film. For Linux desktops, Android TV / Google TV, Android phones,
and any browser through the sync server.

- **Linux (desktop):** a full app with a cinema-style home screen: big service tiles, a background
  that takes the colour of the selected service, and the search box in the middle. You sign in once and the
  session stays. DRM playback (Widevine) comes from [castLabs Electron](https://github.com/castlabs/electron-releases).
- **TV mode:** full screen, big tiles, navigation with arrow keys, a remote or a gamepad. Every list picker
  (e.g. region) opens a dialog you can always leave with Esc or the B button.
- **Remote control inside services (TV mode):** service websites do not handle arrow keys, so WatchMeVod
  draws a focus frame over them. Arrows move it between tiles and buttons, Enter clicks, Backspace goes back.
  In the player, arrows seek and Enter pauses. The overlay only draws and clicks; it never touches
  DRM-protected playback. You can turn it off in Settings.
- **Panel icon:** when started from the AppImage, WatchMeVod writes `watchmevod.desktop` and its icon to
  `~/.local/share`, which is where Wayland panels take the window icon from.
- **Where to watch:** a search box that uses public [JustWatch](https://www.justwatch.com/) data, with no
  key and no account. It shows subscription, rent, buy and cinema offers in your region, with quality
  (SD/HD/4K) and the IMDb rating in the top-right corner of each card. For TV series, clicking the rating opens
  a colour-coded episode ratings grid (official IMDb datasets via the sync server, or TVMaze fallback without a server).
  Clicking a service opens **that film's page** in the service right away.
- **Service logos** are downloaded to your computer (from JustWatch, or from your own folder or URL).
  The code does not include them.
- **YouTube ad blocking** is built in and on by default: uBlock Origin / EasyList filters (Ghostery engine)
  plus a skipper that mutes and fast-forwards an ad that slips through. It can be enabled for other services too.
- **Plex and Jellyfin on your own server** with two addresses, at home and away. When opening it, WatchMeVod
  checks whether the home address answers and falls back to the public one if it does not.
  The search also checks your library (the "Also on my Plex / Jellyfin" switch): a film you have on your
  server gets a "Your server" button that opens that exact item. Sign in once on the server's tile. The
  query runs alongside JustWatch, so a slow or switched-off server never delays the services' results.
  It works on the computer, phone, TV and in the browser panel: the computer sends the server sign-in to
  the other devices encrypted with your account key (the "sync sign-ins" option). The phone signs in with
  the password; a TV connected with the QR code gets the account key in an encrypted envelope from the device
  that approves the code (the panel on your phone then asks for the password once). The panel asks for the
  password once per browser tab. Plex needs your own
  server's address. No computer? Sign in to Jellyfin once on the phone (Settings → Your Jellyfin) or in the
  browser panel (Settings → Your Jellyfin), or connect Plex in Settings → Your Plex (you sign in on the Plex
  website, WatchMeVod finds your server): the sign-in goes to your other devices the same encrypted way.
- **Chrome extensions** (e.g. Bitwarden, uBlock Origin Lite) from the Chrome Web Store or a pasted link.
  They work in every service and their icons sit in the service toolbar.
- **One film at a time:** when something starts playing in one service, the others pause.
- **"Now playing" pill** on the home screen: what is playing and where, with pause and a one-click way back.
  A setting pauses the film when you leave the service (on by default).
- **Continue watching** on the home screen: one row with everything you have started, across all services,
  with artwork, episode and progress bar. Clicking it takes you back to the film in the service. The list is
  built from two sources: what you watch inside WatchMeVod, and the "continue watching" lists of your accounts
  (YouTube, Netflix, HBO Max, Disney+, SkyShowtime), so it includes what you watch on your TV or phone. Since
  26.21.0 it also shows what you have started on your own **Jellyfin** (Resume) and **Plex** (On Deck) – on the
  computer, phone, TV and in the panel; each device asks your server itself with the same sign-in as the search. On Android TV a Jellyfin item opens in the Jellyfin app (since 26.21.1) and a Plex item resumes in the Plex app (since 26.22.0) when the app is installed.
  **Each service can be turned off separately** in Settings → General → Continue watching; for Netflix you pick
  the profile. At most 3 items per service are shown (adjustable from 1 to 5, shared by the computer and TV).
  Fetching runs in a hidden, muted tab signed in to your account (every 30 minutes). The list stays on your
  computer and goes only to a paired TV or phone (or to your own sync server). Remove an item with its ×.
- **Interface language:** English and Polish on every platform. In Settings choose "System" (the default:
  Polish when the system is in Polish, English otherwise), "Polski" or "English". The choice is per device
  (not synced). Strings in the code are English; the Polish dictionaries are `desktop/src/i18n/pl.js`,
  `server/web/pl.js` and `android-tv/core/.../Pl.kt`, and tests make sure no string is missing.
- **Your own websites:** the **+** tile on the home screen adds any site by its address (a name and a
  colour are filled in; the logo is the site's own icon, but only a sharp one of at least 96 px – a smaller
  one is replaced by letters rather than a pixelated image). It opens inside WatchMeVod like the services do,
  so you stay signed in, and with a sync server its sign-in travels to your other computers encrypted, just
  like the services' (https sites only). Right-click the tile or use Settings → Service accounts to edit
  or remove it. On the Android TV it opens in a built-in browser driven by the remote (a pointer moved with
  the arrows, OK clicks, Back goes back), and a TV connected to the server (with the password, or with a
  code approved together with the account key) also gets the sign-ins from the computer. On the phone and in the browser version it opens in the web browser. With a
  sync server you can also add, edit and remove websites on the phone (the **+** tile or Settings → Your
  websites; hold a tile to edit it) and in the browser version.
- **"Only my platforms" filter:** shows only what you can watch with your subscriptions.
- **Tonight** (since 26.23.0 on Android, 26.19.0 on the computer, 26.22.0 in the browser panel): a tab
  for picking a film for the evening, **only from the platforms ticked as yours**. "Random pick" draws 5 titles
  by type (films by default, series or both), genre, years, length and "subscription only"; "For two" takes
  one title from each of you and finds 5 similar ones, putting those similar to both first ("Suits you both");
  other parts of the two series are left out (since 26.23.1) and the deck has at most one film per series.
  Since 26.24.0 both draw well-rated, known titles first (IMDb 6.5+ with 20,000+ votes, then 6.0+ with 3,000+,
  only then anything), cards show the IMDb rating, "Show other suggestions" gives a new set for the same two
  titles, and on the phone you can set how many cards one draw gives (3/5/10/15, default 5).
  Since 26.26.0 (computer 26.22.0, web panel 26.25.0) both modes have an “Origin” filter with “Polish only”
  (JustWatch production country PL, co-productions included); it is shown only when the app language is Polish.
  The results come as a deck of cards: the top card has the poster, title and a short description, the next
  ones peek out to the right (swipe, arrows or the remote). Picking the card opens the film in the service.
  Data: JustWatch (random titles and "similar titles"); the rules are shared in `shared/tonight.js` and
  `android-tv/core/.../Tonight.kt`.
- **Household accounts on the phone** (since 26.24.0): an administrator signed in on the phone gets
  Settings → Household accounts – the same as in the browser panel: list of accounts, add an account,
  set a new password, remove an account.
- **Updates from your sync server** (since 26.25.0 on Android, 26.21.0 on the computer): Settings → “Check for
  updates” on the TV, phone and computer. The app only checks and says “You have the latest version” or
  “Version … is available”; only the “Download and install” button (since 26.27.0, PC 26.23.0) downloads the newer
  file from the sync server, checks its SHA-256 and installs it (Android: the system installer asks for confirmation;
  computer: the new AppImage replaces the old one next to it and the app restarts). The administrator copies the
  release files to the server's `updates` folder ([server/README.md](server/README.md#aktualizacje-aplikacji)).
- **Sync server (Docker, e.g. on a NAS):** one account for all your computers, phones and TVs: settings,
  continue watching and service logins (encrypted on the computer). Local address at home, a domain away
  from home. A TV links with a code or a QR code. Every device keeps a full copy and works without the server.
  Details: [server/README.md](server/README.md), [protocol 2](shared/sync-protocol-v2.md),
  and a visual [sync map](docs/sync-map.html) (open it in a browser). These documents are in Polish.
- **WatchMeVod in the browser** (served by the sync server): continue watching, your platforms, the
  "where to watch" search and settings on any computer or tablet. Films open on the services' own websites.
- **PC ↔ Android TV / phone sync without a server** on your home network ([protocol 1](shared/sync-protocol.md)).
- **Android TV / Google TV:** a launcher for the services' native apps with the same "where to watch" search
  (an offer opens the film in the service's app), voice search, pairing with the computer by code,
  and the continue-watching row from the computer. Details (Polish): [docs/ANDROID-TV.md](docs/ANDROID-TV.md).
- **Android phone:** the same for touch: home with continue watching, search, pairing with the computer, plus
  "Share → WatchMeVod" from any app, which searches for the title straight away.
  Details (Polish): [docs/ANDROID-PHONE.md](docs/ANDROID-PHONE.md).

## Screenshots

**Linux app:** home screen with *Continue watching* from all services, and the "where to watch" search.

<p>
  <img src="docs/screenshots/desktop-home.webp" alt="Linux app: home screen" width="49%">
  <img src="docs/screenshots/desktop-search.webp" alt="Linux app: where-to-watch search" width="49%">
</p>

**TV mode and Android TV / Google TV:** big tiles for the remote, the same search with offers that open the service's app; the remote moves card by card and OK opens a card's services.

<p>
  <img src="docs/screenshots/desktop-tv-mode.webp" alt="Linux app in TV mode" width="32%">
  <img src="docs/screenshots/android-tv-home.webp" alt="Android TV: home screen" width="32%">
  <img src="docs/screenshots/android-tv-search.webp" alt="Android TV: search" width="32%">
</p>

**Android phone and the web panel** (served by your own sync server):

<p>
  <img src="docs/screenshots/phone-home.webp" alt="Android phone: home screen" width="22%">
  <img src="docs/screenshots/phone-search.webp" alt="Android phone: search" width="22%">
  <img src="docs/screenshots/web-panel.webp" alt="WatchMeVod in the browser" width="52%">
</p>

<sub>Screenshots use a demo profile. Film artwork and service logos come from JustWatch and belong to their owners;
*Big Buck Bunny* © Blender Foundation (CC BY 3.0).</sub>

## Supported services

Netflix, HBO Max, Disney+, Prime Video, Apple TV+, SkyShowtime, Player, Polsat Box Go, Netia Go, TVP VOD,
Canal+, YouTube, Twitch, CDA, Pilot WP, Rakuten TV, MUBI, Crunchyroll, FILMBOX+, Cinobo,
Plex (app.plex.tv or your own server) and **Jellyfin** (your own server). Anything else can be added as
your own website with the **+** tile.
You enter server addresses in Settings → Service accounts; the repository contains no addresses.
The Jellyfin logo is taken from your server. The list lives in [`shared/services.json`](shared/services.json);
adding a service is one entry in that file.

## Known limitations

- Linux only gets Widevine **L3** (software). Services limit quality because of it, e.g. Netflix to
  720p–1080p. Chrome and Firefox on Linux are in the same position and the app cannot get around it.
- Google blocks sign-in in apps that pretend to be Chrome ("This browser or app may not be secure").
  So on Google sign-in pages WatchMeVod identifies itself as what it is (Electron), and Google lets it in.
  If Google changes this, use e-mail sign-in where the service offers it.
- Continue watching reads the lists the way the service's website shows them. Services have no official
  API for this, so a change on their side can break one service for a while (Settings shows the error next
  to it; the others keep working). Prime Video, Polsat Box Go and CDA are not supported yet.
- WatchMeVod does not bypass any protection and does not download films. It opens the official service
  websites, where you sign in with your own account.
- FILMBOX+ and Cinobo have no search link, so "where to watch" copies the title to the clipboard and opens
  the service's home page. Cinobo has no Android app.
- Your own websites: in the browser version they can be added only with a sync server (they are stored
  there); the phone and TV keep them locally without a server and move them to it on the first sign-in;
  paired directly with a computer, they also get the computer's sites. The TV's built-in browser uses the system WebView: some services refuse
  embedded browsers, and protected (Widevine) video depends on the TV itself. Sign-ins move between
  devices only for https sites, and to the TV only when it has the account key (password sign-in or a code
  approved with the key).

## Running from source

Node.js 22+ is required.

```bash
cd desktop
npm install          # downloads castLabs Electron with Widevine
npm test             # logic tests (no window)
npm start            # run
npm run dist         # AppImage in desktop/dist/
```

On first start castLabs Electron downloads the Widevine module (a few seconds). Its status is shown in
Settings → About.

Sync server: `cd server && npm test && npm start` (no dependencies), or see [server/README.md](server/README.md)
for Docker and TrueNAS.

Android (JDK 21, Android SDK):

```bash
cd android-tv
./gradlew :core:testDebugUnitTest :app:assembleRelease :phone:assembleRelease
```

Without a `keystore.properties` file (or the `WMV_KEYSTORE_*` environment variables) release APKs are signed
with the debug key.

### Data source

Search uses the same public interface as the justwatch.com website. It is not an official API: JustWatch may
change it, and the search will then report a data-format change. Queries are kept in one place per platform
([`desktop/src/main/justwatch.js`](desktop/src/main/justwatch.js), [`server/src/justwatch.js`](server/src/justwatch.js),
[`shared/tonight.js`](shared/tonight.js), and `android-tv/core/.../data/JustWatch.kt`), so any fix is easy to apply.
A request is sent only when you search, and results are kept in memory for 6 hours.

When JustWatch has no description in the chosen description language (it then quietly returns the English
one), the app spots it by also fetching the English text and translates the description with the free public
Google Translate address – no key, no Google library; only the description text is sent. If the translator
does not answer, the card says "No description in the chosen language". Code: [`shared/translate.js`](shared/translate.js)
(PC and web panel) and `android-tv/core/.../data/Translator.kt` (TV and phone).

### Logos

Service logos are trademarks of their owners and cannot be covered by the GPL, so **the repository does not
contain them**. The app downloads them to the user's computer (`~/.config/WatchMeVod/logos/`). Settings let
you pick the source:

- **JustWatch:** the default, automatic,
- **custom:** a folder with `<id>.svg|png|webp|jpg` files (e.g. `netflix.png`) or a URL with `{id}`,
  for example `https://example.org/logos/{id}.png`,
- **no logos:** names on coloured tiles.

### Ad blocking and extensions

- Blocking works only in the services ticked in Settings (YouTube by default). Filter lists are downloaded
  on first use and refreshed every 24 h, so fixes arrive without an app update.
- YouTube punishes ad blocking on the server side: a video can sit on a black screen for about as long as the
  ad would have lasted (usually 5–20 s). WatchMeVod says so in the player. Reloading restarts the wait,
  so it does not help. Without blocking, the ad plays during that time.
- All services share one browser session. Logins stay separate anyway, because every service has its own
  domain, and an extension is installed once. "Clear" in Settings removes one service's data.
- Settings → Extensions lists extensions with "Open" (the extension's window, e.g. Bitwarden sign-in),
  "Settings" and "Remove". Inside a service, extension features are also in the right-click menu.
- Extensions must be Manifest V3. Electron does not support every Chrome API, so some extension features
  may not work (Bitwarden sign-in and vault do). While ad blocking is on anywhere, extensions do not get
  `chrome.webRequest` (an Electron limitation).

## Shortcuts

| Key | Action |
|---|---|
| `/` | search |
| `F10`, `Ctrl+Backspace`, `2× Esc` | back from a service to WatchMeVod |
| `Esc` / `Backspace` | back (home screen) |
| arrows, `Enter` (TV mode) | navigate and select; gamepad: D-pad/stick, A, B |

## Layout

```
desktop/   the Linux app (Electron, no UI framework)
  src/main/      main process: service views, JustWatch, logos, settings, sync server
  src/renderer/  interface (HTML/CSS/JS), spatial navigation for TV mode
  src/i18n/      translations (shared with the web panel)
  test/          node:test tests
server/    WatchMeVod Sync server (Node.js, no dependencies, Docker, web panel)
android-tv/ Android apps (Kotlin, Compose)
  core/   shared: data (JustWatch, sync, service apps), screen state, translations, JUnit tests
  app/    Android TV / Google TV (Compose for TV)
  phone/  phone (Material 3)
shared/    shared by all platforms: service list, sync protocol, "Tonight" rules, description translation
docs/      plans and documentation
```

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Please report vulnerabilities privately as described in
[SECURITY.md](SECURITY.md).

## License

[GPL-3.0-or-later](LICENSE). Film and availability data comes from JustWatch. Service names and logos are
trademarks of their owners and are used only to identify the service. WatchMeVod is not affiliated with
JustWatch or with any streaming service.

## Third-party components

| Library | License | Used for |
|---|---|---|
| castLabs Electron | MIT (+ Google's Widevine CDM) | browser engine with DRM |
| @ghostery/adblocker-electron | MPL-2.0 | ad blocking |
| electron-chrome-extensions, electron-chrome-web-store | MIT | Chrome extensions |
| AndroidX, Jetpack Compose, Compose for TV, Material 3 | Apache-2.0 | Android interface |
| OkHttp, kotlinx.serialization, Coil | Apache-2.0 | networking, JSON, images (Android) |
| ZXing core | Apache-2.0 | QR code for linking a TV to the server |

Filter lists (EasyList, uBlock Origin) are downloaded at runtime and are not part of the repository.

## Versions

Numbering is **RR.G.P**: RR = year (2026 → 26), G = major version (new features), P = patch.
G and P are not reset at the start of a year; only RR changes. The first version was **26.1.0**.
