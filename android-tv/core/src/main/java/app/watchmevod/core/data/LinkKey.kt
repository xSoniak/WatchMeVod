// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import java.math.BigInteger
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Klucz konta dla urządzenia łączonego kodem (shared/sync-protocol-v2.md, „Łączenie kodem”).
 *
 * Telewizor przy `/v2/link/start` wysyła jednorazowy klucz publiczny X25519. Zatwierdzający (telefon, komputer,
 * panel), który zna klucz konta, szyfruje go pod ten klucz: X25519 → HKDF-SHA256 (sól = epk‖pub,
 * info „wmv-link-key v1”) → AES-256-GCM z AAD „wmv-link-key:<kod>”. Serwer tylko przekazuje kopertę.
 * X25519 według RFC 7748 na BigInteger, bo Android ma XDH dopiero od API 33. Te same obliczenia są w
 * server/web/wmv-crypto.js i desktop/src/main/cloud-sync.js (testy na wektorach RFC w obu).
 */
object LinkKey {
    private val P: BigInteger = BigInteger.ONE.shiftLeft(255).subtract(BigInteger.valueOf(19))
    private val A24: BigInteger = BigInteger.valueOf(121665)
    private const val INFO = "wmv-link-key v1"
    private val rnd = SecureRandom()
    private val BASE = ByteArray(32).also { it[0] = 9 }
    private val enc = Base64.getUrlEncoder().withoutPadding()
    private fun unb64u(s: String): ByteArray = Base64.getUrlDecoder().decode(s.trimEnd('='))

    class Pair(val priv: ByteArray, val pub: String)

    fun keyPair(): Pair {
        val priv = ByteArray(32).also(rnd::nextBytes)
        return Pair(priv, enc.encodeToString(x25519(priv, BASE)))
    }

    private fun le(b: ByteArray) = BigInteger(1, b.reversedArray())

    private fun toLe(n: BigInteger): ByteArray {
        val be = n.toByteArray().let { if (it.size > 32) it.copyOfRange(it.size - 32, it.size) else it }
        val out = ByteArray(32)
        for (i in be.indices) out[i] = be[be.size - 1 - i]
        return out
    }

    fun x25519(k: ByteArray, u: ByteArray): ByteArray {
        val kb = k.copyOf()
        kb[0] = (kb[0].toInt() and 248).toByte()
        kb[31] = ((kb[31].toInt() and 127) or 64).toByte()
        val ub = u.copyOf()
        ub[31] = (ub[31].toInt() and 127).toByte()
        val n = le(kb)
        val x1 = le(ub).mod(P)
        var x2 = BigInteger.ONE
        var z2 = BigInteger.ZERO
        var x3 = x1
        var z3 = BigInteger.ONE
        var swap = false
        for (t in 254 downTo 0) {
            val kt = n.testBit(t)
            if (swap xor kt) {
                x2 = x3.also { x3 = x2 }
                z2 = z3.also { z3 = z2 }
            }
            swap = kt
            val a = x2.add(z2).mod(P)
            val aa = a.multiply(a).mod(P)
            val b = x2.subtract(z2).mod(P)
            val bb = b.multiply(b).mod(P)
            val e = aa.subtract(bb).mod(P)
            val c = x3.add(z3).mod(P)
            val d = x3.subtract(z3).mod(P)
            val da = d.multiply(a).mod(P)
            val cb = c.multiply(b).mod(P)
            x3 = da.add(cb).pow(2).mod(P)
            z3 = x1.multiply(da.subtract(cb).pow(2)).mod(P)
            x2 = aa.multiply(bb).mod(P)
            z2 = e.multiply(aa.add(A24.multiply(e))).mod(P)
        }
        if (swap) {
            x2 = x3.also { x3 = x2 }
            z2 = z3.also { z3 = z2 }
        }
        return toLe(x2.multiply(z2.modPow(P.subtract(BigInteger.valueOf(2)), P)).mod(P))
    }

    private fun hmac(key: ByteArray, msg: ByteArray): ByteArray =
        Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(msg) }

    fun hkdf32(ikm: ByteArray, salt: ByteArray, info: ByteArray): ByteArray = hmac(hmac(salt, ikm), info + byteArrayOf(1))

    private fun kek(shared: ByteArray, epk: ByteArray, pub: ByteArray): ByteArray {
        require(shared.any { it != 0.toByte() }) { "bad_pub" }
        return hkdf32(shared, epk + pub, INFO.toByteArray())
    }

    /** Koperta dla urządzenia z kluczem publicznym [pubB64] (z `/v2/link/check`). */
    fun seal(dek: ByteArray, pubB64: String, userCode: String): JsonObject {
        val pub = unb64u(pubB64)
        require(pub.size == 32) { "bad_pub" }
        val e = ByteArray(32).also(rnd::nextBytes)
        val epk = x25519(e, BASE)
        val iv = ByteArray(12).also(rnd::nextBytes)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(kek(x25519(e, pub), epk, pub), "AES"), GCMParameterSpec(128, iv))
        c.updateAAD("wmv-link-key:$userCode".toByteArray())
        val ct = c.doFinal(dek)
        return buildJsonObject {
            put("v", 1)
            put("epk", enc.encodeToString(epk))
            put("iv", enc.encodeToString(iv))
            put("ct", enc.encodeToString(ct))
        }
    }

    /** Klucz konta z koperty; null, gdy jej nie ma albo się nie otwiera. */
    fun open(priv: ByteArray, env: JsonObject?, userCode: String): ByteArray? = runCatching {
        if (env == null || (env["v"] as? JsonPrimitive)?.intOrNull != 1) return null
        fun str(k: String) = (env[k] as? JsonPrimitive)?.contentOrNull!!
        val epk = unb64u(str("epk"))
        val pub = x25519(priv, BASE)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(kek(x25519(priv, epk), epk, pub), "AES"), GCMParameterSpec(128, unb64u(str("iv"))))
        c.updateAAD("wmv-link-key:$userCode".toByteArray())
        c.doFinal(unb64u(str("ct"))).takeIf { it.size == 32 }
    }.getOrNull()
}
