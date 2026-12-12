# Protokół synchronizacji WatchMeVod (wersja 1)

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
{ "code": "123456", "deviceName": "Sharp TV salon" }

200 { "token": "<base64url, 32 bajty>", "state": { ...stan... } }
403 { "error": "pairing_closed" | "bad_code" }
```

Po 5 błędnych kodach parowanie zostaje zamknięte i trzeba wygenerować nowy kod na komputerze.

## Informacja (bez tokenu)

```
GET /v1/info
200 { "app": "WatchMeVod", "version": "0.1.0", "host": "<nazwa komputera>", "protocol": 1 }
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
  "tmdbKey": "…"
}
```

- `myPlatforms` to identyfikatory z `shared/services.json`.
- `tmdbKey` serwer wysyła tylko wtedy, gdy użytkownik zaznaczy „Wyślij też klucz TMDB”. Klient nigdy go nie zmienia (serwer ignoruje to pole w `PUT`).
- Konflikty rozwiązuje zasada „ostatni zapis wygrywa”: `PUT` zostaje przyjęty tylko wtedy, gdy `updatedAt` klienta jest nowsze od stanu serwera. Odpowiedź zawsze zawiera aktualny stan serwera, który klient zapisuje u siebie.
- `401`: token nieważny (urządzenie usunięte na komputerze), więc klient wraca do parowania.

## Bezpieczeństwo

Ruch idzie przez HTTP w sieci lokalnej, bez TLS. Synchronizujemy wyłącznie ustawienia (listę platform,
region, opcjonalnie klucz TMDB), bez haseł i ciasteczek serwisów. Gdy synchronizacja nie jest potrzebna,
lepiej ją wyłączyć: serwer wtedy nie nasłuchuje.
