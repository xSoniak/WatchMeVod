// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TranslatorTest {
    private fun node(id: String, pl: String, en: String) = """
        {"node": {"id": "$id", "objectType": "MOVIE",
          "content": {"title": "T$id", "shortDescription": "$pl"},
          "en": {"shortDescription": "$en"}, "offers": []}}
    """.trimIndent()

    @Test
    fun marksDescriptionsJustWatchOnlyHasInEnglish() {
        val data = Json.parseToJsonElement(
            """{"popularTitles": {"edges": [${node("tm1", "Agent dostaje misję.", "An agent gets a mission.")},
              ${node("tm2", "An agent gets a mission.", "An agent gets a mission.")}, ${node("tm3", "", "")}]}}""",
        ).jsonObject
        val pl = JustWatch.parseSearch(data, emptyList(), lang = "pl")
        assertFalse(pl[0].overviewForeign)
        assertTrue(pl[1].overviewForeign)
        assertFalse(pl[2].overviewForeign)
        // Po angielsku angielski opis jest właściwy.
        assertFalse(JustWatch.parseSearch(data, emptyList(), lang = "en")[1].overviewForeign)
        // Nieudane tłumaczenie: pusty opis z flagą -> notka zamiast pustego miejsca.
        assertEquals("", pl[2].overviewText)
        assertTrue(pl[1].copy(overview = "").overviewText.isNotEmpty())
    }

    @Test
    fun readsTranslatorAnswer() {
        val answer = """[[["Agent dostaje ","An agent gets ",null,null,10],["tajną misję.","a secret mission.",null,null,10]],null,"en"]"""
        assertEquals("Agent dostaje tajną misję.", Translator.parse(answer))
        assertNull(Translator.parse("<html>blocked</html>"))
        assertNull(Translator.parse("[[]]"))
    }
}
