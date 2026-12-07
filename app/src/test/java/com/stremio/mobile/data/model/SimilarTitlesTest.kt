package com.stremio.mobile.data.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SimilarTitlesTest {
    private fun source(addonId: String, catalogId: String, type: String = "movie", genres: List<String> = listOf("Action", "Drama", "Sci-Fi"), needsOther: Boolean = false) =
        SimilarTitles.CatalogSource(
            transportUrl = "https://$addonId.example/manifest.json",
            addonId = addonId,
            catalogId = catalogId,
            type = type,
            genreOptions = genres,
            supportsGenre = true,
            needsOtherExtra = needsOther,
        )

    private fun item(id: String) = CatalogItem(id = id, type = "movie", name = id, poster = null, background = null, releaseInfo = null, imdbRating = null)

    @Test
    fun prefersCinemetaPopularAndBuildsTheAddonCatalogRoute() {
        val other = source("other.addon", "trending")
        val cinemeta = source("com.linvo.cinemeta", "top")
        val search = source("com.linvo.cinemeta", "search", needsOther = true)
        val picked = SimilarTitles.pickCatalog(listOf(other, search, cinemeta), "movie")
        assertEquals(cinemeta, picked)
        assertEquals(
            listOf(
                "https://com.linvo.cinemeta.example/catalog/movie/top/genre=Sci-Fi.json",
                "https://com.linvo.cinemeta.example/catalog/movie/top/genre=Drama.json",
            ),
            SimilarTitles.endpoints(cinemeta, listOf("sci-fi", "Unknown", "Drama", "Action")),
        )
        assertNull(SimilarTitles.pickCatalog(listOf(cinemeta), "series"))
    }

    @Test
    fun titlesInBothGenresComeFirstAndTheTitleItselfIsLeftOut() {
        val merged = SimilarTitles.merge(
            listOf(listOf(item("tt0"), item("a"), item("b")), listOf(item("c"), item("b"))),
            excludeId = "tt0",
        )
        assertEquals(listOf("b", "a", "c"), merged.map { it.id })
    }
}
