// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class LibraryTest {
    private fun title(t: String, orig: String?, year: String, show: Boolean = false) =
        Title("x", show, t, orig, year, "", null, emptyMap())

    private fun lib(t: String, year: String?, show: Boolean = false, orig: String? = null) =
        LibItem("jellyfin", "k", t, orig, year, show, "http://h", "http://h/x", null)

    @Test fun matchingLikeDesktop() {
        // Te same przypadki co desktop/test/library.test.js
        assertEquals("wladca pierscieni druzyna", LibraryMatch.normTitle("Władca Pierścieni: Drużyna"))
        assertEquals("matrix", LibraryMatch.normTitle("The Matrix"))
        assertTrue(LibraryMatch.same(lib("Incepcja", "2010"), title("Incepcja", "Inception", "2010")))
        assertTrue(LibraryMatch.same(lib("Inception", "2010"), title("Incepcja", "Inception", "2011")))
        assertFalse(LibraryMatch.same(lib("Shrek", "2001"), title("Shrek", null, "2010")))
        assertFalse(LibraryMatch.same(lib("Fargo", null, show = true), title("Fargo", null, "1996")))
    }

    @Test fun serverAddresses() {
        assertEquals(listOf("http://192.168.1.10:8096", "https://jf.example.com"),
            LibraryMatch.bases(Json.parseToJsonElement("""{"local":"192.168.1.10:8096/web/","remote":"https://jf.example.com/"}""")))
        assertEquals(listOf("http://10.0.0.2:32400"), LibraryMatch.bases(JsonPrimitive("10.0.0.2:32400")))
        assertEquals(emptyList<String>(), LibraryMatch.bases(null))
    }

    @Test fun sealedLoginFromDesktop() {
        // Ten sam format co seal() w desktop/src/main/cloud-sync.js: AES-256-GCM, AAD = klucz rekordu.
        val dek = ByteArray(32) { it.toByte() }
        val iv = ByteArray(12) { 7 }
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(dek, "AES"), GCMParameterSpec(128, iv))
        c.updateAAD("x:lib:jellyfin".toByteArray())
        val ct = c.doFinal("""{"kind":"jellyfin","token":"tok","userId":"u1","serverId":"s1"}""".toByteArray())
        val b64 = { b: ByteArray -> Base64.getUrlEncoder().withoutPadding().encodeToString(b) }
        val sealed = JsonObject(mapOf("v" to JsonPrimitive(1), "iv" to JsonPrimitive(b64(iv)), "ct" to JsonPrimitive(b64(ct))))
        assertEquals(LibAuth("jellyfin", "tok", "u1", "s1", null), WebCrypto.libraryLogin(dek, "jellyfin", sealed))
        assertNull(WebCrypto.libraryLogin(dek, "plex", sealed)) // inny klucz rekordu = inne AAD
    }

    @Test fun bootstrapSetsCurrentStorageAndEscapesScript() {
        val html = LibraryMatch.bootstrapHtml("http://h/web/#/details?id=1", mapOf("myPlexAccessToken" to "a\"b</script>"))
        assertTrue(html.contains("""localStorage.setItem("myPlexAccessToken","a\"b<\/script>");"""))
        assertFalse(html.contains("</script>\");"))
        assertTrue(html.contains("""location.replace("http://h/web/#/details?id=1")"""))
    }

    // Logowanie wpisane na telefonie: zapis jak z komputera (x:lib:<id>) i klucz konta zapakowany hasłem.
    @Test fun sealedLoginFromPhone() {
        val dek = WebCrypto.newKey()
        val sealed = WebCrypto.sealLibrary(dek, LibAuth("jellyfin", "tok-1", "user-1", "srv-1"), 5)
        assertEquals(LibAuth("jellyfin", "tok-1", "user-1", "srv-1"), WebCrypto.libraryLogin(dek, "jellyfin", sealed))
        assertNull(WebCrypto.libraryLogin(dek, "plex", sealed)) // AAD x:lib:jellyfin
        assertNull(WebCrypto.libraryLogin(WebCrypto.newKey(), "jellyfin", sealed))
        val ring = WebCrypto.wrapKey(dek, "hasło-konta", iter = 1000)
        assertEquals(1000, (ring["iter"] as JsonPrimitive).content.toInt())
        assertTrue(dek.contentEquals(WebCrypto.unwrapKey(ring, "hasło-konta")))
        assertNull(WebCrypto.unwrapKey(ring, "inne"))
    }

    @Test fun jellyfinSignIn() {
        val srv = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
        var auth = ""
        srv.createContext("/Users/AuthenticateByName") { ex ->
            val body = Json.parseToJsonElement(ex.requestBody.readBytes().decodeToString()) as JsonObject
            auth = ex.requestHeaders.getFirst("Authorization").orEmpty()
            val ok = (body["Username"] as JsonPrimitive).content == "test" && (body["Pw"] as JsonPrimitive).content == "pw"
            val out = if (ok) """{"AccessToken":"abc","ServerId":"srv-9","User":{"Id":"u-1","ServerId":"srv-9"}}""" else ""
            ex.sendResponseHeaders(if (ok) 200 else 401, if (ok) out.length.toLong() else -1)
            if (ok) ex.responseBody.use { it.write(out.toByteArray()) } else ex.close()
        }
        srv.createContext("/other") { ex ->
            val out = "<html>nie Jellyfin</html>"
            ex.sendResponseHeaders(200, out.length.toLong())
            ex.responseBody.use { it.write(out.toByteArray()) }
        }
        srv.start()
        try {
            val base = "http://127.0.0.1:${srv.address.port}"
            val lib = MediaLibrary(okhttp3.OkHttpClient())
            // Pierwszy adres nie odpowiada – drugi tak.
            val (used, a) = kotlinx.coroutines.runBlocking { lib.jellyfinSignIn(listOf("http://127.0.0.1:1", base), "test", "pw") }
            assertEquals(base, used)
            assertEquals(LibAuth("jellyfin", "abc", "u-1", "srv-9"), a)
            assertTrue(auth.startsWith("MediaBrowser ") && "Client=\"WatchMeVod\"" in auth)
            fun code(bases: List<String>, pw: String) = try {
                kotlinx.coroutines.runBlocking { lib.jellyfinSignIn(bases, "test", pw) }
                "ok"
            } catch (e: LibLoginException) {
                e.code
            }
            assertEquals("lib_bad_login", code(listOf(base), "zle"))
            assertEquals("lib_not_jellyfin", code(listOf("$base/other"), "pw"))
            assertEquals("lib_unreachable", code(listOf("http://127.0.0.1:1"), "pw"))
        } finally {
            srv.stop(0)
        }
    }

    @Test fun resumeFromServers() {
        val srv = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
        fun reply(ex: com.sun.net.httpserver.HttpExchange, code: Int, body: String) {
            val b = body.toByteArray()
            ex.sendResponseHeaders(code, if (b.isEmpty()) -1 else b.size.toLong())
            if (b.isNotEmpty()) ex.responseBody.use { it.write(b) } else ex.close()
        }
        srv.createContext("/UserItems/Resume") { ex -> reply(ex, 404, "") } // starszy serwer – zapasowy adres
        srv.createContext("/Users/u1/Items/Resume") { ex ->
            reply(ex, 200, """{"Items":[{"Id":"e1","Name":"Pilot","Type":"Episode","SeriesName":"Fargo","SeriesId":"s9","SeriesPrimaryImageTag":"t","ParentIndexNumber":1,"IndexNumber":2,"RunTimeTicks":36000000000,"UserData":{"PlaybackPositionTicks":9000000000,"PlayedPercentage":25.0,"LastPlayedDate":"2026-12-10T20:00:00.0000000Z"}}]}""")
        }
        srv.createContext("/library/onDeck") { ex ->
            if (ex.requestHeaders.getFirst("X-Plex-Token") != "ptok") reply(ex, 401, "")
            else reply(ex, 200, """{"MediaContainer":{"Metadata":[{"type":"movie","ratingKey":"5","title":"Dune","year":2021,"viewOffset":600000,"duration":3000000,"lastViewedAt":1797000000,"thumb":"/t/5"},{"type":"track","ratingKey":"6","title":"x"}]}}""")
        }
        srv.start()
        try {
            val base = "http://127.0.0.1:${srv.address.port}"
            val lib = MediaLibrary(okhttp3.OkHttpClient())
            val got = kotlinx.coroutines.runBlocking {
                lib.resume(listOf(
                    LibServer("jellyfin", listOf("http://127.0.0.1:1", base), LibAuth("jellyfin", "tok", "u1", "srv")),
                    LibServer("plex", listOf(base), LibAuth("plex", "ptok", machine = "m9")),
                ))
            }
            val ep = got.getValue("jellyfin").single().item
            assertEquals(ContinueItem("jellyfin:e1", "jellyfin", "Fargo", "S1 · E2 · Pilot", "$base/Items/s9/Images/Primary?fillHeight=300&quality=80",
                "$base/web/#/details?id=e1&serverId=srv", 0.25, java.time.Instant.parse("2026-12-10T20:00:00Z").toEpochMilli()), ep)
            val mv = got.getValue("plex").single()
            assertEquals(listOf("plex:5", "Dune", "2021"), listOf(mv.item.key, mv.item.title, mv.item.subtitle))
            assertEquals(600000L, mv.lib.offsetMs)
            assertEquals(0.2, mv.item.progress!!, 1e-9)
            assertEquals(1797000000000L, mv.item.updatedAt)
            assertEquals(base, mv.lib.base)
            // Zły token – serwer pominięty.
            val none = kotlinx.coroutines.runBlocking { lib.resume(listOf(LibServer("plex", listOf(base), LibAuth("plex", "zly", machine = "m")))) }
            assertTrue(none.isEmpty())
        } finally {
            srv.stop(0)
        }
    }

    @Test fun continueListWithLibrary() {
        fun rec(k: String, v: kotlinx.serialization.json.JsonElement?) = Rec(k, v, t = 1)
        val h = Json.parseToJsonElement("""{"serviceId":"netflix","url":"https://www.netflix.com/watch/1","title":"Film","position":600,"duration":3600,"updatedAt":100}""")
        val lib = listOf(
            ContinueItem("jellyfin:e1", "jellyfin", "Fargo", null, null, "http://nas:8096/web/#/details?id=e1", 0.3, 200),
            ContinueItem("jellyfin:e2", "jellyfin", "Ukryty", null, null, "http://nas:8096/web/#/details?id=e2", 0.3, 50),
        )
        val recs = mapOf("c:netflix:x" to rec("c:netflix:x", h), "h:jellyfin:e2" to rec("h:jellyfin:e2", JsonPrimitive(60)))
        assertEquals(listOf("jellyfin:e1", "netflix:x"), CloudRecords.continueList(recs, library = lib).map { it.key })
        val off = recs + ("s:continueAccount:jellyfin" to rec("s:continueAccount:jellyfin", JsonPrimitive(false)))
        assertEquals(listOf("netflix:x"), CloudRecords.continueList(off, library = lib).map { it.key })
    }
}
