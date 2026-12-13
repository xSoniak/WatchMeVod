// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SitesTest {
    @Test fun sameRulesAsComputer() {
        // Wartości z desktop/src/main/sites.js (normalizeSiteUrl, nameFromUrl, colorFor).
        val cases = listOf(
            listOf("arte.tv/pl", "https://arte.tv/pl", "Arte", "#F47521"),
            listOf("https://www.arte.tv/pl/", "https://www.arte.tv/pl/", "Arte", "#F47521"),
            listOf("HTTPS://Example.COM", "https://example.com/", "Example", "#E50914"),
            listOf("http://localhost:8080/x?y=1#z", "http://localhost:8080/x?y=1#z", "Localhost", "#00A8E1"),
        )
        for ((typed, url, name, color) in cases) {
            assertEquals(typed, url, Sites.normalizeUrl(typed))
            assertEquals(name, Sites.nameFromUrl(url))
            assertEquals(color, Sites.colorFor(url))
        }
        for (bad in listOf("ftp://a.b", "user:pw@site.com", "https://user:pw@site.com/", "nodot", "a b.com", "", "javascript:alert(1)")) {
            assertNull(bad, Sites.normalizeUrl(bad))
        }
        assertTrue(Regex("^site-[0-9a-f]{10}$").matches(Sites.newId()))
        assertEquals("TVP", Sites.cleanName("  T\u0007VP  "))
    }

    @Test fun phoneSiteGoesToServerAndBack() {
        val file = File.createTempFile("cloud", ".json").apply { deleteOnExit(); writeText("""{"urls":["http://127.0.0.1:1"],"token":"t","deviceId":"phone"}""") }
        val cloud = CloudSync(okhttp3.OkHttpClient(), file)
        cloud.putSite("site-0a1b2c3d4e", "Arte", "https://arte.tv/pl", "#F47521")
        // Od razu widoczna lokalnie, czeka w kolejce na wysłanie.
        assertEquals(listOf("Arte"), cloud.customSites().map { it.name })
        assertEquals(listOf("s:site:site-0a1b2c3d4e"), cloud.data.pending.map { it.k })
        cloud.removeSite("site-0a1b2c3d4e")
        assertTrue(cloud.customSites().isEmpty())
        assertEquals(1, cloud.data.pending.size)
        assertTrue(cloud.data.pending.single().del)
        // Kolejka przetrwa ponowne uruchomienie aplikacji.
        assertEquals(1, CloudSync(okhttp3.OkHttpClient(), file).data.pending.size)
    }
}
