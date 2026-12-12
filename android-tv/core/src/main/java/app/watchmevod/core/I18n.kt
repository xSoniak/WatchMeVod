// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core

import android.content.Context
import android.os.LocaleList

/**
 * Język interfejsu. Teksty w kodzie są po angielsku i same są kluczami: tr("Search") daje „Szukaj”,
 * gdy język to polski (słownik w Pl.kt). Ustawienie „system” = polski, gdy system jest po polsku,
 * w przeciwnym razie angielski. Wybór zostaje na tym urządzeniu (nie jest synchronizowany).
 * Zmiana języka odtwarza aktywność (recreate), więc ekrany czytają teksty od nowa.
 */
object I18n {
    const val SYSTEM = "system"
    val CHOICES = listOf(SYSTEM, "pl", "en")
    private const val FILE = "ui"
    private const val KEY = "uiLanguage"

    @Volatile
    var lang: String = "en"
        private set

    fun resolve(setting: String?, systemLanguage: String?): String = when (setting) {
        "pl", "en" -> setting
        else -> if (systemLanguage.orEmpty().lowercase().startsWith("pl")) "pl" else "en"
    }

    /** Ustawienie zapisane na urządzeniu: system / pl / en. */
    fun setting(context: Context): String =
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY, SYSTEM) ?: SYSTEM

    /** Wołane w onCreate aktywności, przed setContent. */
    fun init(context: Context) {
        lang = resolve(setting(context), LocaleList.getDefault()[0]?.language)
    }

    fun save(context: Context, setting: String) {
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString(KEY, setting).apply()
        init(context)
    }

    /** Do testów. */
    fun use(l: String) {
        lang = if (l == "pl") "pl" else "en"
    }

    /** Nazwa wyboru w liście: języki we własnym języku, „System” w bieżącym. */
    fun label(choice: String): String = when (choice) {
        "pl" -> "Polski"
        "en" -> "English"
        else -> tr("System")
    }

    internal fun fill(s: String, args: Array<out Pair<String, Any?>>): String {
        if (args.isEmpty()) return s
        var out = s
        for ((k, v) in args) out = out.replace("{$k}", v?.toString().orEmpty())
        return out
    }
}

/** Tekst w bieżącym języku: tr("Connected: {device}", "device" to name). */
fun tr(en: String, vararg args: Pair<String, Any?>): String {
    val hit = if (I18n.lang == "pl") PL[en] ?: en else en
    return I18n.fill(hit, args)
}

/** Liczba mnoga: trn(n, "{n} result", "{n} results"); polski wpis (klucz = forma pojedyncza) ma 3 formy rozdzielone „|”. */
fun trn(n: Int, one: String, many: String, vararg args: Pair<String, Any?>): String {
    val all = arrayOf("n" to n, *args)
    if (I18n.lang != "pl") return I18n.fill(if (n == 1) one else many, all)
    val forms = PL[one]?.split("|")
    if (forms == null || forms.size != 3) return I18n.fill(if (n == 1) one else many, all)
    val k = if (n == 1) 0 else if (n % 10 in 2..4 && (n % 100 < 12 || n % 100 > 14)) 1 else 2
    return I18n.fill(forms[k], all)
}
