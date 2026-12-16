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
}
