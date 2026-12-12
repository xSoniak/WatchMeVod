// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.data

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import androidx.core.graphics.drawable.toBitmap

/** Zainstalowana aplikacja serwisu na telewizorze. */
data class InstalledApp(val packageName: String, val label: String, val banner: Bitmap?)

/**
 * Aplikacje serwisów na Android TV. Serwisy nie działają tu w przeglądarce (DRM i jakość mają tylko
 * ich własne aplikacje), więc WatchMeVod je uruchamia: kafelek = aplikacja, oferta z wyszukiwarki =
 * link do filmu otwarty w aplikacji serwisu.
 */
class Apps(private val context: Context) {
    private val pm: PackageManager get() = context.packageManager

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
            val hit = s.android.packages.firstNotNullOfOrNull { byPkg[it] }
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

    /** Uruchamia aplikację serwisu. false = nie ma jej na telewizorze. */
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

    /** Strona aplikacji w sklepie Google Play (dla niezainstalowanego serwisu). */
    fun openStore(service: Service): Boolean {
        val pkg = service.android.packages.firstOrNull() ?: return false
        return start(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg")))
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
        /** Czy nazwa aplikacji na telewizorze pasuje do serwisu (nazwa albo wyrażenia „match”). */
        fun labelMatches(service: Service, label: String): Boolean {
            val l = label.trim()
            if (l.equals(service.name, ignoreCase = true)) return true
            return service.matchers.any { it.containsMatchIn(l) }
        }
    }
}
