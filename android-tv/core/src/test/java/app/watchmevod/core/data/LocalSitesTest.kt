// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalSitesTest {
    private fun tmp() = java.io.File.createTempFile("wmv-sites", ".json").apply { delete(); deleteOnExit() }

    @Test
    fun savesEditsAndRemovesSitesOnTheDevice() {
        val f = tmp()
        val a = LocalSites(f)
        a.put(LocalSites.Site("site-0a1b2c3d4e", "Arte", "https://www.arte.tv/", "#7C4DFF"))
        a.put(LocalSites.Site("site-1111111111", "TVP", "https://vod.tvp.pl/", "#00A8E1"))
        a.put(LocalSites.Site("site-0a1b2c3d4e", "Arte PL", "https://www.arte.tv/pl/", "#7C4DFF", "https://www.arte.tv/apple-touch-icon.png"))
        // Nowy obiekt czyta z pliku – zapis przetrwał ponowne uruchomienie.
        val b = LocalSites(f).services()
        assertEquals(listOf("TVP", "Arte PL"), b.map { it.name })
        assertTrue(b.all { it.custom })
        assertEquals("https://www.arte.tv/apple-touch-icon.png", b.last().logoUrl)
        LocalSites(f).remove("site-1111111111")
        assertEquals(listOf("site-0a1b2c3d4e"), LocalSites(f).all().map { it.id })
    }

    @Test
    fun ignoresBadEntriesAndClears() {
        val f = tmp()
        f.writeText("""[{"id":"site-abcdef1234","name":"Ok","url":"https://ok.example/","color":"#7C4DFF"},
            {"id":"zle","name":"Zły id","url":"https://x.example/","color":"#7C4DFF"},
            {"id":"site-abcdef9999","name":"Skrypt","url":"javascript:alert(1)","color":"#7C4DFF"}]""")
        val s = LocalSites(f)
        assertEquals(listOf("Ok"), s.all().map { it.name })
        s.clear()
        assertTrue(s.all().isEmpty())
        assertFalse(f.exists())
        assertTrue(LocalSites(tmp()).all().isEmpty())
    }

    @Test
    fun readsSitesFromTheComputer() {
        val list = SyncClient(okhttp3.OkHttpClient()).parseSites(
            """{"items":[{"id":"site-0a1b2c3d4e","name":" Arte ","url":"https://www.arte.tv/","color":"zly","icon":"javascript:x"},
                {"id":"site-1111111111","name":"Skrypt","url":"file:///etc/passwd","color":"#7C4DFF"},
                {"id":"site-2222222222","name":"TVP","url":"https://vod.tvp.pl/","color":"#00A8E1","icon":"https://vod.tvp.pl/i.png","extra":1}]}""",
        )
        assertEquals(listOf("Arte", "TVP"), list.map { it.name })
        assertEquals("#7C4DFF", list[0].color)
        assertEquals(null, list[0].icon)
        assertEquals("https://vod.tvp.pl/i.png", list[1].icon)
        val f = tmp()
        LocalSites(f).replace(list)
        assertTrue(LocalSites(f).services(fromPc = true).all { it.fromPc && it.custom })
    }
}
