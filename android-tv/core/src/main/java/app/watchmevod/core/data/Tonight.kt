// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * Kryteria zakładki „Na wieczór”. Wartości są kodami (nie tekstem), żeby dało się je
 * zapamiętać i przekazać serwerowi bez tłumaczenia.
 * type: MOVIE | SHOW | BOTH; years: any | 2020 | 2010 | 2000 | 1990 | old; length: any | 90 | 120 | long.
 */
data class TonightFilter(
    val type: String = "MOVIE",
    val genres: Set<String> = emptySet(),
    val years: String = "any",
    val length: String = "any",
    val subscriptionOnly: Boolean = true,
) {
    val key: String get() = "$type|${genres.sorted().joinToString(",")}|$years|$length|$subscriptionOnly"
}

/** Karta w talii: tytuł, czy pasuje do obu wpisanych filmów (tryb „dla dwojga”) i oferta do otwarcia. */
data class TonightCard(val title: Title, val both: Boolean = false, val offer: Provider? = null)

object Tonight {
    /** Gatunki JustWatch (shortName) z angielską nazwą – klucz tłumaczenia. */
    val GENRES: List<Pair<String, String>> = listOf(
        "act" to "Action", "cmy" to "Comedy", "drm" to "Drama", "trl" to "Thriller", "crm" to "Crime",
        "scf" to "Sci-fi", "fnt" to "Fantasy", "hrr" to "Horror", "rma" to "Romance", "ani" to "Animation",
        "fml" to "Family", "doc" to "Documentary", "hst" to "History", "war" to "War", "msc" to "Music",
        "spt" to "Sport", "wsn" to "Western",
    )
    val TYPES: List<Pair<String, String>> = listOf("MOVIE" to "Movies", "SHOW" to "TV series", "BOTH" to "Movies and series")
    val YEARS: List<Pair<String, String>> = listOf(
        "any" to "Any year", "2020" to "2020 and newer", "2010" to "2010–2019", "2000" to "2000–2009",
        "1990" to "1990–1999", "old" to "Before 1990",
    )
    val LENGTHS: List<Pair<String, String>> = listOf(
        "any" to "Any length", "90" to "Up to 90 min", "120" to "Up to 2 h", "long" to "Over 2 h",
    )

    /** Rodzaje ofert „w cenie” (abonament i za darmo) oraz wszystkie, gdy wolno też wypożyczyć/kupić. */
    private val INCLUDED = listOf(Kind.FLATRATE, Kind.FREE, Kind.ADS)
    private val PAID = listOf(Kind.RENT, Kind.BUY)

    fun kinds(subscriptionOnly: Boolean): List<Kind> = if (subscriptionOnly) INCLUDED else INCLUDED + PAID

    /** Zakres lat produkcji dla kodu [years]; null = dowolne. */
    fun yearRange(years: String): IntRange? = when (years) {
        "2020" -> 2020..2100
        "2010" -> 2010..2019
        "2000" -> 2000..2009
        "1990" -> 1990..1999
        "old" -> 1880..1989
        else -> null
    }

    /** Zakres długości w minutach (tylko filmy); null = dowolna. */
    fun runtimeRange(length: String): IntRange? = when (length) {
        "90" -> 1..90
        "120" -> 1..120
        "long" -> 121..1000
        else -> null
    }

    /** TitleFilter dla JustWatch. [shortNames] to kody pakietów moich platform (np. nfx). */
    fun filterJson(f: TonightFilter, shortNames: List<String>, withGenres: Boolean): JsonObject = buildJsonObject {
        putJsonArray("objectTypes") {
            when (f.type) {
                "SHOW" -> add("SHOW")
                "BOTH" -> { add("MOVIE"); add("SHOW") }
                else -> add("MOVIE")
            }
        }
        putJsonArray("packages") { shortNames.distinct().sorted().forEach { add(it) } }
        putJsonArray("monetizationTypes") { kinds(f.subscriptionOnly).forEach { add(it.name) } }
        if (withGenres && f.genres.isNotEmpty()) putJsonArray("genres") { f.genres.sorted().forEach { add(it) } }
        yearRange(f.years)?.let { r -> putJsonObject("releaseYear") { put("min", r.first); put("max", r.last) } }
        if (f.type == "MOVIE") runtimeRange(f.length)?.let { r -> putJsonObject("runtime") { put("min", r.first); put("max", r.last) } }
    }

    /**
     * Najlepsza oferta na moich platformach: najpierw abonament, potem za darmo, z reklamami,
     * (gdy wolno) wypożyczenie i kupno. null = tytułu nie ma u mnie – nie trafia do talii.
     */
    fun bestOffer(t: Title, mine: Set<String>, subscriptionOnly: Boolean): Provider? {
        for (k in kinds(subscriptionOnly)) {
            t.providers[k].orEmpty().firstOrNull { it.serviceId != null && it.serviceId in mine }?.let { return it }
        }
        return null
    }

    /** Czy tytuł spełnia kryteria po stronie aplikacji (platformy, długość filmu, lata). */
    fun keep(t: Title, f: TonightFilter, mine: Set<String>): Boolean {
        if (bestOffer(t, mine, f.subscriptionOnly) == null) return false
        when (f.type) {
            "MOVIE" -> if (t.isShow) return false
            "SHOW" -> if (!t.isShow) return false
        }
        if (!t.isShow) runtimeRange(f.length)?.let { r -> val m = t.runtime; if (m != null && m !in r) return false }
        yearRange(f.years)?.let { r -> val y = t.year.toIntOrNull(); if (y != null && y !in r) return false }
        return true
    }

    /** Talia z losowania: przesiane tytuły, najwyżej [n]. */
    fun deck(found: List<Title>, f: TonightFilter, mine: Set<String>, n: Int = 5, skip: Set<String> = emptySet()): List<TonightCard> =
        found.asSequence()
            .filter { it.id !in skip && keep(it, f, mine) }
            .distinctBy { it.id }
            .take(n)
            .map { TonightCard(it, offer = bestOffer(it, mine, f.subscriptionOnly)) }
            .toList()

    /**
     * Dla dwojga: najpierw tytuły podobne do obu filmów (wyżej te, które są wysoko na obu listach),
     * potem na zmianę z jednej i drugiej listy. Bez samych wpisanych filmów.
     */
    fun pair(a: List<Title>, b: List<Title>, f: TonightFilter, mine: Set<String>, exclude: Set<String>, n: Int = 5): List<TonightCard> {
        val okA = a.filter { it.id !in exclude && keep(it, f, mine) }.distinctBy { it.id }
        val okB = b.filter { it.id !in exclude && keep(it, f, mine) }.distinctBy { it.id }
        val posA = okA.withIndex().associate { it.value.id to it.index }
        val posB = okB.withIndex().associate { it.value.id to it.index }
        val both = okA.filter { it.id in posB }.sortedBy { (posA[it.id] ?: 0) + (posB[it.id] ?: 0) }
        val out = LinkedHashMap<String, TonightCard>()
        for (t in both) if (out.size < n) out[t.id] = TonightCard(t, both = true, offer = bestOffer(t, mine, f.subscriptionOnly))
        val ia = okA.iterator()
        val ib = okB.iterator()
        var turnA = true
        while (out.size < n && (ia.hasNext() || ib.hasNext())) {
            val it = if (turnA && ia.hasNext() || !ib.hasNext()) ia else ib
            turnA = !turnA
            val t = it.next()
            if (t.id !in out) out[t.id] = TonightCard(t, offer = bestOffer(t, mine, f.subscriptionOnly))
        }
        return out.values.toList()
    }
}
