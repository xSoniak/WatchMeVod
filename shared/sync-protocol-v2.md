# Protokół synchronizacji WatchMeVod, wersja 2 (serwer)

Wersja 2 to osobny serwer (katalog `server/`, obraz Dockera), z którym łączą się komputery, telefony i telewizory.
Serwer tylko **przechowuje** dane. Każde urządzenie ma u siebie pełną kopię i działa bez serwera.
Po odzyskaniu połączenia wysyła swoje zmiany i pobiera cudze.

Wersja 1 (`sync-protocol.md`, komputer jako serwer dla telewizora) działa dalej bez zmian. To wariant bez Dockera i bez kont.

- Port domyślny: **47800/TCP**. Treść: JSON w UTF-8, najwyżej 4 MiB na żądanie.
- Żądania z treścią muszą mieć `Content-Type: application/json`.
- Uwierzytelnienie: `Authorization: Bearer <token>`. Token dostaje każde urządzenie przy logowaniu, a serwer zapisuje tylko jego skrót SHA-256.

## Adresy: w domu i poza domem

Urządzenie pamięta listę adresów jednego serwera, na przykład `http://192.168.1.20:47800` i `https://wmv.example.com`.

Przy każdej synchronizacji próbuje adresów po kolei:
- najpierw ostatnio działającego;
- adres lokalny z krótkim limitem czasu (ok. 2 s).

Serwer podaje swoje adresy w `GET /v2/info` (`urls`, ze zmiennej `WMV_PUBLIC_URLS`), więc wystarczy wpisać jeden, a resztę urządzenie dopisze samo.

`serverId` pozwala sprawdzić, że pod drugim adresem jest ten sam serwer.

## Informacja (bez tokenu)

```
GET /v2/info
200 { "app": "WatchMeVod-Sync", "protocol": 2, "version": "26.11.0", "serverId": "<uuid>",
      "name": "WatchMeVod", "setup": false, "urls": ["http://…:47800", "https://…"], "time": 1765540000000 }
```

`setup: true` oznacza, że nie ma jeszcze kont. Pierwsze konto tworzy się w panelu www (`/`) albo przez `POST /v2/setup`.

## Konta i urządzenia

| żądanie | treść | odpowiedź |
|---|---|---|
| `POST /v2/setup` | `{ username, password, deviceName, kind }` | jak logowanie; tylko gdy nie ma kont, konto jest administratorem |
| `POST /v2/login` | `{ username, password, deviceName, kind }` | `{ token, deviceId, user: { id, name, admin } }` |
| `POST /v2/logout` | `{}` | unieważnia token tego urządzenia |
| `GET /v2/me` | – | `{ user, deviceId, devices: [{ id, name, kind, createdAt, lastSeen, current }] }` |
| `DELETE /v2/devices/<id>` | – | wylogowuje wskazane urządzenie |
| `POST /v2/password` | `{ oldPassword, newPassword, keyring? }` | zmiana hasła (z przepakowanym kluczem, patrz niżej) |

- `kind`: `pc`, `tv`, `phone` albo `web`.
- Hasło: 8–200 znaków.
- Nazwa konta: litery, cyfry, `._-`, do 40 znaków, bez rozróżniania wielkości liter.
- Po 10 nieudanych logowaniach z jednego adresu IP albo na jedno konto serwer na 15 minut odpowiada `429 too_many_attempts`.
- Błędy mają postać `{ "error": "<kod>" }`, np.:
  - `bad_credentials` (403);
  - `weak_password`, `bad_username` (400);
  - `user_exists` (409);
  - `unauthorized` (401): token nieważny, urządzenie wraca do ekranu logowania, ale **zachowuje swoje dane**.

Administrator (`admin: true`) ma dodatkowo:
- `GET /v2/admin/users`;
- `POST /v2/admin/users` z `{ username, password, admin }`;
- `POST /v2/admin/users/<id>/password` z `{ password }`;
- `DELETE /v2/admin/users/<id>`.

## Łączenie telewizora kodem (bez wpisywania hasła pilotem)

1. TV wysyła `POST /v2/link/start` z `{ deviceName, kind: "tv", pub? }` i dostaje `{ pollId, userCode: "ABCD-EFGH", expiresIn: 600, interval: 3 }`. `pub` (od 26.18.0) to jednorazowy klucz publiczny X25519 urządzenia, 32 bajty w base64url.
2. TV pokazuje `userCode` i kod QR z adresem `<serwer>/link?code=ABCD-EFGH`. Adres otwiera panel www, który po zalogowaniu pyta „Połączyć urządzenie …?”.
3. Zatwierdzić może dowolne zalogowane urządzenie:
   - `POST /v2/link/check` z `{ userCode }` zwraca `{ deviceName, kind, userCode, pub }` (`userCode` w postaci kanonicznej, `pub` albo `null`);
   - `POST /v2/link/approve` z `{ userCode, key? }` zatwierdza. `key` to koperta z kluczem danych konta (patrz niżej), którą serwer przekazuje bez zmian.
4. TV co `interval` sekund wysyła `POST /v2/link/poll` z `{ pollId }` i dostaje kolejno:
   - `{ pending: true }`, dopóki nikt nie zatwierdził;
   - po zatwierdzeniu, jednorazowo, to samo co przy logowaniu, a jeśli była koperta – także `key`;
   - `410 expired`, gdy kod wygasł.

## Synchronizacja

```
POST /v2/sync     { "cursor": 120, "changes": [ <rekord>, … ] }
200 { "cursor": 135, "full": false, "changes": [ <rekord z s>, … ], "accepted": 2, "time": <ms serwera>, "deviceId": "…" }
```

Rekord: `{ "k": "<klucz>", "v": <wartość JSON>, "t": <ms zmiany>, "del": true? }`. Serwer dopisuje do niego:
- `d`: urządzenie, które go zapisało;
- `s`: numer kolejny.

Zasady:

- **Ostatni zapis wygrywa** dla każdego klucza osobno. Wygrywa większe `t`, a przy remisie większe `d`, żeby wynik był taki sam na każdym urządzeniu.
- Usunięcie to rekord `{ k, t, del: true }`. Takie znaczniki serwer trzyma 90 dni.
- `t` liczy się według zegara serwera. Klient zapamiętuje różnicę `time - Date.now()` i dodaje ją do znaczników swoich zmian. Zmiany z przyszłości serwer przycina do swojego czasu.
- Klient wysyła zmiany zrobione od ostatniej synchronizacji i dostaje wszystkie rekordy o `s > cursor`, także własne. Potem scala je u siebie tą samą zasadą i zapisuje nowy `cursor`.
- `full: true`: kursor jest nieznany, np. inny serwer, przywrócona kopia albo sprzątnięte znaczniki. Odpowiedź zawiera wtedy cały aktualny zbiór bez znaczników usunięcia. Klient usuwa u siebie rekordy spoza zbioru, chyba że właśnie je wysłał.
- Ograniczenia na konto:
  - 5000 rekordów;
  - klucz do 400 znaków;
  - wartość do 256 KiB.

  Rekordy poza limitem serwer pomija bez błędu (`accepted` mówi, ile przyjął).
- Pierwsza synchronizacja urządzenia z danymi, które miało wcześniej (bez kont albo z PC), to zwykłe scalenie. Klient wysyła swoje rekordy ze znacznikami czasu z ostatniej lokalnej zmiany.

### Klucze

| klucz | wartość | kto zapisuje |
|---|---|---|
| `s:myPlatforms` | `["netflix", …]` (id z `services.json`) | wszyscy |
| `s:region` | `"PL"` | wszyscy |
| `s:language` | `"pl-PL"` | wszyscy |
| `s:continuePerService` | 1–5 | wszyscy |
| `s:continueHistory` | `true` / `false`: czy własna historia trafia do „Oglądaj dalej” | PC |
| `s:continueAccount:<serviceId>` | `false` wyłącza import z konta serwisu | PC |
| `s:adblock:<serviceId>` | `true` / `false` | PC |
| `s:serviceUrl:<serviceId>` | adres własnego serwera (Jellyfin/Plex): `{ local?, remote? }` (starsze: tekst) | PC; Jellyfin (od 26.19.0) i Plex (od 26.20.0) także telefon i panel www |
| `s:site:<siteId>` | własna strona dodana kafelkiem „+”: `{ name, url, color, icon? }` (`icon` – adres faviconu ≥ 96 px, znaleziony przez `site-icon.js` na komputerze albo serwerze; bez niego kafelek pokazuje litery); `siteId` = `site-` + 10 znaków hex. Należy zawsze do „Moich platform”; usunięcie = rekord `del` | wszyscy (PC, telefon, TV, panel www) |
| `s:pauseOnLeave`, `s:remoteOverlay` | `true` / `false` | PC |
| `c:<key>` | pozycja historii: `{ serviceId, url, title, subtitle, image, position, duration, updatedAt }` | PC |
| `i:<serviceId>` | wynik importu z konta: `{ at, items: [ { key, serviceId, url, title, subtitle, image, position, duration, progress, updatedAt } ] }` | PC |
| `h:<key>` | czas ukrycia pozycji („Usuń z listy”) | PC, panel www (Android tylko odczytuje) |
| `x:<serviceId>` | zaszyfrowane logowanie do serwisu (także własnej strony `site-…`, tylko ciasteczka https), patrz niżej | PC |
| `x:lib:<jellyfin\|plex>` | zaszyfrowane logowanie do własnego serwera do wyszukiwania w bibliotece: JSON `{ kind: "jellyfin", token, userId, serverId }` albo `{ kind: "plex", token, machine }`, AAD = `x:lib:<id>`. Komputer wysyła je, gdy jest zalogowany w kafelku serwera i synchronizacja logowań jest włączona; od 26.19.0 Jellyfin można też połączyć nazwą i hasłem na telefonie albo w panelu (`POST /Users/AuthenticateByName`, hasło Jellyfin nie jest zapisywane), a od 26.20.0 Plex – PIN plex.tv (`POST /api/v2/pins?strong=true`, logowanie na `app.plex.tv/auth`, token z `GET /api/v2/pins/<id>`, serwer i adresy z `GET /api/v2/resources`: najpierw własny, w domu `http://<adres lokalny>:<port>`, poza domem adres https bez przekaźnika; `token` = `accessToken` serwera) | PC; także telefon i panel www |

Lista „Oglądaj dalej” powstaje na każdym urządzeniu tym samym algorytmem (`desktop/src/main/continue.js` → `list`):
- źródła z `c:` i z włączonych `i:`, a od 26.21.0 także pozycje z własnego Plex/Jellyfin, które każde urządzenie pobiera samo
  (Jellyfin `GET /UserItems/Resume`, starsze `/Users/<id>/Items/Resume`; Plex `GET /library/onDeck`) logowaniem z `x:lib:<id>`.
  Nie są zapisywane jako rekordy; klucz `jellyfin:<ItemId>` / `plex:<ratingKey>`, adres http dozwolony (własny serwer),
  wyłącza je `s:continueAccount:<id>` = `false`, a ukryte (`h:`) wracają, gdy obejrzysz je znowu (nowsza data z serwera);
- bez ukrytych `h:`;
- bez powtórzeń tytułu;
- najwyżej `s:continuePerService` pozycji z jednego serwisu;
- najwyżej 30 pozycji, od najnowszych.

Nieznane klucze klient przechowuje i odsyła bez zmian, żeby starsza wersja nie gubiła danych nowszej.

## Wersja w przeglądarce (pomocnicze, tylko z tokenem)

Przeglądarka nie może pytać JustWatch bezpośrednio (CORS), więc serwer pośredniczy:

```
GET /v2/web/search?q=<tytuł>&country=PL&language=pl-PL  -> { results: [{ id, type, title, originalTitle, year, overview, overviewForeign, poster, link, genres, runtime, imdb, imdbVotes, imdbId, seasons, providers: { flatrate, free, ads, rent, buy, cinema } }] }
GET /v2/episodes?imdb=tt0903747[&jw=ts4][&country=PL][&language=pl]
                                                         -> { source: "imdb", imdbId, updatedAt, seasons: [{ season, episodes: [{ episode, rating, votes, title }] }] }
                                                            (oficjalne zbiory IMDb z datasets.imdbws.com, indeksowane lokalnie w <WMV_DATA>/imdb-episodes.bin i odświeżane co 24 h; tytuły odcinków z JustWatch)
GET /v2/web/icons?country=PL                             -> { icons: { <serviceId>: <adres ikony> } }
GET /v2/web/siteicon?url=<adres strony>                  -> { icon: <adres> | null, size: <px> | null }
GET /v2/web/tonight/options                              -> { genres, types, years, lengths: [[kod, nazwa po angielsku]] }
GET /v2/web/tonight?mine=netflix,max&type=MOVIE&genres=drm,cmy&years=2010&length=120&sub=1&country=PL&language=pl-PL[&pl=1][&n=5][&a=tm1&b=tm2&ta=<tytuł>&oa=<oryginalny>&ga=fnt,fml&tb=…&ob=…&gb=…]
                                                         -> { cards: [{ title: <jak w search>, both, offer: { serviceId, name, url, icon, quality, kind } }] }
                                                            (bez a/b: losowanie; z a i b: „dla dwojga”; 400 no_platforms, gdy żadna z mine nie jest w services.json)
                                                            pl=1: tylko polskie produkcje (JustWatch productionCountries PL);
                                                            n: 3 | 5 | 10 | 15 kart (inne – 5); najpierw progi IMDb (6,5/20 tys., 6,0/3 tys., bez progu);
                                                            ponowne „dla dwojga” z tą samą parą i kryteriami daje najpierw tytuły jeszcze niepokazane
```

- Element `providers.*`: `{ serviceId | null, name, url | null (tylko https), icon, quality }` – jedna pozycja na pakiet i rodzaj oferty.
- `siteicon` (panel www i telefon): najostrzejsza ikona z `<link rel=icon|apple-touch-icon>`, manifestu i `/favicon.ico`, tylko rastrowa i ≥ 96 px. Serwer pyta wyłącznie adresy w publicznym internecie (sieć lokalna, loopback i CGNAT są odrzucane, także po przekierowaniu).
- Najwyżej 30 zapytań na minutę na konto (429 `too_many_requests`), wyniki w pamięci serwera 6 h.
- Błędy JustWatch: 502 `justwatch_network` | `justwatch_rate` | `justwatch_http` | `justwatch_schema`.
- Ustawienia i „Oglądaj dalej” przeglądarka czyta i zapisuje zwykłym `/v2/sync` (urządzenie rodzaju `web`).

## Aktualizacje aplikacji (tylko z tokenem)

Administrator wgrywa pliki z wydania do katalogu aktualizacji serwera (`WMV_UPDATES`, domyślnie `<WMV_DATA>/updates`). Serwer rozpoznaje je po nazwie:

| app | plik |
|---|---|
| `tv` | `WatchMeVod-TV-<wersja>.apk` |
| `phone` | `WatchMeVod-Telefon-<wersja>.apk` |
| `pc` | `WatchMeVod-<wersja>-x86_64.AppImage` |

```
GET /v2/updates/<tv|phone|pc>            -> { app, version, size, sha256, name } | { app, version: null }   (najnowsza wersja w katalogu)
GET /v2/updates/<tv|phone|pc>/<wersja>   -> plik (APK: application/vnd.android.package-archive, AppImage: application/octet-stream), 404 not_found
```

- Klient porównuje `version` ze swoją wersją (RR.G.P, liczbowo) i pokazuje, czy na serwerze jest nowsza. Plik pobiera dopiero po osobnym potwierdzeniu użytkownika („Pobierz i zainstaluj”), nigdy przy samym sprawdzeniu.
- Po pobraniu klient sprawdza `sha256`; przy niezgodności plik jest usuwany.
- Android instaluje plik przez instalator systemu (`PackageInstaller`, potwierdzenie użytkownika, jednorazowa zgoda „Instalowanie nieznanych aplikacji”). Komputer zapisuje nowy AppImage obok obecnego, usuwa stary i uruchamia się ponownie.
- Serwer usuwa starsze pliki aplikacji, gdy w katalogu jest nowsza wersja (inne pliki zostawia).
- Sprawdzanie odbywa się tylko na żądanie (przycisk „Sprawdź aktualizację”), bez sprawdzania w tle.

## Logowania do serwisów (`x:`), szyfrowane na urządzeniu

Serwer nie widzi ciasteczek serwisów. Każde konto ma losowy klucz danych (32 bajty). Jest on zapakowany hasłem i zapisany na serwerze:

```
GET /v2/keyring            -> { keyring: null | { v: 1, salt, iter, iv, ct } }
PUT /v2/keyring { keyring, replace?, password? }   (409 keyring_exists, gdy już jest, a replace nie jest ustawione;
                                                  403 bad_credentials, gdy podane password nie jest hasłem konta)
```

- Klucz z hasła: PBKDF2-SHA256, `iter` = 600 000, sól 16 bajtów.
- Pakowanie: AES-256-GCM, iv 12 bajtów, AAD `wmv-keyring`. Wszystkie pola w base64url bez `=`, a `ct` zawiera na końcu znacznik GCM.
- Rekord `x:<serviceId>` ma postać `{ v: 1, iv, ct, at }`, gdzie `ct` = AES-256-GCM(klucz danych, JSON listy ciasteczek, AAD = `x:<serviceId>`).

Zachowanie urządzeń:
- Koperta przy łączeniu kodem (od 26.18.0): zatwierdzający losuje parę X25519 (`epk`), liczy wspólny sekret z `pub` urządzenia, z niego HKDF-SHA256 (sól = `epk` ‖ `pub`, info `wmv-link-key v1`, 32 bajty), i szyfruje klucz danych AES-256-GCM z AAD `wmv-link-key:<userCode>`: `key = { v: 1, epk, iv, ct }`. Urządzenie otwiera ją swoim kluczem prywatnym, który nigdy nie opuszcza pamięci. Implementacje: `server/web/wmv-crypto.js` (czysty JS), `desktop/src/main/cloud-sync.js` (Node), `android-tv/core/.../LinkKey.kt`; testy na wektorach RFC 7748 i koperta Node → Kotlin.
- Klucz rozpakowuje urządzenie zalogowane hasłem albo połączone kodem z kopertą: komputer, telewizor (od 26.14.0) i telefon (od 26.17.0) – trzymają go w Android Keystore – oraz panel www (od 26.17.0, w `sessionStorage` karty, po jednorazowym wpisaniu hasła). Telewizor czyta logowania własnych stron (`x:site-…`), a telefon, TV i panel także `x:lib:<id>` do wyszukiwania w bibliotece. Telefon i panel zapisują tylko `x:lib:jellyfin` (od 26.19.0) i `x:lib:plex` (od 26.20.0).
- Konto bez klucza (np. bez komputera): od 26.19.0 zakłada go pierwszy telefon albo panel, w którym ktoś poda hasło – przy logowaniu albo przy łączeniu Jellyfin. Wysyła wtedy `password`, a serwer sprawdza je przed zapisaniem klucza, żeby klucz nie został zapakowany złym hasłem. Gdy dwa urządzenia zakładają klucz naraz, drugie dostaje 409 i rozpakowuje klucz pierwszego. Urządzenie połączone kodem bez koperty (zatwierdzone przez urządzenie bez klucza albo starsza wersja) klucza nie zna.
- Panel liczy PBKDF2 i AES-GCM przez `crypto.subtle`, a na zwykłym http (gdzie `crypto.subtle` nie istnieje) – własną implementacją w `server/web/wmv-crypto.js`, zgodną bajt w bajt (testy w `server/test/crypto.test.js`).
- Przy zmianie hasła klient przepakowuje klucz i wysyła go w `POST /v2/password`. Bez tego, a także po resecie hasła przez administratora, serwer usuwa klucz i rekordy `x:`.
- Komputer wgrywa logowanie z `x:` tylko do serwisu, w którym **nie jest** zalogowany, więc nigdy nie nadpisuje działającej sesji.

Uwaga: serwer widzi hasło w chwili logowania (TLS chroni je w drodze), więc to szyfrowanie chroni dane zapisane na dysku serwera i w kopiach zapasowych. Nie chroni przed kimś, kto przejął sam serwer.
