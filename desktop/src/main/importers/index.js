// SPDX-License-Identifier: GPL-3.0-or-later
// Importery „oglądaj dalej” – po jednym pliku na serwis. Każdy eksportuje:
//   url    – strona serwisu, w której kontekście działa skrypt (zalogowana sesja),
//   wait   – ile poczekać po wczytaniu (ms), zanim strona przygotuje dane,
//   script – treść funkcji async wykonywanej na stronie; zwraca tablicę pozycji
//            { title, subtitle?, url, image?, position?, duration?, progress?, updatedAt? }
//            albo { error: 'opis' } (np. niezalogowany).
'use strict';

module.exports = {
  youtube: require('./youtube'),
  netflix: require('./netflix'),
  max: require('./max'),
  disney: require('./disney'),
  skyshowtime: require('./skyshowtime'),
};
