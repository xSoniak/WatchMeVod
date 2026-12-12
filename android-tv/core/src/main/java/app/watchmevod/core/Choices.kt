// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core

/** Listy wyboru w Ustawieniach – te same na TV i na telefonie (nazwy w bieżącym języku). */
val PER_SERVICE: List<Pair<Int, String>> get() = (1..5).map { it to trn(it, "{n} item", "{n} items") }

val REGIONS: List<Pair<String, String>> get() = listOf(
    "PL" to "Poland", "CZ" to "Czechia", "SK" to "Slovakia", "DE" to "Germany", "AT" to "Austria",
    "GB" to "United Kingdom", "IE" to "Ireland", "NL" to "Netherlands", "FR" to "France", "ES" to "Spain",
    "IT" to "Italy", "SE" to "Sweden", "NO" to "Norway", "DK" to "Denmark", "US" to "United States", "CA" to "Canada",
).map { (code, name) -> code to tr(name) }
val LANGUAGES = listOf("pl-PL" to "Polski", "en-US" to "English", "de-DE" to "Deutsch")
