// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class DataTest {
    /** Prawdziwa wspólna lista serwisów (ta sama, z której korzysta wersja na komputer). */
    private val services: List<Service> by lazy {
        val f = listOf("../../shared/services.json", "../shared/services.json").map(::File).first { it.exists() }
        Services.parse(f.readText())
    }
    private fun svc(id: String) = services.first { it.id == id }

    @Test fun parsesSharedServices() {
        assertTrue(services.size >= 16)
        assertEquals(services.size, services.map { it.id }.toSet().size)
        assertTrue("com.netflix.ninja" in svc("netflix").android.packages)
        assertTrue(svc("netflix").drm)
        services.forEach { s ->
            assertEquals("regex w ${s.id}", s.match.size, s.matchers.size)
            assertTrue(s.argb != 0xFF444444 || s.color.equals("#444444", true))
        }
    }

    @Test fun searchUrlEncodesQuery() {
        assertEquals("https://go.netia.pl/wyszukiwarka?q=Harry%20Potter", Services.searchUrl(svc("netiago"), " Harry Potter "))
        assertEquals("https://polsatboxgo.pl/wyszukiwarka?q=%C5%BC%C3%B3%C5%82w", Services.searchUrl(svc("polsatboxgo"), "żółw"))
        assertNull(Services.searchUrl(Service(id = "x", name = "X"), "a"))
    }

    @Test fun matchProviderByPackageThenName() {
        assertEquals("netflix", Offers.matchProvider(services, svc("netflix").justwatch.first(), "cokolwiek"))
        assertEquals("netiago", Offers.matchProvider(services, "nieznany", "Netia Go"))
        assertNull(Offers.matchProvider(services, "nieznany", "Jakiś Kanał"))
        assertNull(Offers.matchProvider(services, null, " "))
    }

    @Test fun groupKeepsBestQualityAndHttpsOnly() {
        val nfx = svc("netflix").justwatch.first()
        val g = Offers.group(services, listOf(
            RawOffer("FLATRATE", "SD", "https://www.netflix.com/title/1", nfx, "Netflix", "/icon/1/{profile}/netflix.{format}"),
            RawOffer("FLATRATE", "_4K", "https://www.netflix.com/title/1?4k", nfx, "Netflix", null),
            RawOffer("FLATRATE", "HD", "https://www.netflix.com/title/1?hd", nfx, "Netflix", null),
            RawOffer("RENT", "HD", "http://niebezpieczny.example/x", "jakis", "Wypożyczalnia", null),
            RawOffer("NIEZNANE", "HD", "https://x", "y", "Y", null),
        ))
        val flat = g.getValue(Kind.FLATRATE)
        assertEquals(1, flat.size)
        assertEquals("4K", flat[0].quality)
        assertEquals("netflix", flat[0].serviceId)
        assertEquals("https://www.netflix.com/title/1?4k", flat[0].url)
        val rent = g.getValue(Kind.RENT)
        assertNull(rent.single().url)
        assertNull(rent.single().serviceId)
        assertTrue(Offers.availableOnMine(g, setOf("netflix")))
        assertFalse(Offers.availableOnMine(g, setOf("max")))
    }

    @Test fun parsesJustWatchSearch() {
        val nfx = svc("netflix").justwatch.first()
        val data = Json.parseToJsonElement("""
            {"popularTitles":{"edges":[
              {"node":{"id":"tm1","objectType":"MOVIE",
                "content":{"title":"Film","originalTitle":"Movie","originalReleaseYear":2001,"posterUrl":"/poster/9/{profile}/film.{format}","shortDescription":"Opis","scoring":{"imdbScore":7.8,"imdbVotes":12345},"externalIds":{"imdbId":"tt0123456"}},
                "offers":[{"monetizationType":"FLATRATE","presentationType":"HD","standardWebURL":"https://www.netflix.com/title/9","package":{"technicalName":"$nfx","clearName":"Netflix","icon":null}}]}},
              {"node":{"id":"ts2","objectType":"SHOW","totalSeasonCount":5,"content":{"title":"Serial","originalReleaseYear":null,"scoring":{"imdbScore":9.5,"imdbVotes":2700000},"externalIds":{"imdbId":"tt0903747"}},"offers":[]}},
              {"node":{"id":"x","objectType":"PERSON","content":{"title":"Ktoś"}}}
            ]}}
        """).jsonObject
        val r = JustWatch.parseSearch(data, services)
        assertEquals(2, r.size)
        assertEquals("2001", r[0].year)
        assertEquals("https://images.justwatch.com/poster/9/s332/film.webp", r[0].poster)
        assertEquals("netflix", r[0].providers.getValue(Kind.FLATRATE).single().serviceId)
        assertEquals(7.8, r[0].imdb!!, 1e-9)
        assertEquals(12345, r[0].imdbVotes)
        assertEquals("tt0123456", r[0].imdbId)
        assertNull(r[0].seasons)
        assertTrue(r[1].isShow)
        assertEquals("", r[1].year)
        assertNull(r[1].poster)
        assertEquals(9.5, r[1].imdb!!, 1e-9)
        assertEquals(2700000, r[1].imdbVotes)
        assertEquals("tt0903747", r[1].imdbId)
        assertEquals(5, r[1].seasons)
    }

    @Test fun parsesPcAddress() {
        assertEquals("192.168.1.5" to 47800, SyncClient.parseAddress("192.168.1.5"))
        assertEquals("pc.local" to 5000, SyncClient.parseAddress(" http://pc.local:5000/ "))
        assertNull(SyncClient.parseAddress(""))
        assertNull(SyncClient.parseAddress("zły adres!"))
        assertNull(SyncClient.parseAddress("host:99999"))
    }

    @Test fun lastWriteWins() {
        val local = SyncState(updatedAt = 10)
        assertNotNull(SyncClient.newer(local, SyncState(updatedAt = 11)))
        assertNull(SyncClient.newer(local, SyncState(updatedAt = 10)))
    }

    @Test fun labelMatching() {
        assertTrue(Apps.labelMatches(svc("netflix"), "Netflix"))
        assertTrue(Apps.labelMatches(svc("netiago"), "Netia Go"))
        assertFalse(Apps.labelMatches(svc("netflix"), "Kalkulator"))
    }

    @Test fun parsesContinueList() {
        val c = SyncClient(okhttp3.OkHttpClient())
        val items = c.parseContinue(
            """{"items":[
              {"key":"a","serviceId":"netflix","title":"Film","subtitle":null,"image":"https://x/i.jpg","url":"https://www.netflix.com/watch/1","progress":0.4,"updatedAt":5,"extra":1},
              {"key":"b","serviceId":"max","title":"Zły","url":"intent://x"},
              {"key":"c","serviceId":"disney","url":"https://www.disneyplus.com/play/x","image":"http://x/i.jpg"}
            ]}""",
        )
        assertEquals(listOf("a", "c"), items.map { it.key })
        assertEquals(0.4, items[0].progress!!, 1e-9)
        assertNull(items[1].image)
        assertNull(items[1].progress)
        assertEquals(items, c.parseContinue(c.encodeContinue(items)))
    }

    @Test fun continueLimitPerService() {
        val items = (1..6).map { ContinueItem("y$it", "youtube", url = "https://www.youtube.com/watch?v=$it") } +
            ContinueItem("n1", "netflix", url = "https://www.netflix.com/watch/1")
        assertEquals(listOf("y1", "y2", "y3", "n1"), app.watchmevod.core.limitPerService(items, 3).map { it.key })
        assertEquals(listOf("y1", "n1"), app.watchmevod.core.limitPerService(items, 1).map { it.key })
        assertEquals(5, app.watchmevod.core.limitPerService(items, 9).count { it.serviceId == "youtube" })
        assertEquals(3, Json { ignoreUnknownKeys = true }.decodeFromString(SyncState.serializer(), "{\"updatedAt\":1}").continuePerService)
    }

    @Test fun sharedTextTitle() {
        assertEquals("Lupin", SharedText.title("Obejrzyj „Lupin” w serwisie Netflix: https://www.netflix.com/title/1"))
        assertEquals("Auta 3", SharedText.title("Sprawdź Auta 3 w Disney+! https://www.disneyplus.com/x"))
        assertEquals("The Last of Us", SharedText.title("Watch The Last of Us on Max https://play.max.com/x"))
        assertEquals("Diuna", SharedText.title("Diuna - YouTube https://youtu.be/x"))
        assertNull(SharedText.title("https://www.netflix.com/title/1"))
        assertNull(SharedText.title(""))
    }
}
