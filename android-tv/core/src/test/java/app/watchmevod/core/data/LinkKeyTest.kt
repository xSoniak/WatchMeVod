// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LinkKeyTest {
    private fun h(s: String) = s.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    private val nine = ByteArray(32).also { it[0] = 9 }

    @Test
    fun x25519Rfc7748() {
        val alice = h("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
        val bob = h("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")
        assertEquals("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a", hex(LinkKey.x25519(alice, nine)))
        assertEquals("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f", hex(LinkKey.x25519(bob, nine)))
        assertEquals("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742", hex(LinkKey.x25519(alice, LinkKey.x25519(bob, nine))))
    }

    /** Koperta z komputera (desktop/src/main/cloud-sync.js linkSeal, crypto z Node) otwiera się na TV. */
    @Test
    fun envelopeFromDesktop() {
        val priv = h("a8abababababababababababababababababababababababababababababab6b")
        val env = Json.parseToJsonElement(
            """{"v":1,"epk":"Y0A9vjDVIURMa1kPhN2dEe_1HpYZvQb-TfY6O3aujmo","iv":"UQddG3zQclGjd9qu","ct":"Lc5KL7lhhRChQFl7orXc0ktLYa6jh4GnWq1KCHWZcDQEnKlWy7hbLDlCdXaKRZd0"}""",
        ) as JsonObject
        assertArrayEquals(ByteArray(32) { 7 }, LinkKey.open(priv, env, "ABCD-EFGH"))
        assertNull("inny kod = inna AAD", LinkKey.open(priv, env, "ABCD-EFGX"))
        assertNull(LinkKey.open(priv, null, "ABCD-EFGH"))
    }

    /** Telefon zatwierdza → TV otwiera. */
    @Test
    fun phoneToTv() {
        val tv = LinkKey.keyPair()
        val dek = ByteArray(32) { (it * 3).toByte() }
        val env = LinkKey.seal(dek, tv.pub, "WXYZ-2345")
        assertArrayEquals(dek, LinkKey.open(tv.priv, env, "WXYZ-2345"))
        assertNull(LinkKey.open(LinkKey.keyPair().priv, env, "WXYZ-2345"))
    }
}
