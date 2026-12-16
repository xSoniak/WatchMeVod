// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TonightTest {
    private fun prov(service: String?) = Provider(service, service ?: "Other", "https://x/$service", null, "HD")

    private fun title(
        id: String, show: Boolean = false, year: String = "2012", runtime: Int? = 100,
        flatrate: List<String?> = listOf("netflix"), rent: List<String?> = emptyList(),
    ) = Title(
        id, show, "T$id", null, year, "", null,
        Kind.entries.associateWith { k ->
            when (k) {
                Kind.FLATRATE -> flatrate.map(::prov)
                Kind.RENT -> rent.map(::prov)
                else -> emptyList()
            }
        },
        genres = listOf("cmy"), runtime = runtime,
    )

    private val mine = setOf("netflix", "max")

    @Test
    fun filterJson() {
        val f = TonightFilter(type = "MOVIE", genres = setOf("drm", "cmy"), years = "2000", length = "90", subscriptionOnly = true)
        val j = Tonight.filterJson(f, listOf("nfx", "mxx", "nfx"), withGenres = true)
        assertEquals(listOf("MOVIE"), j["objectTypes"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertEquals(listOf("mxx", "nfx"), j["packages"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertEquals(listOf("FLATRATE", "FREE", "ADS"), j["monetizationTypes"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertEquals(listOf("cmy", "drm"), j["genres"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertEquals("2009", j["releaseYear"]!!.jsonObject["max"]!!.jsonPrimitive.content)
        assertEquals("90", j["runtime"]!!.jsonObject["max"]!!.jsonPrimitive.content)
        // Seriale: bez długości; „dla dwojga”: bez gatunków; z wypożyczeniem: więcej rodzajów ofert.
        val s = Tonight.filterJson(f.copy(type = "BOTH", subscriptionOnly = false), listOf("nfx"), withGenres = false)
        assertEquals(listOf("MOVIE", "SHOW"), s["objectTypes"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertNull(s["runtime"])
        assertNull(s["genres"])
        assertEquals(5, s["monetizationTypes"]!!.jsonArray.size)
        assertNull(s["imdbScore"])
        assertNull(s["productionCountries"])
        // Tylko polskie: kraj produkcji PL i osobny klucz; poza polskim interfejsem filtr znika.
        val pl = f.copy(polish = true)
        assertEquals(listOf("PL"), Tonight.filterJson(pl, listOf("nfx"), withGenres = false)["productionCountries"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertTrue(pl.key != f.key)
        assertEquals(pl, pl.forLanguage("pl"))
        assertEquals(false, pl.forLanguage("en").polish)
        // Próg jakości: ocena i liczba głosów IMDb (serial – połowa głosów).
        val q = Tonight.filterJson(f, listOf("nfx"), withGenres = true, quality = Tonight.QUALITY[0])
        assertEquals("6.5", q["imdbScore"]!!.jsonObject["min"]!!.jsonPrimitive.content)
        assertEquals("20000", q["imdbVotes"]!!.jsonObject["min"]!!.jsonPrimitive.content)
        val qs = Tonight.filterJson(f.copy(type = "SHOW"), listOf("nfx"), withGenres = true, quality = Tonight.QUALITY[0])
        assertEquals("10000", qs["imdbVotes"]!!.jsonObject["min"]!!.jsonPrimitive.content)
        assertNull(Tonight.QUALITY.last())
    }

    @Test
    fun keepsOnlyMyPlatforms() {
        val f = TonightFilter()
        assertTrue(Tonight.keep(title("1"), f, mine))
        assertFalse(Tonight.keep(title("2", flatrate = listOf("disney")), f, mine))
        // Wypożyczenie tylko wtedy, gdy nie „tylko w abonamencie”.
        val rentOnly = title("3", flatrate = emptyList(), rent = listOf("max"))
        assertFalse(Tonight.keep(rentOnly, f, mine))
        assertTrue(Tonight.keep(rentOnly, f.copy(subscriptionOnly = false), mine))
        assertEquals("max", Tonight.bestOffer(rentOnly, mine, false)?.serviceId)
        // Typ, długość i lata sprawdzane też po stronie aplikacji.
        assertFalse(Tonight.keep(title("4", show = true), f, mine))
        assertFalse(Tonight.keep(title("5", runtime = 150), f.copy(length = "120"), mine))
        assertTrue(Tonight.keep(title("6", runtime = null), f.copy(length = "120"), mine))
        assertFalse(Tonight.keep(title("7", year = "1985"), f.copy(years = "2010"), mine))
    }

    @Test
    fun deckSkipsSeenAndLimits() {
        val found = (1..9).map { title("$it") } + title("x", flatrate = listOf("disney"))
        val deck = Tonight.deck(found, TonightFilter(), mine, n = 5, skip = setOf("1", "2"))
        assertEquals(listOf("3", "4", "5", "6", "7"), deck.map { it.title.id })
        assertEquals("netflix", deck.first().offer?.serviceId)
    }

    @Test
    fun pairPutsCommonFirst() {
        val a = listOf("a1", "c2", "c1", "a2", "a3", "me").map { title(it) }
        val b = listOf("c1", "b1", "c2", "b2", "you").map { title(it) }
        val deck = Tonight.pair(a, b, TonightFilter(), mine, exclude = setOf("me", "you"), n = 5)
        assertEquals(listOf("c1", "c2", "a1", "b1", "a2"), deck.map { it.title.id })
        assertEquals(listOf(true, true, false, false, false), deck.map { it.both })
    }

    private fun named(id: String, name: String, original: String? = null, genres: List<String> = listOf("fnt")) =
        title(id).copy(title = name, originalTitle = original, genres = genres)

    @Test
    fun seriesDetection() {
        fun same(a: String, b: String) = Tonight.sameSeries(named("1", a), named("2", b))
        assertTrue(same("Harry Potter i Kamień Filozoficzny", "Harry Potter i Insygnia Śmierci: Część 1"))
        assertTrue(same("Igrzyska śmierci", "Igrzyska śmierci: W pierścieniu ognia"))
        assertTrue(same("The Hunger Games", "The Hunger Games: Mockingjay – Part 1"))
        assertTrue(same("Shrek", "Shrek 2"))
        assertTrue(same("Spider-Man", "Spider-Man: Uniwersum"))
        assertFalse(same("Władca Pierścieni: Drużyna Pierścienia", "Władca much"))
        assertFalse(same("The Lord of the Rings", "Lord of War"))
        assertFalse(same("Star Wars", "Star Trek"))
        assertFalse(same("Up", "Up in the Air"))
        assertFalse(same("Incepcja", "Interstellar"))
        // Polski tytuł inny, oryginalny ten sam początek serii.
        assertTrue(Tonight.sameSeries(named("1", "Kosogłos. Część 1", "The Hunger Games: Mockingjay"), named("2", "Igrzyska śmierci", "The Hunger Games")))
    }

    @Test
    fun pairSkipsSequelsOfPickedTitles() {
        val hp = named("hp1", "Harry Potter i Kamień Filozoficzny", "Harry Potter and the Philosopher's Stone", listOf("fnt", "fml"))
        val hg = named("hg1", "Igrzyska śmierci", "The Hunger Games", listOf("scf", "act"))
        val a = listOf(
            named("hp2", "Harry Potter i Komnata Tajemnic", "Harry Potter and the Chamber of Secrets"),
            named("hp3", "Harry Potter i więzień Azkabanu", "Harry Potter and the Prisoner of Azkaban"),
            named("lotr1", "Władca Pierścieni: Drużyna Pierścienia", genres = listOf("fnt", "act")),
            named("lotr3", "Władca Pierścieni: Powrót króla", genres = listOf("fnt", "act")),
            named("narnia", "Opowieści z Narnii", genres = listOf("fnt", "fml")),
        )
        val b = listOf(
            named("hg2", "Igrzyska śmierci: W pierścieniu ognia", "The Hunger Games: Catching Fire"),
            named("div", "Niezgodna", "Divergent", listOf("scf", "act")),
            named("maze", "Więzień labiryntu", "The Maze Runner", listOf("scf", "trl")),
        )
        val deck = Tonight.pair(a, b, TonightFilter(), mine, setOf(hp.id, hg.id), seeds = listOf(hp, hg))
        // Bez kolejnych części Harry'ego Pottera i Igrzysk, jeden Władca Pierścieni; najpierw to, co ma gatunek z obu.
        assertEquals(listOf("lotr1", "div", "maze", "narnia"), deck.map { it.title.id })
        assertEquals(listOf(true, false, false, false), deck.map { it.both })
    }

    @Test
    fun pairShowsOtherSuggestionsFirst() {
        val hp = named("hp1", "Harry Potter i Kamień Filozoficzny", "Harry Potter and the Philosopher's Stone", listOf("fnt", "fml"))
        val hg = named("hg1", "Igrzyska śmierci", "The Hunger Games", listOf("scf", "act"))
        val a = listOf(
            named("lotr1", "Władca Pierścieni: Drużyna Pierścienia", genres = listOf("fnt", "act")),
            named("lotr3", "Władca Pierścieni: Powrót króla", genres = listOf("fnt", "act")),
            named("narnia", "Opowieści z Narnii", genres = listOf("fnt", "fml")),
        )
        val b = listOf(
            named("div", "Niezgodna", "Divergent", listOf("scf", "act")),
            named("maze", "Więzień labiryntu", "The Maze Runner", listOf("scf", "trl")),
        )
        // Pokazane wcześniej (lotr1, div) idą na koniec: najpierw nowe propozycje.
        val next = Tonight.pair(a, b, TonightFilter(), mine, setOf(hp.id, hg.id), 2, listOf(hp, hg), skip = setOf("lotr1", "div"))
        assertEquals(listOf("lotr3", "maze"), next.map { it.title.id })
        // Gdy nowych za mało, talię dopełniają już pokazane.
        val all = Tonight.pair(a, b, TonightFilter(), mine, setOf(hp.id, hg.id), 5, listOf(hp, hg), skip = setOf("lotr1", "div", "maze", "narnia"))
        assertEquals(listOf("lotr3", "div", "maze", "narnia"), all.map { it.title.id })
    }
}
