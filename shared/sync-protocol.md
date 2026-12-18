# Protokół synchronizacji WatchMeVod (wersja 1)

> Od 26.11.0 jest też wersja 2: osobny serwer z kontami dla wielu komputerów, telefonów i telewizorów
> ([sync-protocol-v2.md](sync-protocol-v2.md)). Wersja 1 działa dalej jako wariant bez serwera.

Komputer z WatchMeVod (desktop) działa jako serwer w sieci lokalnej. Telewizor z Android TV
jest klientem. Nie ma chmury ani kont: dane nie wychodzą poza sieć domową.

- Port domyślny: **47800/TCP**, nasłuch na wszystkich interfejsach, gdy synchronizacja jest włączona.
- Treść: JSON w UTF-8, najwyżej 64 KiB.
- Uwierzytelnienie: token `Bearer` wydawany przy parowaniu. Desktop zapisuje tylko jego skrót SHA-256.

## Parowanie

1. Na komputerze: Ustawienia → Synchronizacja → włącz. Pojawia się adres i 6-cyfrowy kod (ważny 10 minut, jednorazowy).
2. Na TV wpisz adres i kod.

```
POST /v1/pair
{ "code": "123456", "deviceName": "Living room TV" }

200 { "token": "<base64url, 32 bajty>", "state": { ...stan... } }
403 { "error": "pairing_closed" | "bad_code" }
```

Po 5 błędnych kodach parowanie zostaje zamknięte i trzeba wygenerować nowy kod na komputerze.

## Informacja (bez tokenu)

```
GET /v1/info
200 { "app": "WatchMeVod", "version": "26.1.0", "host": "<nazwa komputera>", "protocol": 1 }
```

## Stan

```
GET /v1/state            Authorization: Bearer <token>
PUT /v1/state            Authorization: Bearer <token>
```

Stan:

```json
{
  "version": 1,
  "updatedAt": 1765540000000,
  "myPlatforms": ["netflix", "max"],
  "region": "PL",
  "language": "pl-PL",
  "continuePerService": 3
}
```

- `myPlatforms` to identyfikatory z `shared/services.json`.
- `continuePerService` (od 26.9.1, 1–5, domyślnie 3): ile pozycji „Oglądaj dalej” pokazać z jednego serwisu. Wartość spoza zakresu serwer pomija.
- Inne pola w `PUT` serwer ignoruje.
- Konflikty rozwiązuje zasada „ostatni zapis wygrywa”: `PUT` zostaje przyjęty tylko wtedy, gdy `updatedAt` klienta jest nowsze od stanu serwera. Odpowiedź zawsze zawiera aktualny stan serwera, który klient zapisuje u siebie.
- `401`: token nieważny (urządzenie usunięte na komputerze), więc klient wraca do parowania.


## Własne strony (od PC 26.25.0)

```
GET /v1/sites            Authorization: Bearer <token>
```

Odpowiedź: `{ "items": [ { "id": "site-…", "name", "url", "color", "icon" } ] }` – strony z kafelka „+” na
komputerze (tylko odczyt). TV i telefon połączone bez serwera pokazują je wśród swoich platform i nie pozwalają
ich zmieniać; własne strony urządzenia zostają osobno. Starszy komputer odpowiada 404 – klient zostawia swoją kopię.
## Oglądaj dalej (od 26.9.0)

```
GET /v1/continue         Authorization: Bearer <token>
```

Odpowiedź: `{ "items": [ ... ] }`, najwyżej 30 pozycji, od najnowszych, i najwyżej `continuePerService` z jednego serwisu. Każda pozycja:

| pole | opis |
|---|---|
| `key` | stały identyfikator pozycji |
| `serviceId` | id serwisu z `shared/services.json` |
| `title`, `subtitle` | tytuł i np. „S2 O5” (`subtitle` może być `null`) |
| `image` | adres okładki `https://` albo `null` |
| `url` | adres `https://` w serwisie, od którego wznowić (na telewizorze otwierany w aplikacji serwisu) |
| `progress` | 0–1 albo `null`, gdy serwis nie podaje postępu |
| `updatedAt` | ms od epoki, tylko do sortowania |

Lista powstaje na komputerze: z tego, co oglądasz w WatchMeVod, i z list „oglądaj dalej” kont serwisów,
które użytkownik zostawił włączone w Ustawieniach. Wyłączony serwis nie pojawia się w odpowiedzi.
Starszy serwer zwraca 404 – klient wtedy nie pokazuje rzędu.

## Bezpieczeństwo

Ruch idzie przez HTTP w sieci lokalnej, bez TLS. Synchronizujemy wyłącznie ustawienia (listę platform,
region, język), bez haseł i ciasteczek serwisów. Gdy synchronizacja nie jest potrzebna,
lepiej ją wyłączyć: serwer wtedy nie nasłuchuje.
