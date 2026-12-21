# WatchMeVod na telefon z Androidem

Wersja na telefon działa tak samo jak [wersja na TV](ANDROID-TV.md): to **launcher i wyszukiwarka**.
Sama niczego nie odtwarza. Film otwiera się w aplikacji serwisu, która na telefonie ma własne DRM i pobieranie.

Obie aplikacje są w tym samym projekcie (`android-tv/`) i dzielą moduł `:core`: listę serwisów,
JustWatch, synchronizację z komputerem, rozpoznawanie aplikacji i stan ekranów. Osobny jest tylko
interfejs (Material 3 zamiast Compose for TV).

## Co potrafi

- **Start:** wyszukiwarka, rząd „Oglądaj dalej” (z komputera albo serwera synchronizacji; od 26.21.0 także rozpoczęte
  filmy i odcinki z Twojego Jellyfin/Plex) i kafelki serwisów. Nowe, niepołączone urządzenie widzi w miejscu
  „Oglądaj dalej” podpowiedź o synchronizacji; znika na zawsze po „X” albo po pierwszym połączeniu (od 26.28.0).
  Kafelki:
  „Moje platformy” na górze, „Pozostałe” niżej. Kafelek uruchamia aplikację serwisu, a gdy jej nie ma,
  otwiera jej stronę w Sklepie Play (bez Sklepu Play: w przeglądarce).
- **Wyszukiwarka „Gdzie obejrzę?”:** ta sama co na TV: oferty z JustWatch pogrupowane według rodzaju,
  filtr „Tylko moje platformy” oraz automatyczne tłumaczenie brakujących opisów (`Translator.kt`, od 26.31.0).
  Dotknięcie oferty otwiera film w aplikacji serwisu.
- **Też na moim Plex / Jellyfin** (od 26.17.0): jak na TV – film z Twojej biblioteki dostaje przycisk
  „Twój serwer” i otwiera się w okienku WebView już zalogowany. Logowanie do Jellyfin przychodzi z komputera
  (synchronizacja logowań) albo – od 26.19.0, bez komputera – wpisujesz je raz w Ustawieniach → **Twój Jellyfin**
  (adres w domu, poza domem, użytkownik i hasło Jellyfin; hasło nie jest zapisywane, tylko zaszyfrowany token,
  który dostają też TV, panel i komputer). Plex – od 26.20.0 w Ustawieniach → **Twój Plex**: aplikacja otwiera
  stronę logowania Plex w przeglądarce, po zatwierdzeniu sama znajduje serwer na koncie (hasło Plex nie
  przechodzi przez WatchMeVod). Zapytanie idzie równolegle z JustWatch (limit 3 s).
  Telefon zalogowany do serwera przed 26.17.0 nie ma klucza konta – wtedy wyszukiwarka prosi, żeby raz
  wylogować się z serwera i zalogować ponownie hasłem.
- **Na wieczór** (od 26.23.0, zakładka z kostką): „Losuj” albo „Dla dwojga” jak na TV, tylko z moich platform.
  Kryteria to przewijane w bok rzędy pastylek. Talia kart: przesunięcie karty palcem z prawej do lewej pokazuje
  następną, z lewej do prawej – poprzednią (od 26.23.1; od 26.29.0 poprzednia wjeżdża z lewej na wierzch z etykietą „‹ Poprzednia”, a obecna chowa się w talię; na pierwszej karcie gumka; są też przyciski), dotknięcie otwiera film w aplikacji
  serwisu. „Dla dwojga” od 26.23.1 pomija kolejne części wpisanych serii. Od 26.24.0: najpierw dobrze oceniane
  i znane tytuły (progi IMDb, ocena na karcie), „Pokaż inne propozycje” dla tej samej pary, a w Ustawieniach →
  Na wieczór liczba kart w talii (3/5/10/15, domyślnie 5).
  Od 26.26.0 filtr „Pochodzenie” → „Tylko polskie” w obu trybach (JustWatch `productionCountries: ["PL"]`, także
  koprodukcje), widoczny tylko w polskim interfejsie (język aplikacji polski albo systemowy polski).
- **Konta domowników** (od 26.24.0, tylko administrator serwera): Ustawienia → Konta domowników – lista kont,
  dodanie konta (nazwa, hasło, opcjonalnie administrator), nowe hasło dla domownika, usunięcie konta
  (`/v2/admin/users`, to samo co w panelu www). Urządzenie zalogowane przed 26.24.0 samo sprawdza przy
  synchronizacji (`GET /v2/me`), czy konto to administrator.
- **Udostępnij → WatchMeVod:** link albo tekst udostępniony z dowolnej aplikacji (np. „Obejrzyj
  „Lupin” w serwisie Netflix: https://…”) od razu uruchamia wyszukiwarkę z samym tytułem.
- **Pasek na dole:** pastylkę zakładek można przeciągać palcem (wskaźnik jedzie za palcem, po puszczeniu
  otwiera się zakładka pod nim) albo po prostu stukać zakładki.
- **Własne strony:** kafelek „+” na końcu sekcji „Pozostałe” albo Ustawienia → Twoje strony: adres i (opcjonalnie) nazwa.
  Przytrzymanie kafelka strony otwiera edycję i usuwanie. Z serwerem synchronizacji strona zapisuje się na nim
  (rekord `s:site:<id>`) i pojawia się też na komputerze, TV i w panelu www. Bez serwera (od 26.29.0) zostaje
  tylko na telefonie (`files/sites.json`, ikona: `apple-touch-icon` strony); po pierwszym zalogowaniu do serwera
  takie strony przechodzą na serwer (bez powtórek adresów), a kopia na telefonie znika. Połączony z komputerem
  bez serwera (od 26.30.0) pokazuje też strony z komputera (`GET /v1/sites`) – oznaczone „Z komputera”,
  zmienia się je na komputerze.
  Na telefonie otwiera się w przeglądarce. Ikonę (favicon strony, tylko ostry, ≥ 96 px) szuka serwer
  synchronizacji; bez niej kafelek pokazuje litery. Zmiana czeka w kolejce, jeśli serwer chwilowo nie odpowiada.
- **Aktualizacje** (od 26.25.0): Ustawienia → Aktualizacje → „Sprawdź aktualizację”. Aplikacja pyta serwer
  synchronizacji o najnowszy plik (`WatchMeVod-Telefon-<wersja>.apk`, `GET /v2/updates/phone`) i odpowiada „Masz najnowszą wersję”
  albo „Dostępna jest wersja …”. Niczego nie pobiera sama – dopiero przycisk „Pobierz i zainstaluj” (od 26.27.0)
  pobiera nowszą wersję, sprawdza SHA-256 i instaluje ją przez instalator systemu (`PackageInstaller`). Za pierwszym
  razem trzeba zezwolić na „Instalowanie nieznanych aplikacji” (aplikacja otwiera ten ekran, potem ponownie „Pobierz i zainstaluj”),
  a każdą aktualizację potwierdzasz w oknie systemu; aplikacja zamyka się i otwierasz ją ponownie. Działa tylko
  po połączeniu z serwerem; pliki wgrywa administrator ([server/README.md](../server/README.md#aktualizacje-aplikacji)).
- **Ustawienia:** moje platformy, region i język opisów, język aplikacji, liczba pozycji „Oglądaj dalej” z jednego
  serwisu (1–5), liczba kart „Na wieczór” (3–15), twoje strony, Twój Jellyfin / Twój Plex, konta domowników (admin),
  serwer synchronizacji, parowanie z komputerem, aktualizacje, wersja.
- **Serwer synchronizacji** ([server/README.md](../server/README.md)): logowanie nazwą konta i hasłem.
  Android 17+: przy pierwszym połączeniu z adresem w sieci domowej (serwer, komputer) aplikacja prosi o zgodę „Urządzenia w pobliżu” (`ACCESS_LOCAL_NETWORK`); bez niej działa tylko adres z domeną.
  Ustawienia i „Oglądaj dalej” są wspólne z komputerami i telewizorami. Telefon zatwierdza też kod
  z telewizora (pole „Połącz telewizor”). Bez połączenia aplikacja działa na zapisanej kopii.
  Z serwerem łączy się tylko, gdy jest na ekranie: w Wi-Fi co minutę, na danych komórkowych co 5 minut
  (Plex/Jellyfin co 15 min), przy powrocie do aplikacji najwyżej raz na 30 s; w tle nic nie wysyła.
- **Synchronizacja z komputerem bez serwera:** jak na TV, ten sam protokół i ten sam kod parowania
  ([protokół](../shared/sync-protocol.md)). Telefon i telewizor mogą być sparowane jednocześnie.
  Działa tylko w sieci domowej, bo komputer nie wystawia niczego do internetu.

## Aplikacje serwisów na telefonie

Telefonowe aplikacje serwisów mają inne pakiety niż telewizyjne (np. Netflix `com.netflix.mediaclient`
zamiast `com.netflix.ninja`). Są w `shared/services.json` → `android.phone`. Gdy pakietu nie ma na liście,
aplikację rozpoznaje jej nazwa, a przycisk sklepu wyszukuje serwis w Sklepie Play po nazwie.

## Budowanie

```sh
cd android-tv
./gradlew :phone:assembleDebug :core:testDebugUnitTest   # APK debug (app.watchmevod.phone.debug) i testy
./gradlew :phone:assembleRelease                          # APK release
```

Podpisywanie jak w wersji na TV (`keystore.properties` albo zmienne `WMV_*`). Obie aplikacje
podpisuje ten sam klucz.

## Testy

- Testy JUnit w `core/src/test`: wspólne z wersją na TV, plus odczyt tytułu z udostępnionego tekstu.
- Ręcznie na emulatorze Pixel 7 (Android 16): Start, rząd „Oglądaj dalej” i zmiana limitu z telefonu,
  parowanie z serwerem z wersji na PC (`10.0.2.2`), wyszukiwarka, udostępnianie, uruchamianie
  zainstalowanej aplikacji, Sklep Play w przeglądarce dla brakującej aplikacji, przycisk Wstecz.
