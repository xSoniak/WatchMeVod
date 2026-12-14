// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlexLoginTest {
    // Odpowiedź /api/v2/resources w kształcie z plex.tv: odtwarzacz (bez „server”), serwer udostępniony i własny.
    private val resources = """[
      {"name":"Telefon","provides":"player","clientIdentifier":"p1","connections":[]},
      {"name":"Znajomy","provides":"server","owned":false,"clientIdentifier":"m-shared","accessToken":"tok-shared",
       "connections":[{"protocol":"https","address":"8.8.4.4","port":32400,"uri":"https://8-8-4-4.abc.plex.direct:32400","local":false,"relay":false,"IPv6":false}]},
      {"name":"Dom","provides":"server,player","owned":true,"clientIdentifier":"m-home","accessToken":"tok-home",
       "connections":[
         {"protocol":"https","address":"fd00::1","port":32400,"uri":"https://x.plex.direct:32400","local":true,"relay":false,"IPv6":true},
         {"protocol":"https","address":"192.168.1.20","port":32400,"uri":"https://192-168-1-20.abc.plex.direct:32400","local":true,"relay":false,"IPv6":false},
         {"protocol":"https","address":"1.2.3.4","port":32400,"uri":"https://1-2-3-4.abc.plex.direct:32400/","local":false,"relay":false,"IPv6":false},
         {"protocol":"https","address":"5.6.7.8","port":8443,"uri":"https://relay.plex.direct:8443","local":false,"relay":true,"IPv6":false}]}
    ]"""

    @Test fun parsesServers() {
        val list = kotlinx.serialization.json.Json.parseToJsonElement(resources) as kotlinx.serialization.json.JsonArray
        val s = PlexLogin.parseServers(list, "tok-account")
        assertEquals(listOf("m-home", "m-shared"), s.map { it.machine }) // własny pierwszy
        assertEquals(PlexServer("Dom", "m-home", "tok-home", true, "http://192.168.1.20:32400", "https://1-2-3-4.abc.plex.direct:32400"), s[0])
        assertNull(s[1].local)
    }

    @Test fun pinFlow() {
        val srv = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
        var checks = 0
        val seen = mutableListOf<String>()
        fun reply(ex: com.sun.net.httpserver.HttpExchange, body: String, code: Int = 200) {
            seen += "${ex.requestMethod} ${ex.requestURI} ${ex.requestHeaders.getFirst("X-Plex-Client-Identifier")} ${ex.requestHeaders.getFirst("X-Plex-Token")}"
            val b = body.toByteArray()
            ex.sendResponseHeaders(code, b.size.toLong())
            ex.responseBody.use { it.write(b) }
        }
        srv.createContext("/api/v2/pins") { ex ->
            if (ex.requestMethod == "POST") reply(ex, """{"id":42,"code":"abc123"}""", 201)
            else reply(ex, if (++checks < 2) """{"id":42,"authToken":null}""" else """{"id":42,"authToken":"tok-account"}""")
        }
        srv.createContext("/api/v2/resources") { ex -> reply(ex, resources) }
        srv.start()
        try {
            val plex = PlexLogin(okhttp3.OkHttpClient(), "client-1", "http://127.0.0.1:${srv.address.port}")
            runBlocking {
                val pin = plex.pin()
                assertEquals(PlexPin(42, "abc123"), pin)
                assertTrue(plex.authUrl(pin).startsWith("https://app.plex.tv/auth#?clientID=client-1&code=abc123&"))
                assertNull(plex.check(pin))
                assertEquals("tok-account", plex.check(pin))
                assertEquals("m-home", plex.servers("tok-account").first().machine)
            }
            assertEquals("POST /api/v2/pins?strong=true client-1 null", seen[0])
            assertTrue(seen.last().endsWith("client-1 tok-account"))
        } finally {
            srv.stop(0)
        }
    }

    @Test
    fun plexAppLink() {
        val m = "abc123def456abc123def456abc123def456abcd"
        assertEquals("plex://server://$m/com.plexapp.plugins.library/library/metadata/42", Apps.plexLink(m, "42", null))
        assertEquals("plex://server://$m/com.plexapp.plugins.library/library/metadata/42?viewOffset=61000&autoPlay=1", Apps.plexLink(m, "42", 61000))
        assertEquals("plex://server://$m/com.plexapp.plugins.library/library/metadata/42", Apps.plexLink(m, "42", 0))
        assertNull(Apps.plexLink("evil/../x", "42", null))
        assertNull(Apps.plexLink(m, "42?x=1", null))
    }
}
