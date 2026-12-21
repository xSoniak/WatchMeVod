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
    /** Tylko polskie produkcje (JustWatch productionCountries = PL); filtr widać tylko w polskim interfejsie. */
    val polish: Boolean = false,
) {
    val key: String get() = "$type|${genres.sorted().joinToString(",")}|$years|$length|$subscriptionOnly" + if (polish) "|pl" else ""

    /** Bez filtra „Tylko polskie”, gdy interfejs nie jest po polsku (przełącznika wtedy nie widać). */
    fun forLanguage(lang: String): TonightFilter = if (polish && lang != "pl") copy(polish = false) else this
}

/** Próg jakości JustWatch: najniższa ocena IMDb i liczba głosów (serial – połowa głosów). */
data class TonightQuality(val score: Double, val votes: Int)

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

    /** Ile kart w talii (ustawienie telefonu), domyślnie 5. */
    val COUNTS: List<Int> = listOf(3, 5, 10, 15)
    const val DEFAULT_COUNT = 5

    /**
     * Progi jakości po kolei: najpierw dobrze oceniane i znane (IMDb ≥ 6,5, ≥ 20 tys. głosów), gdy to za mało –
     * łagodniej (≥ 6,0, ≥ 3 tys.), na końcu bez progu. Dzięki temu losowanie nie podsuwa tytułów, których nikt nie zna.
     */
    val QUALITY: List<TonightQuality?> = listOf(TonightQuality(6.5, 20_000), TonightQuality(6.0, 3_000), null)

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
    fun filterJson(f: TonightFilter, shortNames: List<String>, withGenres: Boolean, quality: TonightQuality? = null): JsonObject = buildJsonObject {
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
        if (f.polish) putJsonArray("productionCountries") { add("PL") }
        if (f.type == "MOVIE") runtimeRange(f.length)?.let { r -> putJsonObject("runtime") { put("min", r.first); put("max", r.last) } }
        quality?.let { q ->
            putJsonObject("imdbScore") { put("min", q.score) }
            putJsonObject("imdbVotes") { put("min", if (f.type == "SHOW") q.votes / 2 else q.votes) }
        }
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
        if (f.type == "MOVIE" && !t.isShow) runtimeRange(f.length)?.let { r -> val m = t.runtime; if (m != null && m !in r) return false }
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

    /** Słowa, które nie wyróżniają serii (przedimki i spójniki w kilku językach). */
    private val STOP = setOf("the", "a", "an", "of", "and", "i", "w", "na", "z", "do", "der", "die", "das", "le", "la", "de", "el")

    /** Tytuł jako słowa: małe litery, bez polskich znaków i interpunkcji, bez przedimka na początku. */
    internal fun words(title: String?): List<String> {
        if (title.isNullOrBlank()) return emptyList()
        val plain = java.text.Normalizer.normalize(title.lowercase(), java.text.Normalizer.Form.NFD)
            .replace(Regex("\\p{M}+"), "").replace('ł', 'l')
        val w = plain.split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
        return if (w.size > 1 && w[0] in setOf("the", "a", "an")) w.drop(1) else w
    }

    /**
     * Czy dwa tytuły to części jednej serii: wspólny początek z co najmniej dwoma znaczącymi słowami
     * („Harry Potter i …”, „Igrzyska śmierci: …”) albo cały krótszy tytuł jest początkiem dłuższego
     * („Shrek” i „Shrek 2”, „Diuna” i „Diuna: Część druga”).
     */
    internal fun sameSeries(x: List<String>, y: List<String>): Boolean {
        if (x.isEmpty() || y.isEmpty()) return false
        var k = 0
        while (k < x.size && k < y.size && x[k] == y[k]) k++
        if (k == 0) return false
        val significant = x.take(k).count { it !in STOP && it.length >= 3 }
        if (significant >= 2) return true
        return (k == x.size || k == y.size) && x[0].length >= 4 && x[0] !in STOP
    }

    private fun names(t: Title) = listOf(words(t.title), words(t.originalTitle)).filter { it.isNotEmpty() }.distinct()

    fun sameSeries(a: Title, b: Title): Boolean = names(a).any { x -> names(b).any { y -> sameSeries(x, y) } }

    /**
     * Dla dwojga: propozycje podobne do wpisanych filmów, ale **bez innych części tych samych serii**
     * ([seeds] – wpisane tytuły) i najwyżej jeden tytuł z jednej serii. Kolejność:
     * 1) tytuły z obu list „podobne” (wyżej te wysoko na obu),
     * 2) tytuły, które mają wspólny gatunek z każdym z wpisanych filmów,
     * 3) reszta na zmianę z jednej i drugiej listy.
     * Karty z grup 1 i 2 są oznaczone „Pasuje obojgu”. Tytuły z [skip] (już pokazane przy tej parze)
     * idą dopiero wtedy, gdy nowych jest za mało – kolejne „Pokaż inne” daje inne propozycje.
     */
    fun pair(
        a: List<Title>, b: List<Title>, f: TonightFilter, mine: Set<String>, exclude: Set<String>,
        n: Int = 5, seeds: List<Title> = emptyList(), skip: Set<String> = emptySet(),
    ): List<TonightCard> {
        fun clean(list: List<Title>) = list
            .filter { it.id !in exclude && keep(it, f, mine) && seeds.none { s -> sameSeries(it, s) } }
            .distinctBy { it.id }
        val okA = clean(a)
        val okB = clean(b)
        val posA = okA.withIndex().associate { it.value.id to it.index }
        val posB = okB.withIndex().associate { it.value.id to it.index }
        val gA = seeds.getOrNull(0)?.genres.orEmpty().toSet()
        val gB = seeds.getOrNull(1)?.genres.orEmpty().toSet()
        fun fitsBoth(t: Title) = gA.isNotEmpty() && gB.isNotEmpty() && t.genres.any { it in gA } && t.genres.any { it in gB }

        val inBoth = okA.filter { it.id in posB }.sortedBy { (posA[it.id] ?: 0) + (posB[it.id] ?: 0) }
        val alternating = buildList {
            val ia = okA.iterator()
            val ib = okB.iterator()
            var turnA = true
            while (ia.hasNext() || ib.hasNext()) {
                add((if (turnA && ia.hasNext() || !ib.hasNext()) ia else ib).next())
                turnA = !turnA
            }
        }
        val out = LinkedHashMap<String, TonightCard>()
        fun take(list: List<Title>, both: Boolean) {
            for (t in list) {
                if (out.size >= n) return
                if (t.id in out || out.values.any { sameSeries(it.title, t) }) continue
                out[t.id] = TonightCard(t, both = both, offer = bestOffer(t, mine, f.subscriptionOnly))
            }
        }
        for (fresh in listOf(true, false)) {
            fun pass(list: List<Title>) = if (fresh) list.filter { it.id !in skip } else list
            take(pass(inBoth), true)
            take(pass(alternating.filter { fitsBoth(it) }), true)
            take(pass(alternating), false)
        }
        return out.values.toList()
    }
}
