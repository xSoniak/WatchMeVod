// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import java.io.File
import java.security.KeyStore
import java.text.Normalizer
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/*
 * Logowania do stron z komputera na telewizorze (shared/sync-protocol-v2.md, „Logowania do serwisów”).
 * Klucz danych konta jest zapakowany hasłem (PBKDF2-SHA256 + AES-256-GCM, AAD „wmv-keyring”),
 * rekord x:<id> to AES-256-GCM(klucz danych, JSON listy ciasteczek, AAD „x:<id>”) – jak desktop/src/main/cloud-sync.js.
 */

private val HTTP_DATE: DateTimeFormatter = DateTimeFormatter.RFC_1123_DATE_TIME.withZone(ZoneOffset.UTC)

/** Ciasteczko w formacie, w jakim wysyła je komputer (Electron). */
@Serializable
data class WebCookie(
    val domain: String,
    val hostOnly: Boolean = false,
    val path: String? = "/",
    val name: String,
    val value: String,
    val secure: Boolean = false,
    val httpOnly: Boolean = false,
    val expirationDate: Double? = null,
    val sameSite: String? = null,
) {
    val host: String get() = domain.removePrefix(".")

    /** Adres, pod którym ustawia się ciasteczko (CookieManager.setCookie). */
    val url: String get() = "http${if (secure) "s" else ""}://$host${path ?: "/"}"

    /** Nagłówek Set-Cookie dla CookieManager. */
    fun header(): String = buildString {
        append(name).append('=').append(value)
        append("; Path=").append(path ?: "/")
        if (!hostOnly) append("; Domain=").append(domain)
        expirationDate?.let { append("; Expires=").append(HTTP_DATE.format(Instant.ofEpochMilli((it * 1000).toLong()))) }
        if (secure) append("; Secure")
        if (httpOnly) append("; HttpOnly")
        when (sameSite) {
            "lax" -> append("; SameSite=Lax")
            "strict" -> append("; SameSite=Strict")
            "no_restriction" -> append("; SameSite=None")
        }
    }
}

object WebCrypto {
    private val json = Json { ignoreUnknownKeys = true }
    private fun unb64u(s: String): ByteArray = Base64.getUrlDecoder().decode(s.trimEnd('='))
    private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull

    fun deriveKek(password: String, salt: ByteArray, iter: Int): ByteArray {
        val spec = PBEKeySpec(Normalizer.normalize(password, Normalizer.Form.NFC).toCharArray(), salt, iter, 256)
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    /** AES-256-GCM: `ct` ma na końcu 16-bajtowy znacznik. Wyjątek przy złym kluczu albo zmienionych danych. */
    fun open(key: ByteArray, iv: String, ct: String, aad: String): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, unb64u(iv)))
        c.updateAAD(aad.toByteArray())
        return c.doFinal(unb64u(ct))
    }

    private fun b64u(b: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(b)

    /** AES-256-GCM jak desktop seal(): { v: 1, iv, ct } (ct ze znacznikiem na końcu). */
    fun seal(key: ByteArray, plain: ByteArray, aad: String): JsonObject {
        val iv = ByteArray(12).also { java.security.SecureRandom().nextBytes(it) }
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
        c.updateAAD(aad.toByteArray())
        return JsonObject(mapOf("v" to JsonPrimitive(1), "iv" to JsonPrimitive(b64u(iv)), "ct" to JsonPrimitive(b64u(c.doFinal(plain)))))
    }

    /** Nowy klucz danych konta (gdy konto nie ma jeszcze żadnego – np. bez komputera). */
    fun newKey(): ByteArray = ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }

    /** Klucz danych zapakowany hasłem do `PUT /v2/keyring` (desktop wrapKey). */
    fun wrapKey(dek: ByteArray, password: String, iter: Int = 600_000): JsonObject {
        val salt = ByteArray(16).also { java.security.SecureRandom().nextBytes(it) }
        val sealed = seal(deriveKek(password, salt, iter), dek, "wmv-keyring")
        return JsonObject(mapOf("v" to JsonPrimitive(1), "salt" to JsonPrimitive(b64u(salt)), "iter" to JsonPrimitive(iter)) + sealed.filterKeys { it != "v" })
    }

    /** Logowanie do Plex/Jellyfin do rekordu x:lib:<id> (to samo co desktop knownAuth). */
    fun sealLibrary(dek: ByteArray, auth: LibAuth, at: Long): JsonObject {
        val o = buildMap {
            put("kind", JsonPrimitive(auth.kind))
            put("token", JsonPrimitive(auth.token))
            auth.userId?.let { put("userId", JsonPrimitive(it)) }
            auth.serverId?.let { put("serverId", JsonPrimitive(it)) }
            auth.machine?.let { put("machine", JsonPrimitive(it)) }
        }
        val sealed = seal(dek, JsonObject(o).toString().toByteArray(), "x:lib:${auth.kind}")
        return JsonObject(mapOf("v" to JsonPrimitive(1), "at" to JsonPrimitive(at)) + sealed.filterKeys { it != "v" })
    }

    /** Klucz danych z `GET /v2/keyring` i hasła; null przy złym haśle albo nieznanym formacie. */
    fun unwrapKey(ring: JsonObject, password: String): ByteArray? = runCatching {
        if ((ring["v"] as? JsonPrimitive)?.intOrNull != 1) return null
        val iter = (ring["iter"] as? JsonPrimitive)?.intOrNull?.takeIf { it in 1..10_000_000 } ?: return null
        val kek = deriveKek(password, unb64u(ring.str("salt")!!), iter)
        open(kek, ring.str("iv")!!, ring.str("ct")!!, "wmv-keyring").takeIf { it.size == 32 }
    }.getOrNull()

    /** Ciasteczka z rekordu x:<id>; null, gdy nie da się odszyfrować. */
    fun cookies(dek: ByteArray, id: String, sealed: JsonObject): List<WebCookie>? = runCatching {
        if ((sealed["v"] as? JsonPrimitive)?.intOrNull != 1) return null
        val plain = open(dek, sealed.str("iv")!!, sealed.str("ct")!!, "x:$id")
        json.decodeFromString(ListSerializer(WebCookie.serializer()), plain.decodeToString())
            .filter { it.name.isNotEmpty() && it.host.isNotEmpty() && !it.host.contains('/') }
    }.getOrNull()

    /** Logowanie do Plex/Jellyfin z rekordu x:lib:<id> (desktop/src/main/library.js knownAuth). */
    fun libraryLogin(dek: ByteArray, id: String, sealed: JsonObject): LibAuth? = runCatching {
        if ((sealed["v"] as? JsonPrimitive)?.intOrNull != 1) return null
        val o = json.parseToJsonElement(open(dek, sealed.str("iv")!!, sealed.str("ct")!!, "x:lib:$id").decodeToString()) as JsonObject
        val kind = o.str("kind")?.takeIf { it == id } ?: return null
        val token = o.str("token")?.takeIf { it.isNotEmpty() } ?: return null
        LibAuth(kind, token, o.str("userId"), o.str("serverId"), o.str("machine"))
    }.getOrNull()

    /**
     * Czy w przeglądarce jest już to logowanie: ma większość ciasteczek httpOnly z zapisu (jak desktop: has()).
     * [present] = nazwy ciasteczek widoczne pod adresem domeny.
     */
    fun alreadySignedIn(remote: List<WebCookie>, present: (WebCookie) -> Set<String>): Boolean {
        val want = remote.filter { it.httpOnly }
        if (want.isEmpty()) return remote.isNotEmpty() && remote.all { it.name in present(it) }
        return want.count { it.name in present(it) } >= want.size * 0.8
    }
}

/** Klucz danych konta na tym urządzeniu, zaszyfrowany kluczem z Android Keystore (nie wychodzi z urządzenia). */
class KeyVault(private val file: File) {
    private val alias = "wmv-web-logins"

    private fun systemKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(alias, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance("AES", "AndroidKeyStore")
        gen.init(
            android.security.keystore.KeyGenParameterSpec.Builder(alias, android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    fun save(dek: ByteArray) {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, systemKey())
        val tmp = File(file.path + ".tmp")
        try {
            tmp.writeBytes(byteArrayOf(c.iv.size.toByte()) + c.iv + c.doFinal(dek))
            if (!tmp.renameTo(file)) {
                file.delete()
                tmp.renameTo(file)
            }
        } catch (e: Exception) {
            tmp.delete()
            throw e
        }
    }

    fun load(): ByteArray? {
        if (!file.exists()) return null
        return runCatching {
            val b = file.readBytes()
            val n = b[0].toInt() and 0xFF
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, systemKey(), GCMParameterSpec(128, b.copyOfRange(1, 1 + n)))
            c.doFinal(b.copyOfRange(1 + n, b.size))
        }.onFailure {
            // Nieodczytywalny plik (np. po przywróceniu kopii bez klucza z Keystore) – usuń, żeby UI znów pytało o hasło.
            file.delete()
        }.getOrNull()
    }

    fun clear() {
        file.delete()
    }

    fun exists(): Boolean = file.exists()
}
