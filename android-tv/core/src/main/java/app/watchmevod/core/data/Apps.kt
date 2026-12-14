// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import androidx.core.graphics.drawable.toBitmap

/** Zainstalowana aplikacja serwisu (na TV `banner` to baner aplikacji, na telefonie jej ikona). */
data class InstalledApp(val packageName: String, val label: String, val banner: Bitmap?)

/**
 * Aplikacje serwisów na Android TV. Serwisy nie działają tu w przeglądarce (DRM i jakość mają tylko
 * ich własne aplikacje), więc WatchMeVod je uruchamia: kafelek = aplikacja, oferta z wyszukiwarki =
 * link do filmu otwarty w aplikacji serwisu.
 */
class Apps(private val context: Context) {
    private val pm: PackageManager get() = context.packageManager

    /** Telewizor (Android TV / Google TV) czy telefon – inne nazwy pakietów aplikacji serwisów. */
    val isTv: Boolean by lazy { pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK) }

    /** Gdzie jest aplikacja – do komunikatów. */
    val deviceName: String get() = if (isTv) app.watchmevod.core.tr("this TV") else app.watchmevod.core.tr("this phone")

    private fun packagesOf(s: Service): List<String> =
        if (isTv) s.android.packages else s.android.phone + s.android.packages

    private data class Launchable(val pkg: String, val label: String)

    private fun launchables(): List<Launchable> {
        val seen = LinkedHashMap<String, Launchable>()
        for (cat in listOf(Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER)) {
            val intent = Intent(Intent.ACTION_MAIN).addCategory(cat)
            for (ri in pm.queryIntentActivities(intent, 0)) {
                val pkg = ri.activityInfo.packageName
                if (pkg == context.packageName || pkg in seen) continue
                seen[pkg] = Launchable(pkg, ri.loadLabel(pm).toString())
            }
        }
        return seen.values.toList()
    }

    /** serviceId -> zainstalowana aplikacja. Najpierw znane pakiety, potem nazwa aplikacji. */
    fun scan(services: List<Service>): Map<String, InstalledApp> {
        val all = launchables()
        val byPkg = all.associateBy { it.pkg }
        val out = LinkedHashMap<String, InstalledApp>()
        val taken = HashSet<String>()
        for (s in services) {
            val hit = packagesOf(s).firstNotNullOfOrNull { byPkg[it] }
                ?: all.firstOrNull { it.pkg !in taken && labelMatches(s, it.label) }
                ?: continue
            taken += hit.pkg
            out[s.id] = InstalledApp(hit.pkg, hit.label, banner(hit.pkg))
        }
        return out
    }

    private fun banner(pkg: String): Bitmap? = runCatching {
        val intent = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg)
        val comp: ComponentName? = intent?.component
        val d = comp?.let { pm.getActivityBanner(it) } ?: pm.getApplicationBanner(pkg)
            ?: comp?.let { pm.getActivityIcon(it) } ?: pm.getApplicationIcon(pkg)
        val w = d.intrinsicWidth.takeIf { it > 0 } ?: 320
        val h = d.intrinsicHeight.takeIf { it > 0 } ?: 180
        d.toBitmap(w, h)
    }.getOrNull()

    /** Uruchamia aplikację serwisu. false = nie ma jej na urządzeniu. */
    fun launch(app: InstalledApp?): Boolean {
        app ?: return false
        val intent = pm.getLeanbackLaunchIntentForPackage(app.packageName) ?: pm.getLaunchIntentForPackage(app.packageName) ?: return false
        return start(intent)
    }

    /**
     * Otwiera adres (np. stronę filmu z JustWatch) w aplikacji serwisu. Aplikacje na TV obsługują
     * swoje linki https (sprawdzone: Netflix, HBO Max, Disney+, Prime, SkyShowtime, Polsat Box Go,
     * YouTube). Gdy aplikacja linku nie przyjmie – otwiera się na stronie głównej.
     */
    fun open(app: InstalledApp?, url: String?): Boolean {
        app ?: return false
        if (url != null && url.startsWith("https://")) {
            val view = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(app.packageName)
            if (view.resolveActivity(pm) != null && start(view)) return true
        }
        return launch(app)
    }

    /** Adres w przeglądarce (własna strona użytkownika). false = brak przeglądarki. */
    fun openWeb(url: String): Boolean =
        (url.startsWith("https://") || url.startsWith("http://")) && start(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE))

    /** Strona aplikacji w sklepie Google Play (dla niezainstalowanego serwisu). */
    fun openStore(service: Service): Boolean {
        val pkg = (if (isTv) service.android.packages else service.android.phone).firstOrNull()
        if (pkg != null) {
            if (start(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg")))) return true
            // Telefon bez Sklepu Play: strona aplikacji w przeglądarce.
            return !isTv && start(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$pkg")))
        }
        // Pakietu na to urządzenie nie znamy – wyszukiwanie w sklepie po nazwie.
        if (isTv) return false
        val q = Uri.encode(service.name)
        return start(Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=$q&c=apps"))) ||
            start(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/search?q=$q&c=apps")))
    }

    /**
     * Pozycja z Twojego Jellyfin w aplikacji Jellyfin na Android TV: StartupActivity z dodatkiem „ItemId”
     * (tak otwiera ją też kanał na ekranie głównym) – strona filmu/odcinka z „Wznów”. Aplikacja musi być
     * zalogowana do tego samego serwera.
     */
    fun openJellyfinItem(itemId: String): Boolean {
        if (!Regex("^[0-9a-fA-F-]{32,36}$").matches(itemId)) return false
        val intent = Intent().setClassName("org.jellyfin.androidtv", "org.jellyfin.androidtv.ui.startup.StartupActivity")
            .putExtra("ItemId", itemId)
        return start(intent)
    }

    /**
     * Pozycja z Twojego Plex w aplikacji Plex na Android TV: ACTION_VIEW z
     * plex://server://<machineIdentifier>/com.plexapp.plugins.library/library/metadata/<ratingKey>.
     * Z offsetMs dochodzi ?viewOffset=…&autoPlay=1 – wznowienie odtwarzania (format z aplikacji z 2025 r.).
     */
    fun openPlexItem(machine: String, ratingKey: String, offsetMs: Long?): Boolean {
        val link = plexLink(machine, ratingKey, offsetMs) ?: return false
        return start(Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage("com.plexapp.android"))
    }

    private fun start(intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }

    companion object {
        /** Czy nazwa aplikacji na urządzeniu pasuje do serwisu (nazwa albo wyrażenia „match”). */
        fun labelMatches(service: Service, label: String): Boolean {
            val l = label.trim()
            if (l.equals(service.name, ignoreCase = true)) return true
            return service.matchers.any { it.containsMatchIn(l) }
        }

        /** Link aplikacji Plex do pozycji z biblioteki; null przy podejrzanych danych z serwera. */
        fun plexLink(machine: String, ratingKey: String, offsetMs: Long?): String? {
            if (!Regex("^[0-9A-Za-z]{8,64}$").matches(machine) || !Regex("^[0-9]{1,12}$").matches(ratingKey)) return null
            val query = offsetMs?.takeIf { it > 0 }?.let { "?viewOffset=$it&autoPlay=1" }.orEmpty()
            return "plex://server://$machine/com.plexapp.plugins.library/library/metadata/$ratingKey$query"
        }
    }
}
