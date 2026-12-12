// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

/**
 * Tytuł z tekstu udostępnionego przez aplikację serwisu albo przeglądarkę, np.
 * „Obejrzyj „Lupin” w serwisie Netflix: https://…” albo „Sprawdź Auta 3 w Disney+! https://…”.
 */
object SharedText {
    private val url = Regex("""https?://\S+""")
    private val quoted = Regex("""[„"“«»']([^„"”“«»']{2,120})[”"“«»']""")
    private val lead = Regex("""^(obejrzyj|zobacz|sprawdź|sprawdz|oglądaj|ogladaj|watch|check out|look at|i'm watching|oglądam)\s+""", RegexOption.IGNORE_CASE)
    private val tail = Regex("""\s+(w serwisie|w aplikacji|w|na|on|in)\s+[\p{L}+ .]{2,30}$""", RegexOption.IGNORE_CASE)
    private val suffix = Regex("""\s*[-–|]\s*(youtube|netflix|disney\+|hbo max|max|prime video|skyshowtime|player|cda)\s*$""", RegexOption.IGNORE_CASE)

    fun title(text: String?): String? {
        val raw = text?.trim().orEmpty()
        if (raw.isEmpty()) return null
        quoted.find(raw)?.let { return it.groupValues[1].trim().takeIf { t -> t.isNotEmpty() } }
        var t = raw.replace(url, " ").replace(Regex("""\s+"""), " ").trim()
        t = t.trimEnd(':', '!', '.', ',', ' ', '-', '–')
        t = t.replace(lead, "")
        t = t.replace(suffix, "").replace(tail, "")
        t = t.trim().trimEnd(':', '!', '.', ',', ' ', '-', '–')
        return t.take(100).takeIf { it.length >= 2 }
    }
}
