# WatchMeVod na Android TV / Google TV

## Dlaczego inaczej niż na komputerze

Na Android TV serwisy **nie** działają w WebView. Netflix, Disney+, Prime i HBO Max blokują w nim
odtwarzanie albo ograniczają je do niskiej jakości, a Widevine L1 (Full HD / 4K) mają tylko ich natywne
aplikacje. Dlatego wersja na TV jest **launcherem i wyszukiwarką**. Sama niczego nie odtwarza
i nie dotyka DRM. Ten sam silnik (moduł `:core`) napędza też [wersję na telefon](ANDROID-PHONE.md).

## Co potrafi

- **Start:** kafelki serwisów. „Moje platformy” są na górze, a niżej „Pozostałe” (najpierw te z zainstalowaną
  aplikacją). Kafelek ma baner aplikacji z telewizora, a gdy jej brak, logo z JustWatch. Wybór kafelka
  uruchamia aplikację serwisu, a gdy jej nie ma, otwiera jej stronę w Sklepie Play.
- **Oglądaj dalej:** po sparowaniu z komputerem na górze Startu jest rząd z tym, co zaczęte
  (lista z komputera: `GET /v1/continue`). Karta otwiera odcinek lub film w aplikacji serwisu, a bez
  aplikacji – jej stronę w Sklepie Play. Ostatnia lista jest zapamiętana, więc widać ją od razu po starcie;
  od 26.21.0 dochodzą rozpoczęte pozycje z Twojego Jellyfin/Plex (otwierają się we wbudowanej przeglądarce, zalogowane; od 26.21.1 pozycja z Jellyfin otwiera się w aplikacji Jellyfin na TV, jeśli jest zainstalowana – na stronie filmu z przyciskiem „Wznów”; od 26.22.0 pozycja z Plex – w aplikacji Plex, od razu wznawiając odtwarzanie (link `plex://server://<serwer>/…/library/metadata/<ratingKey>?viewOffset=…&autoPlay=1`), a gdy aplikacji Plex nie ma, w przeglądarce);
  odświeża się przy każdym powrocie do aplikacji. Które serwisy trafiają na listę, ustawiasz na komputerze;
  ile pozycji z jednego serwisu (1–5, domyślnie 3) – w Ustawieniach na TV albo na komputerze (wartość jest wspólna).
- **Wyszukiwarka „Gdzie obejrzę?”:** JustWatch (publiczne API, bez klucza). Oferty są pogrupowane
  (abonament, za darmo, z reklamami, wypożyczenie, kupno, w kinie), z najlepszą jakością i oznaczeniem
  „brak aplikacji”. Pilot chodzi po całych kartach filmów (jedno kliknięcie = następny film); OK otwiera
  kartę i dopiero wtedy wybiera się serwis, a Wstecz wraca na całą kartę (od 26.28.0).
  Wybór oferty otwiera link do filmu w aplikacji serwisu (`ACTION_VIEW` z `setPackage`).
  Gdy aplikacja linku nie przyjmie, otwiera się jej strona główna. Jest też filtr „Tylko moje platformy”
  i wyszukiwanie głosowe, jeśli telewizor ma rozpoznawanie mowy. Od 26.31.0 opisy, których JustWatch nie ma
  w wybranym języku, są automatycznie tłumaczone (`core/data/Translator.kt`, darmowy publiczny adres tłumacza Google).
- **Też na moim Plex / Jellyfin** (od 26.17.0): obok JustWatch, równolegle (limit 3 s, wyniki w pamięci
  5 min), telewizor pyta Twój serwer Jellyfin/Plex. Film z biblioteki dostaje przycisk „Twój serwer”,
  który otwiera tę pozycję we wbudowanej przeglądarce, już zalogowaną (Jellyfin od 26.21.1, Plex od 26.22.0 – w aplikacji serwisu, jeśli jest na TV). Adres serwera i logowanie
  przychodzą z komputera albo – od 26.19.0/26.20.0 – z telefonu lub panelu www (Ustawienia → Twój Jellyfin / Twój Plex; rekord
  `x:lib:<id>`, zaszyfrowany kluczem konta), więc TV potrzebuje klucza konta (patrz „Serwer synchronizacji” niżej).
- **Własne strony** (dodane kafelkiem „+” na komputerze, telefonie albo w panelu, przychodzą z serwera synchronizacji, z ostrą ikoną strony albo literami;
  od 26.29.0 też Ustawienia → Twoje strony na samym TV – bez serwera zapisane tylko na telewizorze, po zalogowaniu przechodzą na serwer;
  od 26.30.0 przy połączeniu z komputerem bez serwera przychodzą też strony z komputera, `GET /v1/sites`, tylko do odczytu – „Z komputera”): otwierają się
  we wbudowanej przeglądarce (`BrowserActivity`, systemowy WebView). Strzałki przesuwają kursor (przytrzymanie
  przyspiesza), przy krawędzi ekranu strona się przewija, OK klika, Wstecz cofa (najpierw wychodzi z pełnego
  ekranu), Kanał +/− przewija o ekran, Play/Pauza steruje filmem na stronie. Filmy z DRM (Widevine) dostają
  zgodę na odtwarzanie. Logowania zostają w aplikacji. Telewizor z kluczem konta trzyma go w Android Keystore
  i przy otwieraniu strony wgrywa jej logowanie z komputera (`x:<id>`), jeśli strona nie jest jeszcze
  zalogowana. Bez klucza logujesz się na TV raz.
- **Na wieczór** (od 26.23.0): zakładka z kostką w górnym pasku. „Losuj” – 5 tytułów tylko z moich platform,
  według rodzaju (domyślnie filmy), gatunku, lat, długości i „tylko w abonamencie” (JustWatch `popularTitles`
  z `sortBy: RANDOM`, kody pakietów `shortName`, np. `nfx`; ostatnio pokazane tytuły nie wracają od razu).
  „Dla dwojga” – dwa tytuły wybrane z podpowiedzi, wynik to 5 podobnych (`similarTitlesV2`), najpierw podobne
  do obu („Pasuje obojgu”), potem te z gatunkiem wspólnym z oboma filmami; od 26.23.1 bez kolejnych części
  wpisanych serii (porównanie początków tytułów polskich i oryginalnych) i najwyżej jeden film z serii.
  Od 26.24.0 najpierw dobrze oceniane i znane tytuły (filtr JustWatch `imdbScore`/`imdbVotes`: ≥ 6,5 i ≥ 20 tys.
  głosów, potem ≥ 6,0 i ≥ 3 tys., na końcu bez progu; seriale – połowa głosów), ocena IMDb na karcie,
  a ponowne „Znajdź” dla tej samej pary („Pokaż inne propozycje”) daje inne tytuły. Liczba kart jak w ustawieniu
  telefonu (na TV domyślnie 5). Talia kart: strzałki w lewo/prawo przekładają karty, OK otwiera film w aplikacji
  serwisu. Zasady: `core/.../data/Tonight.kt` (ten sam algorytm co `shared/tonight.js`).
  Od 26.26.0 filtr „Pochodzenie” → „Tylko polskie” w obu trybach (JustWatch `productionCountries: ["PL"]`, także
  koprodukcje), widoczny tylko w polskim interfejsie (język aplikacji polski albo systemowy polski).
- **Aktualizacje** (od 26.25.0): Ustawienia → Aktualizacje → „Sprawdź aktualizację”. Aplikacja pyta serwer
  synchronizacji o najnowszy plik (`WatchMeVod-TV-<wersja>.apk`, `GET /v2/updates/tv`) i odpowiada „Masz najnowszą wersję”
  albo „Dostępna jest wersja …”. Niczego nie pobiera sama – dopiero przycisk „Pobierz i zainstaluj” (od 26.27.0)
  pobiera nowszą wersję, sprawdza SHA-256 i instaluje ją przez instalator systemu (`PackageInstaller`). Za pierwszym
  razem trzeba zezwolić na „Instalowanie nieznanych aplikacji” (aplikacja otwiera ten ekran, potem ponownie „Pobierz i zainstaluj”),
  a każdą aktualizację potwierdzasz w oknie systemu; aplikacja zamyka się i otwierasz ją ponownie. Działa tylko
  po połączeniu z serwerem; pliki wgrywa administrator ([server/README.md](../server/README.md#aktualizacje-aplikacji)).
- **Górny pasek** (od 26.25.0): pastylka zakładek jest wyśrodkowana na ekranie i nie nachodzi na logo (przy długich
  nazwach przesuwa się w prawo od logo).
- **Ustawienia:** moje platformy, region i język opisów, język aplikacji, limit „Oglądaj dalej” na serwis,
  twoje strony, serwer synchronizacji, parowanie z komputerem, aktualizacje, wersja.
- **Serwer synchronizacji** ([server/README.md](../server/README.md)): wpisz adres i wybierz
  „Połącz kodem”. Telewizor pokaże kod i kod QR. Zatwierdzasz je na telefonie, komputerze albo w panelu www
  (QR otwiera panel z kodem), bez wpisywania hasła pilotem. Od 26.18.0 telewizor dołącza do kodu jednorazowy
  klucz publiczny, a urządzenie, które zatwierdza (komputer, telefon zalogowany hasłem albo panel – ten raz
  pyta o hasło konta), odsyła mu klucz konta w zaszyfrowanej kopercie. Serwer jej nie otworzy. Dzięki temu TV
  połączony kodem też ma Plex/Jellyfin w wyszukiwarce i logowania stron. Logowanie hasłem też jest dostępne.
  Tylko gdy aplikacja jest na ekranie (w tle nic się nie łączy): w Wi-Fi/Ethernet co minutę, na sieci
  płatnej za dane (komórkowa, hotspot) co 5 minut, plus przy powrocie do aplikacji, jeśli od ostatniej
  synchronizacji minęło ponad 30 s. Plex/Jellyfin („Oglądaj dalej”) co 3 min, na danych komórkowych co 15 min.
  Bez połączenia aplikacja działa na zapisanej kopii.
- **Synchronizacja z komputerem bez serwera:** adres i 6-cyfrowy kod z WatchMeVod na PC
  ([protokół](../shared/sync-protocol.md)). Moje platformy, region i język są wspólne, a zapis zmiany
  od razu idzie na komputer. Przy powrocie do aplikacji stan jest cicho dociągany (ostatni zapis wygrywa).

## Jak rozpoznaje aplikacje serwisów

`shared/services.json` → `android.packages` (na telefonie `android.phone`): najpierw szukane są znane nazwy pakietów, potem nazwa
aplikacji pasująca do `match` serwisu. `verified: true` oznacza, że pakiet i jego linki `https://`
sprawdzono na prawdziwym telewizorze z Androidem TV 14 (`dumpsys package`, `intent-filter`).

| Serwis | Pakiet | Linki https przyjmowane przez aplikację |
|---|---|---|
| Netflix | com.netflix.ninja | www.netflix.com |
| HBO Max | com.wbd.stream | play.hbomax.com, play.max.com |
| Disney+ | com.disney.disneyplus | www.disneyplus.com |
| Prime Video | com.amazon.amazonvideo.livingroom | app.primevideo.com, watch.amazon.* |
| SkyShowtime | com.skyshowtime.skyshowtime.google | www.skyshowtime.com |
| Polsat Box Go | pl.cyfrowypolsat.cpgo | polsatboxgo.pl |
| YouTube | com.google.android.youtube.tv | youtube.com, youtu.be |
| Jellyfin | org.jellyfin.androidtv | – |

Pozostałe pakiety (Apple TV+, Twitch, Plex, Pilot WP, Rakuten TV, MUBI, Crunchyroll, FILMBOX+) są wpisane,
ale niesprawdzone. Player, Netia Go, TVP VOD, Canal+, CDA i Cinobo nie mają jeszcze wpisanych pakietów,
więc aplikację rozpozna nazwa.

## Budowanie

```sh
cd android-tv
./gradlew :app:assembleDebug :core:testDebugUnitTest   # APK debug (app.watchmevod.tv.debug) i testy
./gradlew :app:assembleRelease                         # APK release
```

Potrzebny jest JDK 21 i Android SDK (`local.properties` z `sdk.dir`). Release podpisuje klucz
z pliku `android-tv/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`)
albo ze zmiennych `WMV_KEYSTORE_FILE`, `WMV_KEYSTORE_PASSWORD`, `WMV_KEY_ALIAS`, `WMV_KEY_PASSWORD`.
Bez nich podpisuje klucz debug. Klucz i hasła nie trafiają do repozytorium.

Lista serwisów jest kopiowana przy buildzie z `shared/services.json` do assets modułu `:core`. To ta sama lista
co na komputerze.

## Testy

- Testy JUnit (`core/src/test`): wczytanie prawdziwego `services.json`, dopasowanie ofert JustWatch,
  grupowanie i jakość, odczyt odpowiedzi wyszukiwania, adres komputera, „ostatni zapis wygrywa”,
  dopasowanie nazw aplikacji, odczyt listy „oglądaj dalej”.
- Ręcznie na emulatorze Google TV (obraz `google-tv`, 1080p): Start, nawigacja D-padem, wyszukiwarka
  z klawiaturą ekranową, Sklep Play dla brakującej aplikacji, parowanie i synchronizacja w obie strony
  z serwerem z wersji na PC (emulator widzi komputer pod `10.0.2.2`).

## Na później

- Kanał „Moja lista” na ekranie głównym Google TV.
- Deep linki wyszukiwania wewnątrz aplikacji serwisów (dziś oferta otwiera film, a kafelek aplikację).
- Pakiety dla Playera, TVP VOD, Canal+, CDA i Netia Go po sprawdzeniu na telewizorze.
