# WatchMeVod na Android TV: plan (etap 2)

## Dlaczego inaczej niż na komputerze

Na Android TV serwisy **nie** działają w WebView. Netflix, Disney+, Prime i HBO Max blokują w nim
odtwarzanie albo ograniczają je do niskiej jakości, a Widevine L1 (Full HD / 4K) mają tylko ich natywne
aplikacje. Dlatego wersja na TV jest **launcherem i wyszukiwarką**:

- kafelki „Moje platformy” uruchamiają zainstalowane aplikacje serwisów (Intent po nazwie pakietu),
- wyszukiwarka TMDB „gdzie obejrzę” wygląda tak samo jak na komputerze, a wybór serwisu otwiera
  jego aplikację: tam, gdzie się da, od razu na wyszukiwaniu (deep link), w pozostałych przypadkach na stronie głównej,
- ustawienia (moje platformy, region, opcjonalnie klucz TMDB) przychodzą z komputera przez
  [protokół synchronizacji](../shared/sync-protocol.md), więc nie trzeba wpisywać klucza pilotem.

## Technologia

- Kotlin + Jetpack Compose for TV (`androidx.tv:tv-material`), minSdk 26 (Android TV 8.0+).
- Ten sam `shared/services.json` kopiowany do assets przy buildzie. Dla TV dojdą pola:
  `android.packages` (lista możliwych pakietów, bo niektóre serwisy mają osobną apkę na TV)
  i `android.searchIntent` (deep link wyszukiwania, jeśli serwis go obsługuje).
- Nawigacja D-padem jest wbudowana w Compose for TV (fokus, `onKeyEvent`).
- Kanał na ekranie głównym Android TV („Moja lista”) jako opcja na później.

## Do ustalenia na prawdziwym telewizorze

Nazwy pakietów i działające deep linki trzeba sprawdzić na urządzeniu (`adb shell pm list packages`,
`adb shell dumpsys package <pakiet>`, zestaw `intent-filter`). Lista w `services.json` dostanie wtedy
`"verified": true`.

## Kolejność prac

1. Szkielet aplikacji: kafelki z `services.json`, uruchamianie aplikacji, „Moje platformy”.
2. Parowanie z komputerem i pobieranie stanu.
3. Wyszukiwarka TMDB z klawiaturą ekranową i wyszukiwaniem głosowym (SpeechRecognizer).
4. Deep linki do wyszukiwania w serwisach.
