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

class WebLoginsTest {
    // Wektor z kodu komputera (desktop/src/main/cloud-sync.js: wrapKey + seal), hasło „test-password-ż”.
    private val vector = Json.parseToJsonElement(
        """{"ring":{"v":1,"salt":"NODU91Mh636kFTJgu5Ivaw","iter":600000,"iv":"hfrOSFk6FiNTblaE","ct":"ipxVfkC-iGOvdkpWM__khan8GhbSSSx3S0_kca4ajcTZI6GzwM6HCHB_6Lpz-KEE"},"x":{"v":1,"iv":"dOvrS3Zn-PoCPnwa","ct":"K-Ku2rVTkVTMpnVvNOuQjVsZuJxs8L8B5UrBDPc79DVihqPEcT2Y0ylGqb_v54e4ddin4upyk8QD9E73PR9L-Luq-VOMO-dGuKmbLwZjmhPm4AfJbxErRTggWgfBF9cEEEgcoI_qcsWHls72bbBjytvqbfLGYJ2yqhzsATVjVHf3SUosaDAPe-U4D8hz85GRMK5QYl_tH8AkcI6QudMF8p5bkN4OvgFR5Oatx7CI7FOOuBgMpV63sBYR1fF5jyrstMYk8FZ8H1JHy2VoEXeI4yYoR7-HAvcDsh6wcojQnbDEE45yUDZsMcV4EF5rJVXNun-YZ63GEty4b2hhC_N6UmMdrp1Bz-uZQzrwOE2k83LFaRNBDOcwIcnjWQgFFnfj_OJdDH0TVPCKhtAr-WTAG4L-H3udq9MzmwiTL2_r2bsijA","at":1}}""",
    ).jsonObject
    private val ring = vector.getValue("ring").jsonObject
    private val sealed = vector.getValue("x").jsonObject

    @Test fun decryptsWhatTheComputerSealed() {
        assertNull(WebCrypto.unwrapKey(ring, "wrong password"))
        val dek = WebCrypto.unwrapKey(ring, "test-password-ż")
        assertNotNull(dek)
        val cookies = WebCrypto.cookies(dek!!, "site-0a1b2c3d4e", sealed)!!
        assertEquals(listOf("sid", "pref"), cookies.map { it.name })
        // Inny identyfikator (AAD) – odszyfrowanie się nie udaje.
        assertNull(WebCrypto.cookies(dek, "site-ffffffffff", sealed))

        val sid = cookies[0]
        assertEquals("https://example.org/", sid.url)
        assertEquals("sid=abc123; Path=/; Domain=.example.org; Expires=Tue, 1 Jan 2030 00:00:00 GMT; Secure; HttpOnly; SameSite=Lax", sid.header())
        val pref = cookies[1]
        assertEquals("https://www.example.org/app", pref.url)
        assertEquals("pref=dark; Path=/app; Secure", pref.header())
    }

    @Test fun signedInCheckLikeDesktop() {
        fun c(name: String, http: Boolean) = WebCookie(domain = ".example.org", name = name, value = "1", secure = true, httpOnly = http)
        val remote = listOf(c("a", true), c("b", true), c("c", true), c("d", true), c("e", true), c("ui", false))
        assertTrue(WebCrypto.alreadySignedIn(remote) { setOf("a", "b", "c", "d") })
        assertFalse(WebCrypto.alreadySignedIn(remote) { setOf("a", "ui") })
        assertFalse(WebCrypto.alreadySignedIn(listOf(c("ui", false))) { emptySet() })
    }
}
