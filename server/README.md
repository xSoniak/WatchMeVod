# WatchMeVod Sync: serwer synchronizacji

WatchMeVod Sync to jedno miejsce na:
- ustawienia (moje platformy, region, język, limit „Oglądaj dalej”, blokowanie reklam, adresy Jellyfin/Plex);
- listę „Oglądaj dalej”;
- własne strony (kafelek „+”, np. strona stacji TV) – wspólne dla wszystkich urządzeń;
- zaszyfrowane logowania do serwisów i własnych stron.

Korzystają z niego komputery, telefony i telewizory z WatchMeVod.

Serwer **tylko przechowuje dane**. Filmy dalej odtwarzają urządzenia: program na PC, a na telefonie i TV aplikacje serwisów.

## WatchMeVod w przeglądarce

Pod adresem serwera (np. `http://192.168.1.20:47800`) działa też WatchMeVod w przeglądarce – na dowolnym komputerze, laptopie czy tablecie, bez instalowania:
- **Start:** „Oglądaj dalej” z Twojego konta i z Twojego Jellyfin/Plex (pobierane w karcie przy odblokowanym kluczu; krzyżyk usuwa pozycję na wszystkich urządzeniach) i kafelki Twoich platform;
- **Szukaj:** „gdzie obejrzeć” (JustWatch przez serwer – tylko dla zalogowanych, najwyżej 30 zapytań na minutę, wyniki w pamięci na 6 h), ocena IMDb na karcie i kolorowa siatka ocen wszystkich odcinków serialu (`GET /v2/episodes` – z oficjalnych zbiorów IMDb `datasets.imdbws.com` indeksowanych w `/data/imdb-episodes.bin` i odświeżanych co 24 h, połączonych z tytułami z JustWatch), filtr „tylko moje platformy”, szybkie wyszukiwanie bezpośrednio w serwisach oraz przełącznik „też na moim Plex / Jellyfin”: przeglądarka pyta bezpośrednio Twój serwer multimediów (adres i logowanie z komputera, telefonu albo z karty „Twój Jellyfin” w Ustawieniach, odszyfrowane w karcie – o hasło konta pyta raz na kartę) i dodaje przycisk „Twój serwer”, który otwiera film w nowej karcie;
- **Na wieczór** (od 26.22.0; od 26.23.0 serwera progi ocen IMDb, ocena na karcie i „Pokaż inne propozycje” dla tej samej pary, parametr `n` = 3/5/10/15 kart): losowanie filmu tylko z moich platform (rodzaj, gatunek, lata, długość, tylko abonament) albo „dla dwojga” – 5 tytułów podobnych do dwóch wybranych; talia kart, karta otwiera film w nowej karcie. Serwer pyta JustWatch (`GET /v2/web/tonight`, ten sam limit co wyszukiwarka); zasady w `shared/tonight.js` (w obrazie Dockera obok `services.json`);
- **Ustawienia:** moje platformy, region, język i limit „Oglądaj dalej” – wspólne z aplikacjami; **Twój Jellyfin** – adres i logowanie do Jellyfin bez komputera (token szyfrowany kluczem konta w przeglądarce, hasło Jellyfin nie jest zapisywane; panel przez https łączy się tylko z adresem https); **Twój Plex** – logowanie na stronie Plex (PIN plex.tv), serwer i adresy z konta Plex;
- **Własne strony:** kafelek „+ Dodaj stronę” na Starcie i karta „Twoje strony” w Ustawieniach (dodawanie, zmiana, usuwanie); strona otwiera się w nowej karcie. Ikonę strony (favicon, tylko ostry – co najmniej 96 px, inaczej litery) szuka serwer: `GET /v2/web/siteicon`, z tego samego korzystają telefon i TV;
- dotychczasowy panel: urządzenia, łączenie telewizora kodem, konto, konta domowników.

Film otwiera się w nowej karcie na stronie serwisu i odtwarza go przeglądarka (z DRM serwisu). Serwer niczego nie przesyła ani nie nagrywa – przy DRM (Netflix, Max, Disney+…) nie jest to możliwe, a przekazywanie obrazu łamałoby regulaminy. Do każdego serwisu logujesz się w danej przeglądarce raz. Synchronizacja zalogowanych sesji, blokowanie reklam YouTube i dodatki Chrome są tylko w programie na PC. Plex i Jellyfin otwierają się pod adresem serwera ustawionym w programie na PC (w domu lokalny, przez domenę – publiczny).

Każde urządzenie ma u siebie pełną kopię danych. Gdy serwer jest wyłączony albo poza zasięgiem, wszystko działa dalej, a zmiany wymienią się po ponownym połączeniu.

- Node.js 22, **bez zależności** (tylko moduły wbudowane).
- Dane: pliki JSON w `/data`, czyli `db.json` (konta, urządzenia) i `users/<id>.json` (rekordy).
- Port: **47800/TCP**. Ten port nie koliduje z popularnymi aplikacjami ani z panelem TrueNAS (80/443). Nie jest to też zakres portów aplikacji z katalogu TrueNAS.
- Protokół: [`shared/sync-protocol-v2.md`](../shared/sync-protocol-v2.md).
- Mapa dla osób z zewnątrz: [`docs/sync-map.html`](../docs/sync-map.html) (rysunek z przełącznikiem: w domu, poza domem, serwer wyłączony).

## Konfiguracja (zmienne środowiskowe)

| zmienna | domyślnie | opis |
|---|---|---|
| `WMV_PORT` | `47800` | port nasłuchu |
| `WMV_DATA` | `/data` | katalog danych |
| `WMV_PUBLIC_URLS` | – | adresy dla urządzeń po przecinku, np. `http://192.168.1.20:47800,https://wmv.example.com` |
| `WMV_TRUST_PROXY` | `0` | `1`, gdy ruch z zewnątrz idzie przez Cloudflare Tunnel albo reverse proxy (limit logowań liczy się wtedy po prawdziwym adresie klienta) |
| `WMV_NAME` | `WatchMeVod` | nazwa serwera pokazywana w aplikacjach |
| `WMV_UPDATES` | `<WMV_DATA>/updates` | katalog z plikami aktualizacji aplikacji (sekcja „Aktualizacje aplikacji” niżej) |
| `WMV_SHARED` | – | katalog z `services.json`, `tonight.js` i `translate.js`, gdy kod uruchamiasz bez obrazu (wariant TrueNAS niżej) |

## TrueNAS SCALE 24.10 / 25.04

Najprostszy wariant nie wymaga budowania obrazu: oficjalny `node:22-alpine` uruchamia kod z datasetu.

1. W **Shell** TrueNAS (jako root) utwórz katalogi. Zamień `tank` na swoją pulę.
   ```sh
   mkdir -p /mnt/tank/apps/watchmevod-sync/data /mnt/tank/apps/watchmevod-sync/shared
   chown -R 568:568 /mnt/tank/apps/watchmevod-sync/data
   ```
2. Skopiuj z repozytorium (np. przez SMB albo `scp`):
   - katalog `server/` do `/mnt/tank/apps/watchmevod-sync/server`;
   - pliki z `shared/` (`services.json`, `tonight.js`, `translate.js`) do `/mnt/tank/apps/watchmevod-sync/shared/`.
3. Otwórz **Apps → Discover Apps → ⋮ → Install via YAML**. Wklej [`truenas-app.yaml`](truenas-app.yaml) i popraw w nim:
   - ścieżki (`tank`);
   - `WMV_PUBLIC_URLS`: adres NAS-a w sieci domowej i, jeśli chcesz, domenę z zewnątrz.
4. Otwórz panel serwera `http://<adres-NAS>:47800` i utwórz konto administratora.
5. Zaloguj urządzenia:
   - Adres podajesz w dwóch polach: **Adres lokalny** (w domu, np. `192.168.1.20`) i **Adres zewnętrzny** (poza domem, np. `wmv.twojadomena.pl`) – wystarczy jedno. Port dopiszesz po dwukropku, np. `192.168.1.20:48000` albo `wmv.twojadomena.pl:8443`. Bez portu adres lokalny używa 47800 (http), a zewnętrzny 443 (https). Gdy w kontenerze zmienisz port, wpisz go w aplikacjach.
   - **Komputer:** WatchMeVod → Ustawienia → Synchronizacja → Serwer synchronizacji. Wpisz adres, nazwę konta i hasło.
   - **Telefon:** Ustawienia → Serwer synchronizacji. Wpisz adres, nazwę konta i hasło.
   - **Telewizor:** Ustawienia → Serwer synchronizacji → wpisz adres → **Połącz kodem**. Na ekranie pojawi się kod i QR. Zatwierdź kod:
     - na telefonie albo komputerze (pole „Połącz telewizor”);
     - albo w panelu www: zeskanuj QR telefonem albo wpisz kod w zakładce Urządzenia.

**Aktualizacja:** podmień pliki w `server/` i `shared/`, potem **Apps → watchmevod-sync → Restart**.

Obraz można też zbudować na NAS-ie (`docker build -f server/Dockerfile -t watchmevod-sync:latest .` w katalogu repozytorium). Wtedy w YAML-u użyj `image: watchmevod-sync:latest` i `pull_policy: never`. W takim wariancie wolumeny `server` i `shared` są zbędne.

## Aktualizacje aplikacji

Telewizor, telefon i komputer mają w Ustawieniach przycisk **Sprawdź aktualizację**. Nowe wersje pobierają z tego serwera, więc przy każdym wydaniu wgraj pliki z [GitHub Releases](https://github.com/xSoniak/WatchMeVod/releases) do katalogu `updates` w danych serwera (np. `/mnt/…/watchmevod-sync/data/updates`):

- `WatchMeVod-TV-<wersja>.apk`
- `WatchMeVod-Telefon-<wersja>.apk`
- `WatchMeVod-<wersja>-x86_64.AppImage`

Nazw nie zmieniaj, bo serwer po nich rozpoznaje aplikację i wersję. Starsze wersje tej samej aplikacji serwer usuwa sam (od 26.24.1), jeśli użytkownik kontenera (np. 568 na TrueNAS) może pisać w katalogu `updates`. Pliki muszą być dla niego czytelne. Restart nie jest potrzebny.

## Dostęp spoza domu (np. Cloudflare)

Aplikacje najpierw próbują adresu w sieci domowej, z limitem około 2 s. Gdy nie odpowiada, łączą się przez domenę. Wystarczy, że po pierwszym połączeniu znają oba adresy (`WMV_PUBLIC_URLS`).

Domena powinna prowadzić do serwera przez **HTTPS**, bo hasło i token idą wtedy szyfrowane:

- **Cloudflare Tunnel** (aplikacja `cloudflared`, w TrueNAS dostępna w katalogu Apps):
  1. W Zero Trust dodaj Public Hostname, np. `wmv.twojadomena.pl`.
  2. Ustaw usługę na `http://<adres-NAS>:47800`.
  3. Ustaw `WMV_TRUST_PROXY=1`.

  Nie trzeba otwierać portów na routerze.
- **Reverse proxy** (Nginx Proxy Manager, Caddy, Traefik): host `wmv.twojadomena.pl` z certyfikatem, przekierowany na `http://<adres-NAS>:47800`. Tu też ustaw `WMV_TRUST_PROXY=1`.

Zwykły rekord DNS z „pomarańczową chmurką” Cloudflare nie przepuści portu 47800, bo Cloudflare obsługuje tylko wybrane porty. Dlatego potrzebny jest tunel albo proxy na 443.

## Bezpieczeństwo

- Hasła: scrypt. Tokeny urządzeń: losowe 256 bitów, a serwer trzyma tylko ich skrót SHA-256.
- Po 10 nieudanych logowaniach z jednego adresu albo na jedno konto następuje blokada na 15 minut.
- Logowania do serwisów są szyfrowane **na komputerze** kluczem z hasła konta (PBKDF2 + AES-256-GCM). Serwer zapisuje tylko szyfrogram.
- Serwer widzi hasło w chwili logowania, więc poza domem używaj HTTPS.
- Łączenie telewizora kodem QR może przekazać mu klucz konta: TV podaje jednorazowy klucz publiczny, zatwierdzający odsyła klucz konta zaszyfrowany pod niego (X25519 + AES-GCM). Serwer przekazuje tę kopertę, ale jej nie otworzy.
- Panel www odszyfrowuje logowania (np. do Jellyfin/Plex) w karcie przeglądarki; klucz trzyma w `sessionStorage`, więc znika po zamknięciu karty. Zmiana hasła w panelu przepakowuje klucz także na zwykłym http.
- Konto bez komputera dostaje klucz z telefonu albo panelu (`PUT /v2/keyring` z hasłem, które serwer sprawdza). Logowanie do Jellyfin wpisane w panelu albo na telefonie idzie prosto do serwera Jellyfin; do serwera synchronizacji trafia tylko token zaszyfrowany kluczem konta.
- Polityka CSP panelu pozwala na `connect-src`/`img-src` do dowolnego adresu http(s), bo przeglądarka pyta bezpośrednio Twój serwer Jellyfin/Plex o bibliotekę i okładki. Skrypty ładują się wyłącznie z serwera (`script-src 'self'`).
- Każde urządzenie można wylogować w panelu (Urządzenia → Usuń).
- Szukając ikony własnej strony, serwer łączy się tylko z adresami w publicznym internecie (porty 80/443/8080/8443). Adresy w sieci lokalnej, localhost i CGNAT odrzuca, także po przekierowaniu, więc nie da się nim „zajrzeć” do domowej sieci. Dostęp mają tylko zalogowani, z limitem 30 zapytań na minutę.
- Panel www:
  - konta domowników dodaje i usuwa administrator;
  - reset hasła przez administratora usuwa zapisane logowania do serwisów, bo bez starego hasła nie da się ich odszyfrować.
- Aktualizacje pobierają tylko zalogowane urządzenia. Aplikacja instaluje plik dopiero po zgodności sumy SHA-256 z tą podaną przez serwer, a Android dodatkowo sprawdza, czy APK ma ten sam podpis co zainstalowana wersja.
- Kopia zapasowa: wystarczy katalog `data/`, np. snapshot datasetu.

## Rozwój

```sh
cd server
npm test                      # testy (node --test)
WMV_DATA=./data node src/main.js
```

Testy klienta komputera z prawdziwym serwerem: `cd desktop && npm test` (plik `test/cloud.test.js`).
