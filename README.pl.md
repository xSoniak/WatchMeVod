<p align="center">
  <img src="desktop/src/assets/logo.svg" alt="WatchMeVod logo" width="128" height="128">
</p>

<h1 align="center">WatchMeVod</h1>

<p align="center">Wszystkie serwisy VOD w jednym programie – i odpowiedź na pytanie „gdzie to obejrzę?”</p>

<p align="center"><a href="README.md">English</a> · <b>Polski</b></p>

Bez przeklikiwania kolejnych platform – na Linuxa, Android TV / Google TV, telefony z Androidem i w przeglądarce (przez serwer synchronizacji).

- **Linux (desktop):** pełnoprawny program z ekranem startowym w stylu aplikacji kinowych: duże kafelki
  serwisów, tło w kolorze wskazanego serwisu, wyszukiwarka na środku. Logujesz się raz – sesja jest trwała. Odtwarzanie DRM (Widevine) zapewnia
  [castLabs Electron](https://github.com/castlabs/electron-releases).
- **Tryb TV:** pełny ekran, duże kafelki, sterowanie strzałkami, pilotem albo padem. Wybór z listy
  (np. region) otwiera okno, z którego zawsze da się wyjść klawiszem Esc / przyciskiem B.
- **Pilot w serwisach (tryb TV):** strony serwisów same nie obsługują strzałek, więc WatchMeVod nakłada
  na nie ramkę zaznaczenia: strzałki przenoszą ją między kafelkami i przyciskami, Enter klika,
  Backspace cofa. W odtwarzaczu strzałki przewijają film, a Enter pauzuje. Nakładka tylko rysuje ramkę
  i klika – nie dotyka odtwarzania chronionego DRM. Można ją wyłączyć w Ustawieniach.
- **Logo i ikona w panelu:** uruchomiony z AppImage WatchMeVod sam zapisuje `watchmevod.desktop` i ikonę
  w `~/.local/share` – na Waylandzie panel bierze ikonę okna właśnie stamtąd.
- **Gdzie obejrzę:** wyszukiwarka korzystająca z publicznych danych [JustWatch](https://www.justwatch.com/),
  bez klucza i bez konta. Pokazuje abonament, wypożyczenie, kupno i kina w Twoim regionie, z jakością (SD/HD/4K)
  oraz oceną IMDb w prawym górnym rogu karty. W przypadku serialu kliknięcie oceny otwiera kolorową siatkę ocen
  wszystkich odcinków (oficjalne zbiory IMDb przez serwer synchronizacji lub zapasowo TVMaze bez serwera).
  Kliknięcie serwisu otwiera **od razu stronę tego filmu** w serwisie.
- **Logotypy serwisów** pobierane na Twój komputer (z JustWatch albo z własnego folderu lub adresu). Kod ich nie zawiera.
- **Blokowanie reklam na YouTube** wbudowane i domyślnie włączone: filtry uBlock Origin / EasyList
  (silnik Ghostery) plus pomijacz, który wycisza i przewija reklamę, jeśli jakaś się przebije. Można je
  włączyć też dla innych serwisów.
- **Plex i Jellyfin na własnym serwerze** z dwoma adresami: w domu i poza domem. Przy otwarciu
  WatchMeVod sprawdza, czy serwer w domu odpowiada, i jeśli nie – łączy się z adresem publicznym.
  Wyszukiwarka sprawdza też Twoją bibliotekę (przełącznik „Też na moim Plex / Jellyfin”): film, który masz
  na serwerze, dostaje przycisk „Twój serwer”, który otwiera dokładnie tę pozycję. Wystarczy raz zalogować
  się w kafelku serwera. Zapytanie idzie równolegle z JustWatch, więc wolny albo wyłączony serwer nie
  opóźnia wyników z serwisów. Działa na komputerze, telefonie, TV i w panelu www: komputer przekazuje
  logowanie do serwera pozostałym urządzeniom zaszyfrowane kluczem konta (opcja „synchronizuj
  logowania”). Telefon loguje się hasłem; telewizor połączony kodem QR dostaje klucz konta w zaszyfrowanej
  kopercie od urządzenia, które kod zatwierdza (panel w telefonie pyta wtedy raz o hasło). Panel pyta o hasło
  raz na kartę przeglądarki. Plex – z adresem własnego serwera. Bez komputera? Zaloguj się raz do Jellyfin
  na telefonie (Ustawienia → Twój Jellyfin) albo w panelu www (Ustawienia → Twój Jellyfin), a Plex połączysz
  w Ustawieniach → Twój Plex (logujesz się na stronie Plex, WatchMeVod sam znajduje serwer) – logowanie
  trafia na pozostałe urządzenia tak samo zaszyfrowane.
- **Dodatki Chrome** (np. Bitwarden, uBlock Origin Lite) ze sklepu Chrome albo z wklejonego linku.
  Działają we wszystkich serwisach, a ich ikony są na pasku serwisu.
- **Jeden film naraz:** gdy coś rusza w jednym serwisie, pozostałe same się pauzują.
- **Pastylka „Teraz odtwarzane”** na ekranie głównym: co i w którym serwisie gra, z pauzą i powrotem
  jednym kliknięciem. Opcja w Ustawieniach zatrzymuje film przy wyjściu z serwisu (domyślnie włączona).
- **Oglądaj dalej** na ekranie startowym: jeden rząd z tym, co zaczęte, ze wszystkich serwisów naraz –
  z okładką, odcinkiem i paskiem postępu. Kliknięcie wraca do filmu w serwisie. Lista powstaje z dwóch
  źródeł: z tego, co oglądasz w WatchMeVod, i z list „oglądaj dalej” Twoich kont (YouTube, Netflix,
  HBO Max, Disney+, SkyShowtime) – czyli także z tego, co oglądasz na telewizorze czy telefonie. Od 26.21.0
  dochodzą rozpoczęte filmy i odcinki z Twojego **Jellyfin** („wznów oglądanie”) i **Plex** („On Deck”) –
  na komputerze, telefonie, TV i w panelu, każde urządzenie pyta serwer samo tym samym logowaniem co wyszukiwarka. Na Android TV pozycja z Jellyfin otwiera się w aplikacji Jellyfin (od 26.21.1), a z Plex wznawia się w aplikacji Plex (od 26.22.0), jeśli aplikacja jest zainstalowana.
  **Każdy serwis wyłączysz osobno** w Ustawienia → Ogólne → Oglądaj dalej; dla Netflixa wybierasz profil.
  Z jednego serwisu pokazuje najwyżej 3 pozycje (do ustawienia od 1 do 5, na komputerze i na TV – wspólne).
  Pobieranie działa w ukrytej, wyciszonej karcie na Twoim koncie (co 30 minut); lista zostaje na
  komputerze i trafia tylko na sparowany telewizor albo telefon (albo na Twój serwer synchronizacji). Pozycję usuniesz krzyżykiem.
- **Język interfejsu:** angielski i polski na wszystkich platformach. W Ustawieniach wybierasz „Systemowy” (domyślnie:
  polski, gdy system jest po polsku, w przeciwnym razie angielski), „Polski” albo „English”. Wybór zostaje na danym
  urządzeniu (nie synchronizuje się). Teksty w kodzie są po angielsku, polski słownik: `desktop/src/i18n/pl.js`,
  `server/web/pl.js`, `android-tv/core/.../Pl.kt` – testy pilnują, by żadnego tekstu nie brakowało.
- **Własne strony:** kafelek **+** na ekranie głównym dodaje dowolną stronę po adresie (nazwę i kolor
  program uzupełnia sam; logo to ikona strony, ale tylko ostra, co najmniej 96 px – mniejszą zastępują
  litery, żeby nie było pikselozy). Otwiera się w WatchMeVod tak jak serwisy, więc zostajesz
  zalogowany, a z serwerem synchronizacji logowanie trafia na Twoje inne komputery zaszyfrowane, tak samo
  jak przy serwisach (tylko strony https). Prawy przycisk na kafelku albo Ustawienia → Konta serwisów
  pozwala ją zmienić lub usunąć. Na Android TV otwiera się we wbudowanej przeglądarce sterowanej pilotem
  (kursor przesuwany strzałkami, OK klika, Wstecz cofa), a telewizor połączony z serwerem (hasłem albo kodem
  zatwierdzonym z kluczem konta) dostaje też logowania z komputera. Na telefonie i w wersji w przeglądarce otwiera się w przeglądarce. Z serwerem
  synchronizacji strony dodasz, zmienisz i usuniesz też na telefonie (kafelek **+** albo Ustawienia → Twoje
  strony; przytrzymaj kafelek, żeby go edytować) i w wersji w przeglądarce.
- **Filtr „tylko moje platformy”**: pokazuje tylko to, co możesz obejrzeć w swoich abonamentach.
- **Na wieczór** (od 26.23.0 na Androidzie, 26.19.0 na komputerze, 26.22.0 w panelu www): zakładka do wyboru
  filmu na wieczór, **tylko z platform zaznaczonych jako moje**. „Losuj” daje 5 tytułów według rodzaju
  (domyślnie filmy, albo seriale, albo oba), gatunku, lat produkcji, długości i „tylko w abonamencie”;
  „Dla dwojga” bierze po jednym tytule od każdej osoby i szuka 5 podobnych – najpierw tych podobnych do obu
  („Pasuje obojgu”); bez kolejnych części wpisanych serii (od 26.23.1) i najwyżej jeden film z jednej serii.
  Od 26.24.0 oba tryby najpierw dają dobrze oceniane i znane tytuły (IMDb ≥ 6,5 i ≥ 20 tys. głosów, potem ≥ 6,0
  i ≥ 3 tys., dopiero na końcu dowolne), karty pokazują ocenę IMDb, „Pokaż inne propozycje” daje nowy zestaw
  dla tych samych dwóch tytułów, a na telefonie ustawisz, ile kart daje jedno losowanie (3/5/10/15, domyślnie 5).
  Od 26.26.0 (komputer 26.22.0, panel www 26.25.0) oba tryby mają filtr „Pochodzenie” → „Tylko polskie” (kraj
  produkcji PL w JustWatch, także koprodukcje); widać go tylko wtedy, gdy język aplikacji to polski (albo systemowy jest polski). Wyniki są talią kart: na wierzchu plakat, tytuł i krótki opis, kolejne wystają w prawo
  (przesuwasz palcem, strzałkami albo pilotem). Wybór karty otwiera film w serwisie. Dane: JustWatch
  (losowe tytuły i „podobne tytuły”); zasady są wspólne w `shared/tonight.js` i `android-tv/core/.../Tonight.kt`.
- **Konta domowników na telefonie** (od 26.24.0): administrator zalogowany na telefonie ma w Ustawieniach kartę
  „Konta domowników” – to samo co w panelu www: lista kont, dodanie konta, nowe hasło, usunięcie konta.
- **Aktualizacje z serwera synchronizacji** (od 26.25.0 na Androidzie, 26.21.0 na komputerze): Ustawienia →
  „Sprawdź aktualizację” na TV, telefonie i komputerze. Aplikacja tylko sprawdza i odpowiada „Masz najnowszą wersję”
  albo „Dostępna jest wersja …”; dopiero przycisk „Pobierz i zainstaluj” (od 26.27.0, PC 26.23.0) pobiera nowszy plik
  z serwera synchronizacji, sprawdza SHA-256 i instaluje go (Android: potwierdzenie w instalatorze
  systemu; komputer: nowy AppImage zastępuje stary w tym samym folderze i aplikacja uruchamia się ponownie).
  Pliki z wydania administrator wgrywa do folderu `updates` na serwerze ([server/README.md](server/README.md#aktualizacje-aplikacji)).
- **Serwer synchronizacji (Docker, np. na NAS-ie):** jedno konto dla wszystkich komputerów, telefonów i telewizorów:
  ustawienia, „Oglądaj dalej” i logowania do serwisów (szyfrowane na komputerze). W domu po adresie lokalnym,
  poza domem przez domenę. Telewizor łączy się kodem lub kodem QR. Każde urządzenie ma pełną kopię
  i działa bez serwera. Szczegóły: [server/README.md](server/README.md), [protokół 2](shared/sync-protocol-v2.md),
  obrazkowa [mapa synchronizacji](docs/sync-map.html) (otwórz w przeglądarce).
- **WatchMeVod w przeglądarce** (z serwera synchronizacji): „Oglądaj dalej”, moje platformy, wyszukiwarka
  „gdzie obejrzeć” i ustawienia na dowolnym komputerze lub tablecie – filmy otwierają się na stronach serwisów.
- **Synchronizacja PC ↔ Android TV / telefon bez serwera** w sieci domowej ([protokół 1](shared/sync-protocol.md)).
- **Android TV / Google TV:** launcher natywnych aplikacji serwisów z tą samą wyszukiwarką „gdzie obejrzę”
  (oferta otwiera film w aplikacji serwisu), wyszukiwanie głosowe, parowanie z komputerem kodem
  i rząd „Oglądaj dalej” pobierany z komputera.
  Szczegóły: [docs/ANDROID-TV.md](docs/ANDROID-TV.md).
- **Telefon z Androidem:** to samo w wersji na dotyk – Start z „Oglądaj dalej”, wyszukiwarka, parowanie
  z komputerem, a do tego „Udostępnij → WatchMeVod” z dowolnej aplikacji, które od razu szuka tytułu.
  Szczegóły: [docs/ANDROID-PHONE.md](docs/ANDROID-PHONE.md).

## Zrzuty ekranu

**Linux:** ekran startowy z „Oglądaj dalej” ze wszystkich serwisów i wyszukiwarka „gdzie obejrzę”.

<p>
  <img src="docs/screenshots/desktop-home.webp" alt="Linux app: home screen" width="49%">
  <img src="docs/screenshots/desktop-search.webp" alt="Linux app: where-to-watch search" width="49%">
</p>

**Tryb TV i Android TV / Google TV:** duże kafelki pod pilota, ta sama wyszukiwarka, oferta otwiera aplikację serwisu; pilot przeskakuje całymi kartami filmów, OK otwiera serwisy karty.

<p>
  <img src="docs/screenshots/desktop-tv-mode.webp" alt="Linux app in TV mode" width="32%">
  <img src="docs/screenshots/android-tv-home.webp" alt="Android TV: home screen" width="32%">
  <img src="docs/screenshots/android-tv-search.webp" alt="Android TV: search" width="32%">
</p>

**Telefon z Androidem i panel w przeglądarce** (z Twojego serwera synchronizacji):

<p>
  <img src="docs/screenshots/phone-home.webp" alt="Android phone: home screen" width="22%">
  <img src="docs/screenshots/phone-search.webp" alt="Android phone: search" width="22%">
  <img src="docs/screenshots/web-panel.webp" alt="WatchMeVod in the browser" width="52%">
</p>

<sub>Zrzuty z profilu demonstracyjnego (interfejs po angielsku). Grafiki filmów i logotypy serwisów pochodzą z JustWatch i należą
do ich właścicieli; *Big Buck Bunny* © Blender Foundation (CC BY 3.0).</sub>

## Obsługiwane serwisy

Netflix, HBO Max, Disney+, Prime Video, Apple TV+, SkyShowtime, Player, Polsat Box Go, Netia Go, TVP VOD,
Canal+, YouTube, Twitch, CDA, Pilot WP, Rakuten TV, MUBI, Crunchyroll, FILMBOX+, Cinobo,
Plex (app.plex.tv albo własny serwer) oraz **Jellyfin** (własny serwer). Każdą inną stronę dodasz
kafelkiem **+** jako własną.
Adresy serwerów wpisujesz w Ustawienia → Konta serwisów; repozytorium nie zawiera żadnego adresu.
Logo Jellyfina program bierze z Twojego serwera. Lista jest w [`shared/services.json`](shared/services.json); dodanie
serwisu to jeden wpis w tym pliku.

## Ograniczenia, o których warto wiedzieć

- Na Linuxie dostępny jest wyłącznie Widevine **L3** (programowy). Serwisy ograniczają przez to jakość,
  na przykład Netflix do 720p–1080p. Tak samo jest w Chrome i Firefoksie na Linuxie i program tego nie obejdzie.
- Google blokuje logowanie w programach, które podają się za Chrome („Ta przeglądarka może nie być
  bezpieczna”). Dlatego na stronach logowania Google WatchMeVod przedstawia się jako to, czym jest
  (Electron) – wtedy Google wpuszcza. Gdyby Google to zmienił, użyj logowania e-mailem, jeśli serwis je ma.
- „Oglądaj dalej” z kont czyta listy tak, jak pokazuje je strona serwisu – serwisy nie mają do tego
  oficjalnego interfejsu, więc po zmianie ich strony dany serwis może chwilowo nie działać (Ustawienia pokażą
  błąd przy nim, pozostałe działają dalej). Prime Video, Polsat Box Go i CDA jeszcze nie są obsługiwane.
- WatchMeVod nie obchodzi zabezpieczeń ani nie pobiera filmów. Otwiera oficjalne strony serwisów,
  w których logujesz się własnym kontem.
- FILMBOX+ i Cinobo nie mają linku wyszukiwania, więc „gdzie obejrzę” kopiuje tytuł do schowka i otwiera
  stronę główną serwisu. Cinobo nie ma aplikacji na Androida.
- Własne strony: w wersji w przeglądarce dodasz je tylko z serwerem synchronizacji (tam są zapisane);
  telefon i TV bez serwera trzymają je u siebie i przenoszą na serwer po pierwszym zalogowaniu; połączone
  bezpośrednio z komputerem dostają też jego strony. Wbudowana przeglądarka na TV korzysta z systemowego WebView: część serwisów odrzuca
  przeglądarki wbudowane w aplikacje, a odtwarzanie z zabezpieczeniem (Widevine) zależy od telewizora.
  Logowania przechodzą między urządzeniami tylko dla stron https, a na TV tylko wtedy, gdy ma klucz konta
  (logowanie hasłem albo kod zatwierdzony z kluczem).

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

Serwer synchronizacji: `cd server && npm test && npm start` (bez zależności), Docker i TrueNAS – [server/README.md](server/README.md).

Android (JDK 21, Android SDK):

```bash
cd android-tv
./gradlew :core:testDebugUnitTest :app:assembleRelease :phone:assembleRelease
```

Bez pliku `keystore.properties` (albo zmiennych `WMV_KEYSTORE_*`) APK release są podpisane kluczem debug.

### Źródło danych

Wyszukiwarka korzysta z tego samego publicznego interfejsu, którego używa strona justwatch.com. Nie jest to
oficjalne API: JustWatch może je zmienić, a wtedy wyszukiwarka pokaże komunikat o zmianie formatu danych.
Zapytania są zebrane w jednym miejscu na platformę ([`desktop/src/main/justwatch.js`](desktop/src/main/justwatch.js),
[`server/src/justwatch.js`](server/src/justwatch.js), [`shared/tonight.js`](shared/tonight.js) oraz
`android-tv/core/.../data/JustWatch.kt`), więc ewentualna naprawa jest prosta. Program wysyła zapytanie tylko wtedy,
gdy czegoś szukasz, i trzyma wyniki w pamięci przez 6 godzin.

Gdy JustWatch nie ma opisu w wybranym języku opisów (podaje wtedy po cichu angielski), aplikacja to wykrywa,
pobierając obok tekst angielski, i tłumaczy opis darmowym, publicznym adresem tłumacza Google – bez klucza
i bez bibliotek Google; wysyłany jest tylko tekst opisu. Gdy tłumacz nie odpowie, karta pokazuje „Brak opisu
w wybranym języku”. Kod: [`shared/translate.js`](shared/translate.js) (PC i panel www)
oraz `android-tv/core/.../data/Translator.kt` (TV i telefon).

### Logotypy

Logotypy serwisów są znakami towarowymi ich właścicieli i nie mogą być objęte licencją GPL, dlatego
**repozytorium ich nie zawiera**. Program pobiera je na komputer użytkownika
(`~/.config/WatchMeVod/logos/`). W Ustawieniach można wybrać źródło:

- **JustWatch:** domyślne, automatyczne,
- **własne:** folder z plikami `<id>.svg|png|webp|jpg` (np. `netflix.png`) albo adres z `{id}`,
  na przykład `https://example.org/loga/{id}.png`,
- **bez logotypów:** same nazwy na kolorowych kafelkach.

### Blokowanie reklam i dodatki

- Blokada działa tylko w serwisach zaznaczonych w Ustawieniach (domyślnie YouTube). Listy filtrów
  pobierają się przy pierwszym użyciu i odświeżają co 24 h, więc poprawki przychodzą bez aktualizacji programu.
- YouTube karze blokowanie reklam po stronie serwera: film potrafi stać na czarnym ekranie mniej więcej
  tyle, ile trwałaby reklama (zwykle 5–20 s). WatchMeVod pisze wtedy o tym w odtwarzaczu – odświeżenie
  strony zaczyna czekanie od nowa, więc nie warto. Bez blokady w tym czasie leci reklama.
- Wszystkie serwisy dzielą jedną sesję przeglądarki. Logowania i tak są rozdzielone, bo każdy serwis ma
  inną domenę, a dodatek instaluje się raz. „Wyczyść” w Ustawieniach usuwa dane jednego serwisu.
- Ustawienia → Rozszerzenia: lista dodatków z przyciskami „Otwórz” (okno dodatku, np. logowanie do
  Bitwardena), „Ustawienia” i „Usuń”. W serwisie funkcje dodatków są też w menu pod prawym przyciskiem myszy.
- Dodatki muszą być w formacie Manifest V3. Electron nie obsługuje wszystkich API Chrome, więc część
  funkcji dodatków może nie działać (Bitwarden: logowanie i sejf działają). Gdy blokada reklam jest
  gdzieś włączona, dodatki nie dostają `chrome.webRequest` (ograniczenie Electrona).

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
  src/main/      proces główny: widoki serwisów, JustWatch, logotypy, ustawienia, serwer synchronizacji
  src/renderer/  interfejs (HTML/CSS/JS), nawigacja przestrzenna dla trybu TV
  src/i18n/      tłumaczenia (wspólne z panelem www)
  test/          testy node:test
server/    serwer synchronizacji WatchMeVod Sync (Node.js bez zależności, Docker, panel www)
android-tv/ aplikacje na Androida (Kotlin, Compose)
  core/   wspólne: dane (JustWatch, synchronizacja, aplikacje serwisów), stan ekranów, testy JUnit
  app/    Android TV / Google TV (Compose for TV)
  phone/  telefon (Material 3)
shared/    wspólne dla wszystkich platform: lista serwisów, protokół synchronizacji, zasady „Na wieczór”, tłumaczenie opisów
docs/      plany i dokumentacja
```

## Współpraca i bezpieczeństwo

Zobacz [CONTRIBUTING.md](CONTRIBUTING.md). Luki bezpieczeństwa zgłaszaj prywatnie, jak opisano w [SECURITY.md](SECURITY.md).

## Licencja

[GPL-3.0-or-later](LICENSE). Dane o filmach i dostępności pochodzą z JustWatch. Nazwy i logotypy serwisów
są znakami towarowymi ich właścicieli i służą wyłącznie do wskazania serwisu. WatchMeVod nie jest powiązany
z JustWatch ani z żadnym serwisem VOD.

## Komponenty zewnętrzne

| Biblioteka | Licencja | Do czego |
|---|---|---|
| castLabs Electron | MIT (+ Widevine CDM firmy Google) | silnik przeglądarki z DRM |
| @ghostery/adblocker-electron | MPL-2.0 | blokowanie reklam |
| electron-chrome-extensions, electron-chrome-web-store | MIT | dodatki Chrome |
| AndroidX, Jetpack Compose, Compose for TV, Material 3 | Apache-2.0 | interfejs na Androidzie |
| OkHttp, kotlinx.serialization, Coil | Apache-2.0 | sieć, JSON, obrazki (Android) |
| ZXing core | Apache-2.0 | kod QR do łączenia telewizora z serwerem |

Listy filtrów (EasyList, uBlock Origin) są pobierane w trakcie działania programu, nie są częścią repozytorium.

## Wersje

Numeracja **RR.G.P**: RR = rok (2026 → 26), G = wersja główna (nowe funkcje), P = poprawka.
Liczniki G i P nie zerują się na początku roku, zmienia się tylko RR. Pierwsza wersja: **26.1.0**.
