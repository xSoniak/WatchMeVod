// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

/** Rodzaj oferty – kolejność jak w wersji na komputer. */
enum class Kind(private val en: String) {
    FLATRATE("Subscription"), FREE("Free"), ADS("With ads"), RENT("Rent"), BUY("Buy"), CINEMA("In cinemas");

    val label: String get() = app.watchmevod.core.tr(en)

    companion object {
        fun of(monetizationType: String?): Kind? = when (monetizationType) {
            "FLATRATE" -> FLATRATE
            "FREE" -> FREE
            "ADS" -> ADS
            "RENT" -> RENT
            "BUY" -> BUY
            "CINEMA" -> CINEMA
            else -> null
        }
    }
}

/** Oferta z JustWatch w postaci surowej (pola jak w odpowiedzi API). */
data class RawOffer(
    val monetizationType: String?,
    val presentationType: String?,
    val standardWebURL: String?,
    val technicalName: String?,
    val clearName: String?,
    val icon: String?,
)

/** Jedna pozycja na pakiet i rodzaj, z najlepszą jakością. */
data class Provider(
    val serviceId: String?,
    val name: String,
    val url: String?,
    val iconPath: String?,
    val quality: String?,
)

object Offers {
    private val qualityRank = mapOf("_8K" to 5, "_4K" to 4, "HDR" to 4, "DOLBY_VISION" to 4, "HD" to 3, "SD" to 2, "CANVAS" to 1)
    private val qualityLabel = mapOf("_8K" to "8K", "_4K" to "4K", "HDR" to "HDR", "DOLBY_VISION" to "Dolby Vision", "HD" to "HD", "SD" to "SD")

    /** Najpierw dokładny identyfikator pakietu JustWatch, potem zapasowo nazwa dostawcy. */
    fun matchProvider(services: List<Service>, technicalName: String?, clearName: String?): String? {
        if (!technicalName.isNullOrEmpty()) services.firstOrNull { technicalName in it.justwatch }?.let { return it.id }
        val name = clearName?.trim().orEmpty()
        if (name.isEmpty()) return null
        return services.firstOrNull { s -> s.matchers.any { it.containsMatchIn(name) } }?.id
    }

    fun group(services: List<Service>, offers: List<RawOffer>): Map<Kind, List<Provider>> {
        val out = linkedMapOf<Kind, MutableList<Provider>>()
        val ranks = HashMap<String, Int>()
        val index = HashMap<String, Int>()
        for (o in offers) {
            val kind = Kind.of(o.monetizationType) ?: continue
            val tech = o.technicalName ?: continue
            val key = "$kind:$tech"
            val rank = qualityRank[o.presentationType] ?: 0
            val entry = Provider(
                serviceId = matchProvider(services, tech, o.clearName),
                name = o.clearName ?: tech,
                url = o.standardWebURL?.takeIf { it.startsWith("https://", ignoreCase = true) },
                iconPath = o.icon,
                quality = qualityLabel[o.presentationType],
            )
            val list = out.getOrPut(kind) { mutableListOf() }
            val at = index[key]
            if (at != null) {
                if (rank > (ranks[key] ?: 0)) { list[at] = entry; ranks[key] = rank }
                continue
            }
            index[key] = list.size
            ranks[key] = rank
            list.add(entry)
        }
        return Kind.entries.associateWith { out[it].orEmpty() }
    }

    /** Czy tytuł jest w abonamencie / za darmo na którymś z moich serwisów. */
    fun availableOnMine(groups: Map<Kind, List<Provider>>, mine: Set<String>): Boolean =
        listOf(Kind.FLATRATE, Kind.FREE, Kind.ADS).any { k -> groups[k].orEmpty().any { it.serviceId != null && it.serviceId in mine } }
}
