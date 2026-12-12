# WatchMeVod

Wszystkie serwisy VOD w jednym programie i odpowiedź na pytanie **„gdzie obejrzę ten film?”**
bez przeklikiwania kolejnych platform.

*All your streaming services in one app, plus a "where can I watch it?" search. Linux desktop now, Android TV next.*

- **Linux (desktop):** pełnoprawny program z kafelkami serwisów. Każdy serwis działa we własnej,
  trwałej sesji (logujesz się raz). Odtwarzanie DRM (Widevine) zapewnia
  [castLabs Electron](https://github.com/castlabs/electron-releases).
- **Tryb TV:** pełny ekran, duże kafelki, sterowanie strzałkami, pilotem albo padem.
- **Gdzie obejrzę:** wyszukiwarka oparta na [TMDB](https://www.themoviedb.org/). Pokazuje abonament,
  wypożyczenie i kupno w Twoim regionie (dane JustWatch), a kliknięcie serwisu otwiera go od razu z wyszukanym tytułem.
- **Filtr „tylko moje platformy”**: pokazuje tylko to, co możesz obejrzeć w swoich abonamentach.
- **Synchronizacja PC ↔ Android TV** w sieci domowej, bez chmury ([protokół](shared/sync-protocol.md)).
- **Android TV:** w przygotowaniu ([plan](docs/ANDROID-TV.md)). Launcher natywnych aplikacji serwisów z tą samą wyszukiwarką.

## Obsługiwane serwisy

Netflix, HBO Max, Disney+, Prime Video, Apple TV+, SkyShowtime, Player, Polsat Box Go, TVP VOD,
Canal+, YouTube, Twitch, CDA. Lista jest w [`shared/services.json`](shared/services.json); dodanie
serwisu to jeden wpis w tym pliku.

## Ograniczenia, o których warto wiedzieć

- Na Linuxie dostępny jest wyłącznie Widevine **L3** (programowy). Serwisy ograniczają przez to jakość,
  na przykład Netflix do 720p–1080p. Tak samo jest w Chrome i Firefoksie na Linuxie i program tego nie obejdzie.
- Logowanie przez Google bywa blokowane we „wbudowanych przeglądarkach”. Jeśli serwis ma logowanie
  e-mailem, użyj go.
- WatchMeVod nie obchodzi zabezpieczeń ani nie pobiera filmów. Otwiera oficjalne strony serwisów,
  w których logujesz się własnym kontem.

## Uruchomienie ze źródeł

Wymagany Node.js 22+.

```bash
cd desktop
npm install          # pobiera castLabs Electron z Widevine
npm test             # testy logiki (bez okna)
npm start            # uruchomienie
npm run dist         # AppImage w desktop/dist/
```

Przy pierwszym uruchomieniu castLabs Electron pobiera moduł Widevine (kilka sekund). Stan widać w Ustawieniach → O programie.

### Klucz TMDB

Wyszukiwarka potrzebuje darmowego klucza: załóż konto na themoviedb.org, wejdź w
*Ustawienia → API* i wklej w WatchMeVod „Klucz API” albo „Token dostępu do API (v4)”. Klucz jest
zapisany tylko lokalnie (`~/.config/WatchMeVod/settings.json`).

## Skróty

| Klawisz | Działanie |
|---|---|
| `/` | wyszukiwarka |
| `F10`, `Ctrl+Backspace`, `2× Esc` | powrót z serwisu do WatchMeVod |
| `Esc` / `Backspace` | wstecz (ekran Start) |
| strzałki, `Enter` (tryb TV) | nawigacja i wybór; pad: krzyżak/gałka, A, B |

## Struktura

```
desktop/   aplikacja na Linuxa (Electron, bez frameworka UI)
  src/main/      proces główny: widoki serwisów, TMDB, ustawienia, serwer synchronizacji
  src/renderer/  interfejs (HTML/CSS/JS), nawigacja przestrzenna dla trybu TV
  test/          testy node:test
shared/    wspólne dla wszystkich platform: lista serwisów, protokół synchronizacji
docs/      plany i dokumentacja
```

## Licencja

[GPL-3.0-or-later](LICENSE). Dane o filmach pochodzą z TMDB. Ten produkt korzysta z API TMDB, ale nie jest
przez TMDB wspierany ani certyfikowany. Dane o dostępności w serwisach dostarcza JustWatch przez TMDB.
Nazwy serwisów są znakami towarowymi ich właścicieli. WatchMeVod nie jest z nimi powiązany.
