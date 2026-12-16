// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.Serializable
import java.io.File
import java.security.MessageDigest

/**
 * Aktualizacje z serwera synchronizacji (`GET /v2/updates/<tv|phone|pc>`): najnowsza wersja,
 * którą administrator wgrał na serwer, z rozmiarem i sumą SHA-256 pliku.
 */
@Serializable
data class UpdateInfo(val app: String = "", val version: String? = null, val size: Long = 0, val sha256: String = "", val name: String = "")

object AppVersions {
    /** Porównanie wersji RR.G.P liczbowo (przyrostki jak „-debug” są pomijane): < 0, gdy [a] starsza od [b]. */
    fun compare(a: String, b: String): Int {
        fun parts(v: String) = v.substringBefore('-').split('.').map { it.toIntOrNull() ?: 0 }
        val x = parts(a)
        val y = parts(b)
        for (i in 0 until 3) {
            val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
            if (d != 0) return d
        }
        return 0
    }

    fun sha256(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { s ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = s.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }
}

/**
 * Instalacja pobranego APK przez systemowy instalator (PackageInstaller). Android zawsze pyta użytkownika
 * („Zaktualizować?”), a za pierwszym razem wymaga zgody na instalowanie aplikacji z WatchMeVod.
 */
object ApkInstaller {
    private const val ACTION = "app.watchmevod.UPDATE_STATUS"

    /** Wynik instalacji z systemu (null = brak wieści); przy sukcesie aplikacja jest zamykana i zastępowana. */
    val failure = MutableStateFlow<String?>(null)

    fun canInstall(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ctx.packageManager.canRequestPackageInstalls()

    /** Ekran systemowy „Instalowanie nieznanych aplikacji” dla WatchMeVod; false, gdy urządzenie go nie ma. */
    fun openPermission(ctx: Context): Boolean = runCatching {
        ctx.startActivity(
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        true
    }.getOrDefault(false)

    fun install(ctx: Context, apk: File) {
        failure.value = null
        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(ctx.packageName)
        params.setSize(apk.length())
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("WatchMeVod.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out, 64 * 1024) }
                session.fsync(out)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
            val status = PendingIntent.getBroadcast(ctx, id, Intent(ctx, StatusReceiver::class.java).setAction(ACTION), flags)
            session.commit(status.intentSender)
        }
    }

    /** Odbiera stan instalacji: prośba o potwierdzenie → systemowe okno; błąd → komunikat w Ustawieniach. */
    class StatusReceiver : BroadcastReceiver() {
        override fun onReceive(ctx: Context, intent: Intent) {
            when (val s = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    @Suppress("DEPRECATION")
                    val confirm = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                    else intent.getParcelableExtra(Intent.EXTRA_INTENT)
                    confirm?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)?.let { runCatching { ctx.startActivity(it) } }
                }
                PackageInstaller.STATUS_SUCCESS -> failure.value = null
                PackageInstaller.STATUS_FAILURE_ABORTED -> failure.value = "aborted"
                else -> failure.value = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "status $s"
            }
        }
    }
}
