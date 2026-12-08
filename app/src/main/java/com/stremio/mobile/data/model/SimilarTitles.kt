package com.stremio.mobile.data.model

import java.net.URLEncoder

/**
 * "Semelhantes": titles of the same type sharing the genres of the one opened, taken from an
 * installed addon catalog that can filter by genre (Cinemeta's "Popular" when installed), through
 * the standard addon route `/catalog/{type}/{id}/genre={genre}.json`. No other service is used.
 */
object SimilarTitles {
    data class CatalogSource(
        val transportUrl: String,
        val addonId: String,
        val catalogId: String,
        val type: String,
        /** Genres the catalog accepts; empty means any. */
        val genreOptions: List<String>,
        val supportsGenre: Boolean,
        /** Another extra (search…) is mandatory, so a genre alone is not enough. */
        val needsOtherExtra: Boolean,
    )

    private const val CINEMETA = "com.linvo.cinemeta"

    /** The catalog to ask: Cinemeta's "top" first, then any other one filtering by genre. */
    fun pickCatalog(sources: List<CatalogSource>, type: String): CatalogSource? {
        val usable = sources.filter { it.type == type && it.supportsGenre && !it.needsOtherExtra && it.transportUrl.startsWith("http") }
        return usable.firstOrNull { it.addonId == CINEMETA && it.catalogId == "top" }
            ?: usable.firstOrNull { it.addonId == CINEMETA }
            ?: usable.firstOrNull()
    }

    /** Up to two genre pages: the title's main genres the catalog knows. */
    fun endpoints(source: CatalogSource, genres: List<String>): List<String> {
        val base = source.transportUrl.substringBefore("?").removeSuffix("/manifest.json")
        return genres
            .filter { genre -> source.genreOptions.isEmpty() || source.genreOptions.any { it.equals(genre, ignoreCase = true) } }
            .map { genre -> source.genreOptions.firstOrNull { it.equals(genre, ignoreCase = true) } ?: genre }
            .distinct()
            .take(2)
            .map { genre -> "$base/catalog/${source.type}/${source.catalogId}/genre=${encode(genre)}.json" }
    }

    /** Titles found in more of the genre pages first, then in the order met (main genre first); never the title itself. */
    fun merge(pages: List<List<CatalogItem>>, excludeId: String, limit: Int = 20): List<CatalogItem> {
        val seen = LinkedHashMap<String, Pair<CatalogItem, Int>>()
        pages.forEach { page ->
            page.forEach { item ->
                if (item.id.isBlank() || item.id == excludeId) return@forEach
                val previous = seen[item.id]
                seen[item.id] = (previous?.first ?: item) to ((previous?.second ?: 0) + 1)
            }
        }
        return seen.values
            .sortedByDescending { it.second } // stable: ties keep the order met
            .map { it.first }
            .take(limit)
    }

    private fun encode(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")
}
