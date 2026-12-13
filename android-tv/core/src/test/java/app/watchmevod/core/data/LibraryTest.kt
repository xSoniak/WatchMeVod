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

    @Test fun bootstrapSetsStorageOnlyWhenMissing() {
        val html = LibraryMatch.bootstrapHtml("http://h/web/#/details?id=1", mapOf("myPlexAccessToken" to "a\"b"))
        assertTrue(html.contains("""if(!localStorage.getItem("myPlexAccessToken"))localStorage.setItem("myPlexAccessToken","a\"b");"""))
        assertTrue(html.contains("""location.replace("http://h/web/#/details?id=1")"""))
    }
}
