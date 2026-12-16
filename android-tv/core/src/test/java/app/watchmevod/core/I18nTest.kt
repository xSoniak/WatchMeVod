// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/** Słownik polski ma każdy tekst z kodu (TV, telefon, core) i nie ma martwych wpisów. */
class I18nTest {
    @After
    fun reset() = I18n.use("en")

    private fun sources(): List<File> =
        listOf("src/main/java", "../app/src/main/java", "../phone/src/main/java")
            .map(::File).filter { it.isDirectory }
            .flatMap { dir -> dir.walk().filter { it.extension == "kt" }.toList() }

    private fun usedKeys(): Set<String> {
        val call = Regex("""\btrn?\(\s*(?:[^,()"]+,\s*)?"((?:[^"\\]|\\.)*)"""")
        val keys = LinkedHashSet<String>()
        for (f in sources()) {
            for (line in f.readLines()) {
                val t = line.trimStart()
                if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) continue
                call.findAll(line).forEach { keys += it.groupValues[1] }
            }
        }
        // Teksty przekazywane do tr() pośrednio (nazwy rodzajów ofert i regionów).
        keys += app.watchmevod.core.data.Kind.entries.map { it.label }
        keys += REGIONS.map { it.second }
        keys += with(app.watchmevod.core.data.Tonight) { (GENRES + TYPES + YEARS + LENGTHS).map { it.second } }
        return keys
    }

    @Test
    fun dictionaryIsComplete() {
        I18n.use("en")
        val used = usedKeys()
        assertEquals("brak tłumaczenia", emptyList<String>(), used.filter { it !in PL })
        assertEquals("nieużywane wpisy", emptyList<String>(), PL.keys.filter { it !in used })
    }

    @Test
    fun resolveAndFormat() {
        assertEquals("pl", I18n.resolve("system", "pl"))
        assertEquals("en", I18n.resolve("system", "de"))
        assertEquals("en", I18n.resolve(null, null))
        assertEquals("en", I18n.resolve("en", "pl"))
        assertEquals("pl", I18n.resolve("pl", "en"))
        I18n.use("en")
        assertEquals("Region: ", tr("Region: "))
        assertEquals("5 results", trn(5, "{n} result", "{n} results"))
        assertEquals("1 result", trn(1, "{n} result", "{n} results"))
        I18n.use("pl")
        assertEquals("Szukaj", tr("Search"))
        assertEquals("Łączę z 10.0.0.1:47800…", tr("Connecting to {addr}…", "addr" to "10.0.0.1:47800"))
        assertEquals(listOf("1 wynik", "3 wyniki", "5 wyników", "13 wyników", "22 wyniki"),
            listOf(1, 3, 5, 13, 22).map { trn(it, "{n} result", "{n} results") })
        assertEquals("Abonament", app.watchmevod.core.data.Kind.FLATRATE.label)
        assertEquals("Not in the dictionary", tr("Not in the dictionary"))
    }
}
