package com.stremio.mobile.data.model

import com.stremio.core.types.addon.ResourcePath
import com.stremio.core.types.addon.ResourceRequest
import com.stremio.core.types.resource.Stream
import com.stremio.core.types.resource.StreamBehaviorHints
import com.stremio.core.types.resource.StreamDeepLinks
import com.stremio.mobile.core.CoreStream
import com.stremio.mobile.core.utils.parseStreamDescription
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamRankerTest {
    private var counter = 0

    /** A stream as Torrentio (with TorBox) describes it. */
    private fun option(name: String, description: String, addon: String = "Torrentio", torrent: Boolean = false): StreamOption {
        val index = counter++
        val parsed = parseStreamDescription(description)
        return StreamOption(
            key = "$index-$addon",
            name = name,
            description = description,
            addonTitle = addon,
            quality = null,
            core = CoreStream(
                stream = Stream(
                    source = if (torrent) Stream.Source.Tramvai(Stream.Tramvai(infoHash = "a".repeat(40))) else Stream.Source.Url(Stream.Url(url = "https://example.invalid/$index")),
                    name = name,
                    description = description,
                    behaviorHints = StreamBehaviorHints(notWebReady = false),
                    deepLinks = StreamDeepLinks(player = "", externalPlayer = StreamDeepLinks.ExternalPlayerLink()),
                ),
                streamRequest = ResourceRequest(base = "https://addon.example/manifest.json", path = ResourcePath(resource = "stream", type = "movie", id = "tt1", extra = emptyList())),
                metaRequest = null,
                addonTitle = addon,
            ),
            seeds = parsed.seeds,
            size = parsed.size,
            origin = parsed.origin,
            cleanDescription = parsed.cleanDescription,
        )
    }

    private val tv4k = PlaybackCapabilities(maxUsefulResolution = 2160, hevc = true, hevc4k = true, av1 = false, dolbyVision = false)
    private val tv1080 = PlaybackCapabilities(maxUsefulResolution = 1080, hevc = true, hevc4k = false)

    @Test
    fun readsTorrentioLanguagesFlagsAndDebridCache() {
        val dub = StreamInsights.parse("[TB+] Torrentio\n1080p", "Filme.2023.1080p.WEB-DL.DUAL.5.1\n👤 40 💾 2.1 GB ⚙️ Comando\nMulti Audio / 🇬🇧 / 🇧🇷", origin = "Comando")
        assertTrue(dub.hasBrazilianAudio)
        assertTrue(dub.multiAudio)
        assertTrue(dub.debridCached)
        assertEquals(1080, dub.resolution)

        val english = StreamInsights.parse("[TB download] Torrentio\n4k HDR", "Movie.2023.2160p.UHD.BluRay.x265.HDR\n👤 90 💾 20 GB ⚙️ ThePirateBay")
        assertFalse(english.hasPortugueseAudio)
        assertTrue(english.debridUncached)
        assertTrue(english.hevc)
        assertTrue(english.hdr)
        assertEquals(2160, english.resolution)

        // "DUAL" alone (an anime release, say) is multiaudio, not Portuguese.
        val dual = StreamInsights.parse("Torrentio\n1080p", "Show.S01E01.1080p.DUAL.Audio\n⚙️ Nyaa")
        assertTrue(dual.multiAudio)
        assertFalse(dual.hasPortugueseAudio)

        val portugal = StreamInsights.parse("Torrentio", "Filme 720p\n🇵🇹 / 🇬🇧 Multi Subs")
        assertTrue(portugal.hasPortugueseAudio)
        assertFalse(portugal.hasBrazilianAudio)
        assertTrue(portugal.multiSubs)
    }

    @Test
    fun portugueseAudioComesFirstThenTheBestResolutionTheDeviceShows() {
        val english4k = option("[TB+] Torrentio\n4k", "Movie.2160p.x265\n💾 18 GB")
        val english1080 = option("[TB+] Torrentio\n1080p", "Movie.1080p.x264\n💾 3 GB")
        val dub720 = option("[TB+] Torrentio\n720p", "Filme.720p.DUBLADO\n💾 1.2 GB")
        val dub1080 = option("[TB+] Torrentio\n1080p", "Filme.1080p.DUAL 🇧🇷\n💾 2.5 GB")

        val ranked = StreamRanker.rank(listOf(english4k, english1080, dub720, dub1080), tv4k, runtimeMinutes = 120)
        assertEquals(listOf(dub1080, dub720, english4k, english1080), ranked)
    }

    @Test
    fun aPictureTheScreenCantShowDoesNotWinOverAStableOne() {
        val english4k = option("[TB+] Torrentio\n4k", "Movie.2160p.x265\n💾 18 GB")
        val english1080 = option("[TB+] Torrentio\n1080p", "Movie.1080p.x264\n💾 3 GB")
        assertEquals(english1080, StreamRanker.rank(listOf(english4k, english1080), tv1080, 120).first())
        assertEquals(english4k, StreamRanker.rank(listOf(english4k, english1080), tv4k, 120).first())
    }

    @Test
    fun uncachedDebridCamsAndUndecodableCodecsGoLast() {
        val uncached = option("[TB download] Torrentio\n1080p", "Filme.1080p.DUBLADO")
        val cam = option("[TB+] Torrentio\n720p", "Filme.HDCAM.DUBLADO")
        val av1 = option("[TB+] Torrentio\n1080p", "Movie.1080p.AV1")
        val plain = option("[TB+] Torrentio\n720p", "Movie.720p.x264")
        val ranked = StreamRanker.rank(listOf(uncached, cam, av1, plain), tv1080, 100)
        assertEquals(plain, ranked.first())
        assertEquals(uncached, ranked.last())
    }

    @Test
    fun aBitrateTheConnectionCantCarryLosesToALighterFile() {
        val heavy = option("[TB+] Torrentio\n1080p", "Movie.1080p.REMUX\n💾 30 GB")
        val light = option("[TB+] Torrentio\n1080p", "Movie.1080p.WEB\n💾 4 GB")
        val slow = tv1080.copy(downstreamKbps = 10_000)
        assertEquals(light, StreamRanker.rank(listOf(heavy, light), slow, 120).first())
    }

    @Test
    fun torrentsWithoutPeersAreTriedLast() {
        val dead = option("Torrentio\n1080p", "Movie.1080p\n👤 0", torrent = true)
        val alive = option("Torrentio\n720p", "Movie.720p\n👤 120", torrent = true)
        assertEquals(alive, StreamRanker.rank(listOf(dead, alive), tv1080, 120).first())
    }

    @Test
    fun torrentioIsTheOnlySourceWhenItAnswered() {
        val torrentio = option("Torrentio", "x", addon = "Torrentio TB")
        val other = option("Other", "x", addon = "Outro addon")
        assertEquals(listOf(torrentio), StreamRanker.primarySource(listOf(other, torrentio)))
        assertEquals(listOf(other), StreamRanker.primarySource(listOf(other)))
    }

    @Test
    fun runtimeAndBitrate() {
        assertEquals(142, StreamRanker.parseRuntimeMinutes("142 min"))
        assertEquals(90, StreamRanker.parseRuntimeMinutes("1h 30min"))
        assertEquals(4_444, StreamRanker.estimatedBitrateKbps(4_000_000_000L, 120))
        assertEquals(0, StreamRanker.estimatedBitrateKbps(4_000_000_000L, null))
    }
}
