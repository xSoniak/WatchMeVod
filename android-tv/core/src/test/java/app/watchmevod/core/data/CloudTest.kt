// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CloudTest {
    private fun rec(k: String, v: String, t: Long, d: String = "pc") = Rec(k, Json.parseToJsonElement(v), t, d)

    private val defaults = LocalSettings(null, "PL", "pl-PL", 3, 0)

    @Test fun firstSyncNeverOverwritesWithDefaults() {
        // Nowe urządzenie, nic nie zmieniane: nic nie wysyła.
        assertTrue(CloudRecords.changes(defaults, emptyMap(), 1000, first = true).isEmpty())
        // Zmienione kiedyś na urządzeniu: wysyła z czasem tej zmiany, tylko gdy nowsze od serwera.
        val tv = defaults.copy(myPlatforms = setOf("max", "netflix"), updatedAt = 500)
        val server = mapOf("s:region" to rec("s:region", "\"DE\"", 900), "s:myPlatforms" to rec("s:myPlatforms", "[\"netflix\"]", 100))
        val ch = CloudRecords.changes(tv, server, 1000, first = true).associateBy { it.k }
        assertEquals(setOf("s:myPlatforms", "s:language", "s:continuePerService"), ch.keys)
        assertEquals(500L, ch.getValue("s:myPlatforms").t)
    }

    @Test fun laterChangesUseCurrentTimeAndIgnoreOrder() {
        val recs = mapOf(
            "s:myPlatforms" to rec("s:myPlatforms", "[\"netflix\",\"max\"]", 10),
            "s:region" to rec("s:region", "\"PL\"", 10),
            "s:language" to rec("s:language", "\"pl-PL\"", 10),
            "s:continuePerService" to rec("s:continuePerService", "3", 10),
        )
        val same = defaults.copy(myPlatforms = setOf("max", "netflix"), updatedAt = 99)
        assertTrue("kolejność platform bez znaczenia", CloudRecords.changes(same, recs, 2000, first = false).isEmpty())
        val ch = CloudRecords.changes(same.copy(continuePerService = 5), recs, 2000, first = false)
        assertEquals(listOf("s:continuePerService"), ch.map { it.k })
        assertEquals(2000L, ch[0].t)
    }

    @Test fun mergeLastWriteWins() {
        val mine = Rec("s:region", JsonPrimitive("CZ"), 50)
        val incoming = listOf(
            Rec("s:region", JsonPrimitive("CZ"), 50, "me", s = 3), // echo własnej zmiany
            rec("s:language", "\"en-US\"", 60, "pc"),
            rec("s:continuePerService", "4", 1, "pc"), // starsze niż lokalne
        )
        val local = mapOf("s:continuePerService" to rec("s:continuePerService", "2", 5, "tv"))
        val (out, winners) = CloudRecords.merge(local, listOf(mine), "me", incoming, full = false)
        assertEquals(listOf("s:language"), winners.map { it.k })
        assertEquals("2", out.getValue("s:continuePerService").v.toString())
        val rs = CloudRecords.remoteSettings(winners)
        assertEquals("en-US", rs.language)
        assertNull(rs.region)
        assertEquals(60L, rs.updatedAt)
        // Remis czasu: większy identyfikator urządzenia – tak samo jak na serwerze.
        assertTrue(CloudRecords.wins(Rec("a", null, 5, "b"), Rec("a", null, 5, "a")))
    }

    @Test fun fullResyncDropsUnknownRecords() {
        val local = mapOf("c:x" to rec("c:x", "{}", 1), "s:region" to rec("s:region", "\"PL\"", 1))
        val (out, _) = CloudRecords.merge(local, emptyList(), "me", listOf(rec("s:region", "\"PL\"", 1)), full = true)
        assertEquals(setOf("s:region"), out.keys)
    }

    @Test fun badRemoteValuesIgnored() {
        val rs = CloudRecords.remoteSettings(listOf(rec("s:continuePerService", "9", 5), rec("s:region", "123", 5), Rec("s:language", null, 5, del = true)))
        assertNull(rs.continuePerService)
        assertTrue(rs.isEmpty)
    }

    @Test fun continueListLikeDesktop() {
        val h = """{"serviceId":"youtube","url":"https://www.youtube.com/watch?v=A","title":"Film","position":120,"duration":600,"updatedAt":%d}"""
        val recs = listOf(
            Rec("c:yt1", Json.parseToJsonElement(h.format(500)), 500),
            Rec("c:yt2", Json.parseToJsonElement(h.replace("v=A", "v=B").replace("Film", "Drugi").format(400)), 400),
            Rec("c:yt3", Json.parseToJsonElement(h.replace("v=A", "v=C").replace("Film", "Trzeci").format(300)), 300),
            Rec("c:old", Json.parseToJsonElement(h.replace("Film", "Ukryty").format(100)), 100),
            rec("h:old", "200", 200),
            rec(
                "i:netflix",
                """{"at":450,"items":[{"key":"netflix:a","serviceId":"netflix","url":"https://www.netflix.com/watch/1","title":"Serial","subtitle":"S1 O2","progress":0.4,"updatedAt":450},
                    {"key":"netflix:b","serviceId":"netflix","url":"http://zly","title":"Zły adres","updatedAt":440}]}""",
                450,
            ),
            rec("s:continuePerService", "2", 1),
        ).associateBy { it.k }
        val list = CloudRecords.continueList(recs)
        assertEquals(listOf("Film", "Serial", "Drugi"), list.map { it.title })
        assertEquals("https://www.youtube.com/watch?v=A&t=120s", list[0].url)
        assertEquals(0.2, list[0].progress!!, 1e-9)
        assertEquals("S1 O2", list[1].subtitle)

        // Wyłączony import z konta i wyłączona historia.
        val off = recs + ("s:continueAccount:netflix" to rec("s:continueAccount:netflix", "false", 1)) + ("s:continueHistory" to rec("s:continueHistory", "false", 1))
        assertTrue(CloudRecords.continueList(off).isEmpty())
    }

    @Test fun resumeUrl() {
        assertEquals("https://www.youtube.com/watch?v=A&t=90s", CloudRecords.resumeUrl("youtube", "https://www.youtube.com/watch?v=A&t=5s", 90.4))
        assertEquals("https://www.netflix.com/watch/1", CloudRecords.resumeUrl("netflix", "https://www.netflix.com/watch/1", 90.0))
    }

    @Test fun addresses() {
        assertEquals("http://192.168.1.20:47800", CloudRecords.normalizeUrl("192.168.1.20"))
        assertEquals("https://wmv.example.com", CloudRecords.normalizeUrl("https://WMV.example.com/"))
        assertEquals("http://10.0.2.2:47810", CloudRecords.normalizeUrl("10.0.2.2:47810"))
        assertNull(CloudRecords.normalizeUrl("http://x/sciezka"))
        val urls = listOf("https://wmv.example.com", "192.168.1.20")
        assertEquals(listOf("http://192.168.1.20:47800", "https://wmv.example.com"), CloudRecords.order(urls))
        assertEquals(listOf("https://wmv.example.com", "http://192.168.1.20:47800"), CloudRecords.order(urls, setOf("http://192.168.1.20:47800")))
        assertEquals(listOf("http://192.168.1.20:47800", "https://wmv.example.com"), CloudRecords.parseUrls("192.168.1.20, https://wmv.example.com"))
    }

    @Test fun recordJsonMatchesProtocol() {
        val json = CloudRecords.json
        val s = json.encodeToString(Rec.serializer(), Rec("s:region", JsonPrimitive("PL"), 5))
        assertEquals("""{"k":"s:region","v":"PL","t":5}""", s)
        assertEquals("""{"k":"h:x","t":5,"del":true}""", json.encodeToString(Rec.serializer(), Rec("h:x", null, 5, del = true)))
        val parsed = json.decodeFromString(Rec.serializer(), """{"k":"c:x","t":1,"d":"dev","del":true,"s":7}""")
        assertTrue(parsed.del)
        assertEquals(7L, parsed.s)
        val arr = json.parseToJsonElement("""{"items":[1]}""").jsonObject["items"] as JsonArray
        assertEquals(1, arr.size)
    }

    @Test fun twoAddressFields() {
        // Lokalny bez schematu -> http, domyślny port 47800; własny port zostaje.
        assertEquals("http://192.168.1.20:47800", CloudRecords.parseUrls(CloudRecords.joinFields("192.168.1.20", "")).single())
        assertEquals("http://192.168.1.20:48000", CloudRecords.parseUrls(CloudRecords.joinFields("192.168.1.20:48000", "")).single())
        // Zewnętrzny bez schematu -> https bez portu; port też można podać.
        assertEquals(listOf("http://nas.lan:47800", "https://wmv.example.com"), CloudRecords.parseUrls(CloudRecords.joinFields("nas.lan", "wmv.example.com")))
        assertEquals("https://wmv.example.com:8443", CloudRecords.parseUrls(CloudRecords.joinFields("", "wmv.example.com:8443")).single())
        assertEquals("http://wmv.example.com:8080", CloudRecords.parseUrls(CloudRecords.joinFields("", "http://wmv.example.com:8080")).single())
        assertTrue(CloudRecords.badField("192.168.1.20:99999", false))
        assertTrue(CloudRecords.badField("wmv example", true))
        assertTrue(!CloudRecords.badField("", true))
        // Z zapisanych adresów z powrotem do pól.
        assertEquals("192.168.1.20:48000" to "wmv.example.com", CloudRecords.splitFields(listOf("https://wmv.example.com", "http://192.168.1.20:48000")))
        assertEquals("" to "wmv.example.com:8443", CloudRecords.splitFields(listOf("https://wmv.example.com:8443")))
    }

    @Test fun customSitesFromRecords() {
        val recs = listOf(
            rec("s:site:site-0a1b2c3d4e", """{"name":"Arte","url":"https://www.arte.tv/pl","color":"#FA481C","icon":"https://www.arte.tv/favicon-192.png"}""", 20),
            rec("s:site:site-ffffffffff", """{"name":"Old","url":"https://old.example.com","color":"#000000"}""", 10),
            rec("s:site:site-1111111111", """{"name":"Bad","url":"javascript:alert(1)"}""", 30),
            rec("s:site:Site-UPPER0000", """{"name":"Bad id","url":"https://example.com"}""", 30),
            rec("s:site:site-2222222222", """{"name":"","url":"https://example.com"}""", 30),
            rec("s:site:site-3333333333", """{"name":"No colour","url":"http://example.com","icon":"javascript:x"}""", 40),
        ).associateBy { it.k }.toMutableMap()
        recs["s:site:site-ffffffffff"] = recs.getValue("s:site:site-ffffffffff").copy(del = true)
        val sites = CloudRecords.customSites(recs)
        assertEquals(listOf("site-0a1b2c3d4e", "site-3333333333"), sites.map { it.id })
        assertTrue(sites.all { it.custom })
        assertEquals("https://www.arte.tv/pl", sites[0].home)
        assertEquals("#7C4DFF", sites[1].color)
        assertEquals("https://www.arte.tv/favicon-192.png", sites[0].logoUrl)
        assertEquals(null, sites[1].logoUrl)
    }
}
