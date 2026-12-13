// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core

/**
 * Polish translations. Key = the English text used in the code (see I18n.kt); I18nTest checks that every
 * text has an entry here and that there are no unused ones. Plurals: "one|few|many" (1 / 2–4 / 5+).
 */
internal val PL: Map<String, String> = mapOf(
    // ---- nawigacja, Start
    "Start" to "Start",
    "Search" to "Szukaj",
    "Settings" to "Ustawienia",
    "Good morning" to "Dzień dobry",
    "Have a nice day" to "Miłego dnia",
    "Good evening" to "Dobry wieczór",
    "Good night" to "Dobranoc",
    "What are we watching today?" to "Co dziś oglądamy?",
    "Where can I watch it? Type a movie or show title" to "Gdzie obejrzę? Wpisz tytuł filmu lub serialu",
    "Where can I watch it? Type a title" to "Gdzie obejrzę? Wpisz tytuł",
    "Connected to the computer {name}" to "Połączono z komputerem {name}",
    "Sync: {server} · {name}" to "Synchronizacja: {server} · {name}",
    "Continue watching" to "Oglądaj dalej",
    "Connect the phone to a sync server or to WatchMeVod on your computer (Settings), and what you have started in all services shows up here." to
        "Połącz telefon z serwerem synchronizacji albo z WatchMeVod na komputerze (Ustawienia), a tu pojawi się to, co zaczęte we wszystkich serwisach.",
    "My platforms" to "Moje platformy",
    "Services" to "Serwisy",
    "Other" to "Pozostałe",
    "Not installed" to "Nie zainstalowano",
    "not installed" to "nie zainstalowano",
    "Website" to "Strona",
    "website" to "strona",
    "{name}: no web browser on {where} to open the website." to "{name}: na {where} nie ma przeglądarki, w której można otworzyć stronę.",
    "{name}: the app isn’t on {where} – opening Google Play." to "{name}: nie ma tej aplikacji na {where} – otwieram Sklep Google Play.",
    "{name}: the app isn’t on {where}. Install it from Google Play." to "{name}: nie ma tej aplikacji na {where}. Zainstaluj ją ze Sklepu Google Play.",
    "this TV" to "tym telewizorze",
    "this phone" to "tym telefonie",
    "{name}: couldn’t open the app." to "{name}: nie udało się otworzyć aplikacji.",
    "{name}: this service isn’t in WatchMeVod yet." to "{name}: tego serwisu nie ma jeszcze w WatchMeVod.",

    // ---- wyszukiwarka
    "Where can I watch it?" to "Gdzie obejrzę?",
    "Say a movie or show title" to "Powiedz tytuł filmu lub serialu",
    "Type or say a title – I’ll show which services have it in a subscription, to rent or to buy." to
        "Wpisz albo powiedz tytuł – pokażę, w których serwisach jest w abonamencie, do wypożyczenia lub kupienia.",
    "Type a title – I’ll show which services have it in a subscription, to rent or to buy. You can also share a title from a service app to WatchMeVod." to
        "Wpisz tytuł – pokażę, w których serwisach jest w abonamencie, do wypożyczenia lub kupienia. Możesz też udostępnić tytuł z aplikacji serwisu do WatchMeVod.",
    "Movie or show title" to "Tytuł filmu lub serialu",
    "Speak" to "Powiedz",
    "Clear" to "Wyczyść",
    "Only my platforms" to "Tylko moje platformy",
    "Searching for “{q}”…" to "Szukam „{q}”…",
    "{n} result" to "{n} wynik|{n} wyniki|{n} wyników",
    " (hidden: {n} – not in a subscription on your platforms)" to " (ukryte: {n} – nie ma ich w Twoich abonamentach)",
    "Movie and availability data: JustWatch. WatchMeVod is not affiliated with JustWatch or with the VOD services." to
        "Dane o filmach i dostępności: JustWatch. WatchMeVod nie jest powiązany z JustWatch ani z serwisami VOD.",
    "Series" to "Serial",
    "Movie" to "Film",
    "Not on VOD services in the chosen region." to "Brak w serwisach VOD w wybranym regionie.",
    "· no app" to "· brak aplikacji",
    "Subscription" to "Abonament",
    "Free" to "Za darmo",
    "With ads" to "Z reklamami",
    "Rent" to "Wypożyczenie",
    "Buy" to "Kupno",
    "In cinemas" to "W kinie",
    "JustWatch is limiting requests for now – try again in a minute." to "JustWatch chwilowo ogranicza zapytania – spróbuj za minutę.",
    "JustWatch: error {status}" to "JustWatch: błąd {status}",
    "No connection to JustWatch – check your internet." to "Brak połączenia z JustWatch – sprawdź internet.",
    "JustWatch changed its data format: {msg}" to "JustWatch zmienił format danych: {msg}",

    // ---- ustawienia
    "Tick the services you have. They go to the top of the Start screen and into the search filter." to
        "Zaznacz serwisy, które masz. Trafiają na górę ekranu startowego i do filtra wyszukiwarki.",
    "Tick the services you have. They go to the top of the Start screen and into the search filter. Dimmed ones have no app on this phone." to
        "Zaznacz serwisy, które masz. Trafiają na górę ekranu Start i do filtra wyszukiwarki. Przygaszone nie mają aplikacji na telefonie.",
    " For now these are the installed service apps." to " Na razie to zainstalowane aplikacje serwisów.",
    "Region and language" to "Region i język",
    "The region decides which offers the search shows." to "Region decyduje, które oferty pokazuje wyszukiwarka.",
    "Region: " to "Region: ",
    "Descriptions: " to "Opisy: ",
    "Region" to "Region",
    "Description language" to "Język opisów",
    "A row on the Start screen with what you have started – the list comes from the computer (directly or through the server). Here you set how many items to show from one service (shared with the computer). Which services go on the list is chosen on the computer." to
        "Rząd na ekranie Start z tym, co zaczęte – lista przychodzi z komputera (bezpośrednio albo przez serwer). Tu ustawiasz, ile pozycji pokazać z jednego serwisu (wspólne z komputerem). Które serwisy trafiają na listę, wybierasz na komputerze.",
    "A row on the Start screen with what you have started – the list comes from the computer (directly or through the server). How many items to show from one service (shared with the computer and TV):" to
        "Rząd na ekranie Start z tym, co zaczęte – lista przychodzi z komputera (bezpośrednio albo przez serwer). Ile pozycji pokazać z jednego serwisu (wspólne z komputerem i telewizorem):",
    "From one service: at most {n}" to "Z jednego serwisu: najwyżej {n}",
    "Continue watching: from one service" to "Oglądaj dalej: z jednego serwisu",
    "{n} item" to "{n} pozycja|{n} pozycje|{n} pozycji",
    "App language" to "Język aplikacji",
    "“System” follows the TV’s language: Polish if it is set to Polish, otherwise English." to
        "„Systemowy” idzie za językiem telewizora: polski, gdy jest ustawiony po polsku, w przeciwnym razie angielski.",
    "“System” follows the phone’s language: Polish if it is set to Polish, otherwise English." to
        "„Systemowy” idzie za językiem telefonu: polski, gdy jest ustawiony po polsku, w przeciwnym razie angielski.",
    "Language: " to "Język: ",
    "System" to "Systemowy",
    "Close" to "Zamknij",
    "Cancel" to "Anuluj",
    "About" to "O programie",
    "WatchMeVod {version} – free software (GPL-3.0). Tiles launch the service apps installed on the TV; WatchMeVod doesn’t play anything itself and doesn’t bypass any protection. Movie data: JustWatch." to
        "WatchMeVod {version} – wolne oprogramowanie (GPL-3.0). Kafelki uruchamiają aplikacje serwisów zainstalowane na telewizorze; WatchMeVod niczego nie odtwarza sam i nie obchodzi zabezpieczeń. Dane o filmach: JustWatch.",
    "WatchMeVod {version} – free software (GPL-3.0). Tiles launch the service apps installed on the phone; WatchMeVod doesn’t play anything itself and doesn’t bypass any protection. Movie data: JustWatch." to
        "WatchMeVod {version} – wolne oprogramowanie (GPL-3.0). Kafelki uruchamiają aplikacje serwisów zainstalowane na telefonie; WatchMeVod niczego nie odtwarza sam i nie obchodzi zabezpieczeń. Dane o filmach: JustWatch.",
    "Poland" to "Polska",
    "Czechia" to "Czechy",
    "Slovakia" to "Słowacja",
    "Germany" to "Niemcy",
    "Austria" to "Austria",
    "United Kingdom" to "Wielka Brytania",
    "Ireland" to "Irlandia",
    "Netherlands" to "Holandia",
    "France" to "Francja",
    "Spain" to "Hiszpania",
    "Italy" to "Włochy",
    "Sweden" to "Szwecja",
    "Norway" to "Norwegia",
    "Denmark" to "Dania",
    "United States" to "Stany Zjednoczone",
    "Canada" to "Kanada",

    // ---- komputer bez serwera (protokół 1)
    "Computer without a server" to "Komputer bez serwera",
    "Connected to the computer {name} ({addr}). My platforms, region, language and the “Continue watching” limit are shared." to
        "Połączono z komputerem {name} ({addr}). Moje platformy, region, język i limit „Oglądaj dalej” są wspólne.",
    "Connected to the computer {name} ({addr}). My platforms, region, language and the “Continue watching” limit are shared; the “Continue watching” list comes from here too." to
        "Połączono z komputerem {name} ({addr}). Moje platformy, region, język i limit „Oglądaj dalej” są wspólne; stąd też przychodzi lista „Oglądaj dalej”.",
    "On the computer open WatchMeVod → Settings → Sync, turn on sync on the local network and read the address and the 6-digit code." to
        "Na komputerze otwórz WatchMeVod → Ustawienia → Synchronizacja, włącz synchronizację w sieci lokalnej i odczytaj adres oraz 6-cyfrowy kod.",
    "On the computer open WatchMeVod → Settings → Sync, turn on sync on the local network and read the address and the 6-digit code. The phone must be on the same Wi-Fi network." to
        "Na komputerze otwórz WatchMeVod → Ustawienia → Synchronizacja, włącz synchronizację w sieci lokalnej i odczytaj adres oraz 6-cyfrowy kod. Telefon musi być w tej samej sieci Wi-Fi.",
    "Computer address, e.g. 192.168.1.20" to "Adres komputera, np. 192.168.1.20",
    "Code (6 digits)" to "Kod (6 cyfr)",
    "Syncing…" to "Synchronizuję…",
    "Sync now" to "Synchronizuj teraz",
    "Disconnect" to "Rozłącz",
    "Connecting…" to "Łączę…",
    "Connect" to "Połącz",
    "Enter the computer’s address, e.g. 192.168.1.20 (port 47800 is added for you)." to "Wpisz adres komputera, np. 192.168.1.20 (port 47800 dopisze się sam).",
    "The code has 6 digits – you’ll find it on the computer in Settings → Sync." to "Kod ma 6 cyfr – widać go na komputerze w Ustawienia → Synchronizacja.",
    "Connecting to {addr}…" to "Łączę z {addr}…",
    "Connected to the computer {name}. Settings downloaded." to "Połączono z komputerem {name}. Ustawienia pobrane.",
    "Disconnected. The settings stay on this device." to "Rozłączono. Ustawienia zostały na tym urządzeniu.",
    "Settings match the computer {name}." to "Ustawienia zgodne z komputerem {name}.",
    "The computer no longer recognises this device – pair it again." to "Komputer nie rozpoznaje już tego urządzenia – połącz ponownie.",
    "The computer has an older version of WatchMeVod." to "Komputer ma starszą wersję WatchMeVod.",
    "The computer answered with error {code}." to "Komputer odpowiedział błędem {code}.",
    "No connection to the computer {addr}. Check that sync is turned on in WatchMeVod on the computer." to
        "Brak połączenia z komputerem {addr}. Sprawdź, czy WatchMeVod na komputerze ma włączoną synchronizację.",
    "Wrong code. Check the 6 digits on the computer." to "Zły kod. Sprawdź 6 cyfr na komputerze.",
    "The code has expired or pairing is closed. Generate a new code on the computer." to "Kod wygasł albo parowanie jest zamknięte. Wygeneruj nowy kod na komputerze.",
    "The computer refused the connection." to "Komputer odrzucił połączenie.",

    // ---- serwer synchronizacji (protokół 2)
    "Sync server" to "Serwer synchronizacji",
    "not yet" to "jeszcze nie",
    "Connected to {server} as {name}. My platforms, region, language and “Continue watching” are shared with the computer and phone. Last sync: {last}" to
        "Połączono z {server} jako {name}. Moje platformy, region, język i „Oglądaj dalej” są wspólne z komputerem i telefonem. Ostatnia synchronizacja: {last}",
    "Connected to {server} as {name}. My platforms, region, language and “Continue watching” are shared with the computer and TV. Last sync: {last}" to
        "Połączono z {server} jako {name}. Moje platformy, region, język i „Oglądaj dalej” są wspólne z komputerem i telewizorem. Ostatnia synchronizacja: {last}",
    "Sign out" to "Wyloguj",
    "Connection code" to "Kod połączenia",
    "Scan the QR code with your phone, or enter the code in WatchMeVod on the computer (Settings → Sync), on the phone (Settings → Sync server) or in the server panel. The code is valid for 10 minutes." to
        "Zeskanuj kod QR telefonem albo wpisz kod w WatchMeVod na komputerze (Ustawienia → Synchronizacja), na telefonie (Ustawienia → Serwer synchronizacji) albo w panelu serwera. Kod jest ważny 10 minut.",
    "A WatchMeVod Sync server (e.g. in Docker on a NAS) joins your computer, phone and TV into one account. The local address works at home, the external one (e.g. a domain) away from home; one is enough. Add a port after a colon (without one, the local address uses 47800). You connect the TV with a code, without typing a password." to
        "Serwer WatchMeVod Sync (np. w Dockerze na NAS-ie) łączy komputer, telefon i telewizor w jedno konto. Adres lokalny działa w domu, zewnętrzny (np. domena) – poza domem; wystarczy jeden. Port dopiszesz po dwukropku (bez portu lokalny używa 47800). Telewizor połączysz kodem, bez wpisywania hasła.",
    "A WatchMeVod Sync server (e.g. in Docker on a NAS) joins your computer, phone and TV into one account. The local address works at home, the external one (e.g. a domain) away from home. One of them is enough." to
        "Serwer WatchMeVod Sync (np. w Dockerze na NAS-ie) łączy komputer, telefon i telewizor w jedno konto. Adres lokalny działa w domu, zewnętrzny (np. domena) – poza domem. Wystarczy jeden z nich.",
    "Local address" to "Adres lokalny",
    "External address" to "Adres zewnętrzny",
    "External address (optional)" to "Adres zewnętrzny (opcjonalnie)",
    "e.g. 192.168.1.20 or 192.168.1.20:48000" to "np. 192.168.1.20 albo 192.168.1.20:48000",
    "e.g. wmv.yourdomain.com" to "np. wmv.twojadomena.pl",
    "192.168.1.20  (default port 47800)" to "192.168.1.20  (port domyślnie 47800)",
    "wmv.yourdomain.com  (optional)" to "wmv.twojadomena.pl  (opcjonalnie)",
    "Invalid address. Example: 192.168.1.20 or 192.168.1.20:48000" to "Niepoprawny adres. Przykład: 192.168.1.20 albo 192.168.1.20:48000",
    "Invalid address. Example: wmv.example.com or https://wmv.example.com:8443" to "Niepoprawny adres. Przykład: wmv.domena.pl albo https://wmv.domena.pl:8443",
    "Fix the address – for example: 192.168.1.20:47800 or wmv.example.com." to "Popraw adres – przykład: 192.168.1.20:47800 albo wmv.domena.pl.",
    "Connect with a code" to "Połącz kodem",
    "Hide password sign-in" to "Ukryj logowanie hasłem",
    "Sign in with a password" to "Zaloguj hasłem",
    "Account name" to "Nazwa konta",
    "Password" to "Hasło",
    "Sign in" to "Zaloguj",
    "Connect a TV: enter the code from the TV screen." to "Połącz telewizor: wpisz kod z ekranu telewizora.",
    "Code, e.g. ABCD-EFGH" to "Kod, np. ABCD-EFGH",
    "Save addresses" to "Zapisz adresy",
    "Local address: {local} · external: {ext} (change)" to "Adres lokalny: {local} · zewnętrzny: {ext} (zmień)",
    "Settings match the server." to "Ustawienia zgodne z serwerem.",
    "Connected to the server {server} as {name}. Settings downloaded." to "Połączono z serwerem {server} jako {name}. Ustawienia pobrane.",
    "Enter the account name and password." to "Wpisz nazwę konta i hasło.",
    "Connecting to the server…" to "Łączę z serwerem…",
    "The code has expired. Generate a new one." to "Kod wygasł. Wygeneruj nowy.",
    "Device connected: {device}." to "Połączono urządzenie: {device}.",
    "Addresses saved." to "Adresy zapisane.",
    "Signed out of the server. The settings stay on this device." to "Wylogowano z serwera. Ustawienia zostały na tym urządzeniu.",
    "Without the “Nearby devices” permission (local network) this device can’t connect to an address on your home network – only the domain address is left. You can turn the permission on in system settings: Apps → WatchMeVod → Permissions." to
        "Bez zgody „Urządzenia w pobliżu” (sieć lokalna) to urządzenie nie połączy się z adresem w sieci domowej – zostaje tylko adres z domeną. Zgodę włączysz w ustawieniach systemu: Aplikacje → WatchMeVod → Uprawnienia.",
    "No connection to the server. The app keeps working with the saved data." to "Brak połączenia z serwerem. Aplikacja działa dalej na zapisanych danych.",
    "That doesn’t look like a server address, e.g. 192.168.1.20 or https://wmv.yourdomain.com." to "To nie wygląda na adres serwera, np. 192.168.1.20 albo https://wmv.twojadomena.pl.",
    "There is no WatchMeVod Sync server at this address." to "Pod tym adresem nie ma serwera WatchMeVod Sync.",
    "A different WatchMeVod Sync server answers at this address." to "Pod tym adresem odpowiada inny serwer WatchMeVod Sync.",
    "The server has no accounts yet. Create one in the server panel in a browser." to "Serwer nie ma jeszcze kont. Utwórz konto w panelu serwera w przeglądarce.",
    "Wrong account name or password." to "Zła nazwa konta albo hasło.",
    "Too many failed attempts. Try again in 15 minutes." to "Za dużo nieudanych prób. Spróbuj za 15 minut.",
    "The server signed this device out. Connect it again." to "Serwer wylogował to urządzenie. Połącz je ponownie.",
    "No such code, or it has expired." to "Nie ma takiego kodu albo wygasł.",
    "The server answered with an error ({code})." to "Serwer odpowiedział błędem ({code}).",
)
