package com.stremio.mobile.data.model

import java.util.Locale

/**
 * What a stream's own texts (name, description, file name) say about it. Addons such as Torrentio
 * describe each result in free text, so this reads the conventions they use. Language codes are
 * kept as codes (`pt-BR`, `pt`); the flag shown on screen is only a visual label.
 */
data class StreamInsights(
    /** 2160, 1080, 720, 480, or 0 when the text doesn't say. */
    val resolution: Int,
    val audioLanguages: Set<String>,
    val subtitleLanguages: Set<String>,
    val multiAudio: Boolean,
    val multiSubs: Boolean,
    val hevc: Boolean,
    val av1: Boolean,
    val hdr: Boolean,
    val dolbyVision: Boolean,
    /** Dolby Vision with no HDR10 layer mentioned: shows wrong colours without a DV decoder. */
    val dolbyVisionOnly: Boolean,
    val camOrTelesync: Boolean,
    val remux: Boolean,
    /** Debrid service (TorBox, Real-Debrid…) already has the file: plays at once. */
    val debridCached: Boolean,
    /** Debrid service would first have to download it: does not play now. */
    val debridUncached: Boolean,
    val sizeBytes: Long,
    val seeds: Int?,
) {
    val hasPortugueseAudio: Boolean get() = audioLanguages.any { it == PT_BR || it == PT || it == PT_PT }
    val hasBrazilianAudio: Boolean get() = PT_BR in audioLanguages
    val hasPortugueseSubtitles: Boolean get() = subtitleLanguages.any { it == PT_BR || it == PT || it == PT_PT }

    companion object {
        const val PT_BR = "pt-BR"
        const val PT_PT = "pt-PT"
        const val PT = "pt"

        fun of(option: StreamOption): StreamInsights = parse(
            name = option.name,
            description = option.description,
            filename = option.core.stream.behaviorHints.filename,
            origin = option.origin,
            sizeBytes = option.core.stream.behaviorHints.videoSize?.toLong()?.takeIf { it > 0 } ?: parseSizeBytes(option.size),
            seeds = option.seeds?.toIntOrNull(),
        )

        fun parse(
            name: String?,
            description: String?,
            filename: String? = null,
            origin: String? = null,
            sizeBytes: Long = 0L,
            seeds: Int? = null,
        ): StreamInsights {
            val text = listOfNotNull(name, description, filename).joinToString("\n")
            val upper = text.uppercase(Locale.ROOT)
            // Words split on anything that isn't a letter or digit: "Filme.2023.DUAL.1080p" -> DUAL, 1080P.
            val words = upper.split(Regex("[^\\p{L}\\p{N}+]+")).filter { it.isNotEmpty() }.toSet()

            val audio = linkedSetOf<String>()
            val subs = linkedSetOf<String>()

            // Flags as used by Torrentio's language line. Brazil's flag means Brazilian Portuguese.
            if ("🇧🇷" in text) audio += PT_BR
            if ("🇵🇹" in text) audio += PT_PT
            val brazilianWords = setOf("DUBLADO", "DUBLADA", "NACIONAL", "PTBR", "BRAZILIAN", "BRASILEIRO")
            if (words.any { it in brazilianWords } || Regex("PT[-_ .]?BR").containsMatchIn(upper)) audio += PT_BR
            if (words.any { it == "PORTUGUESE" || it == "PORTUGUÊS" || it == "PORTUGUES" }) {
                if (PT_BR !in audio && PT_PT !in audio) audio += PT
            }
            // "DUAL" from a Brazilian source is the Portuguese dub plus the original audio.
            val brazilianSource = origin?.let { source -> BRAZILIAN_SOURCES.any { source.contains(it, ignoreCase = true) } } == true
            if (brazilianSource && (words.contains("DUAL") || words.contains("DUB"))) audio += PT_BR
            if (words.contains("LEGENDADO") || words.contains("LEG") || Regex("PT[-_ .]?BR[-_ .]?SUBS?").containsMatchIn(upper)) subs += PT_BR

            val multiAudio = words.contains("MULTI") || Regex("MULTI[-_ .]?AUDIO|DUAL[-_ .]?AUDIO").containsMatchIn(upper) ||
                words.contains("DUAL") || flagCount(text) >= 2
            val multiSubs = Regex("MULTI[-_ .]?SUBS?|MULTISUBS?|MSUBS?").containsMatchIn(upper)

            val resolution = when {
                words.any { it == "2160P" || it == "4K" || it == "UHD" } -> 2160
                words.any { it == "1440P" } -> 1440
                words.any { it == "1080P" || it == "1080I" || it == "FHD" } -> 1080
                words.any { it == "720P" } -> 720
                words.any { it == "576P" || it == "480P" || it == "SD" || it == "DVDRIP" } -> 480
                else -> 0
            }
            val hevc = words.any { it == "HEVC" || it == "X265" || it == "H265" } || Regex("H\\.265").containsMatchIn(upper)
            val av1 = words.contains("AV1")
            val dolbyVision = words.any { it == "DV" || it == "DOVI" } || Regex("DOLBY[ .]?VISION").containsMatchIn(upper)
            val hdr = words.any { it.startsWith("HDR") } || dolbyVision
            val hdr10 = words.any { it.startsWith("HDR") }
            val cam = words.any { it in setOf("CAM", "HDCAM", "CAMRIP", "TS", "HDTS", "TELESYNC", "TELECINE", "TC", "HDTC") }
            val remux = words.contains("REMUX")

            val cachedTag = Regex("\\[(TB|RD|AD|PM|DL|ED|OC|PP)\\+]", RegexOption.IGNORE_CASE).containsMatchIn(text)
            val uncachedTag = Regex("\\[(TB|RD|AD|PM|DL|ED|OC|PP)\\s+download]", RegexOption.IGNORE_CASE).containsMatchIn(text)

            return StreamInsights(
                resolution = resolution,
                audioLanguages = audio,
                subtitleLanguages = subs,
                multiAudio = multiAudio,
                multiSubs = multiSubs,
                hevc = hevc,
                av1 = av1,
                hdr = hdr,
                dolbyVision = dolbyVision,
                dolbyVisionOnly = dolbyVision && !hdr10,
                camOrTelesync = cam,
                remux = remux,
                debridCached = cachedTag,
                debridUncached = uncachedTag && !cachedTag,
                sizeBytes = sizeBytes,
                seeds = seeds,
            )
        }

        /** Torrentio's Brazilian providers: their "DUAL" releases carry the Portuguese dub. */
        private val BRAZILIAN_SOURCES = listOf("Comando", "BluDV", "MicoLeao", "Lapumia", "Torrent dos Filmes")

        private fun flagCount(text: String): Int {
            // A flag is a pair of regional indicator symbols (U+1F1E6..U+1F1FF).
            var count = 0
            var index = 0
            while (index < text.length) {
                val cp = text.codePointAt(index)
                val next = index + Character.charCount(cp)
                if (cp in 0x1F1E6..0x1F1FF && next < text.length && text.codePointAt(next) in 0x1F1E6..0x1F1FF) {
                    count++
                    index = next + Character.charCount(text.codePointAt(next))
                } else {
                    index = next
                }
            }
            return count
        }
    }
}

/** What the device can decode and show, and how fast the connection looks. */
data class PlaybackCapabilities(
    /** Tallest picture worth playing: the display's height class (2160 on a 4K TV, 1080 otherwise). */
    val maxUsefulResolution: Int = 1080,
    val hevc: Boolean = true,
    val hevc4k: Boolean = false,
    val av1: Boolean = false,
    val dolbyVision: Boolean = false,
    /** Rough downstream bandwidth in kbps, 0 when unknown. */
    val downstreamKbps: Int = 0,
    val metered: Boolean = false,
)

/**
 * Picks the order to try streams in: things that play now and play well first. Portuguese audio
 * weighs most, then the best resolution the device and connection can really handle; a picture the
 * screen can't show, or a bitrate the connection can't carry, never beats a stable one.
 */
object StreamRanker {
    private const val TORRENTIO = "torrentio"

    /** Torrentio is the source: when it answered, only its streams are used. */
    fun primarySource(options: List<StreamOption>): List<StreamOption> {
        val torrentio = options.filter { it.addonTitle.contains(TORRENTIO, ignoreCase = true) }
        return torrentio.ifEmpty { options }
    }

    fun isPrimaryAddon(title: String?): Boolean = title?.contains(TORRENTIO, ignoreCase = true) == true

    fun rank(
        options: List<StreamOption>,
        capabilities: PlaybackCapabilities,
        runtimeMinutes: Int? = null,
        preferredQuality: String? = null,
    ): List<StreamOption> {
        val indexed = options.withIndex().map { (index, option) ->
            Triple(index, option, score(StreamInsights.of(option), option, capabilities, runtimeMinutes, preferredQuality))
        }
        return indexed.sortedWith(compareByDescending<Triple<Int, StreamOption, Int>> { it.third }.thenBy { it.first }).map { it.second }
    }

    fun score(
        insights: StreamInsights,
        option: StreamOption?,
        capabilities: PlaybackCapabilities,
        runtimeMinutes: Int?,
        preferredQuality: String?,
    ): Int {
        var score = 0
        val isTorrent = option?.core?.stream?.source is com.stremio.core.types.resource.Stream.Source.Tramvai
        val seeds = insights.seeds

        // 1. Plays now: a cached debrid link or a direct link, or a torrent with peers.
        score += when {
            insights.debridUncached -> 0
            insights.debridCached -> 100_000
            isTorrent && seeds != null && seeds >= 5 -> 95_000
            isTorrent && seeds != null && seeds >= 1 -> 70_000
            isTorrent -> 20_000
            else -> 100_000
        }
        if (insights.camOrTelesync) score -= 60_000

        // 2. The device can decode it.
        val ceiling = targetResolution(capabilities, preferredQuality)
        val incompatible = (insights.av1 && !capabilities.av1) ||
            (insights.hevc && !capabilities.hevc) ||
            (insights.hevc && insights.resolution >= 2160 && !capabilities.hevc4k) ||
            (insights.dolbyVisionOnly && !capabilities.dolbyVision)
        if (incompatible) score -= 50_000

        // 3. Portuguese audio first; Portuguese subtitles help when there is no dub.
        score += when {
            insights.hasBrazilianAudio -> 30_000
            insights.hasPortugueseAudio -> 28_000
            insights.hasPortugueseSubtitles -> 4_000
            else -> 0
        }

        // 4. Resolution, up to what the screen shows and the user asked for.
        val resolution = insights.resolution
        score += when {
            resolution == 0 -> 4_000
            resolution > ceiling -> levelOf(ceiling) * 3_000 - 1_500
            else -> levelOf(resolution) * 3_000
        }

        // 5. A bitrate the connection can carry.
        val bitrateKbps = estimatedBitrateKbps(insights.sizeBytes, runtimeMinutes)
        if (bitrateKbps > 0) {
            val budget = when {
                capabilities.downstreamKbps > 0 -> (capabilities.downstreamKbps * 0.7).toInt()
                capabilities.metered -> 8_000
                else -> 0
            }
            if (budget > 0 && bitrateKbps > budget) score -= 4_500
            // Remux-sized files (tens of Mbps) stall on ordinary connections.
            if (bitrateKbps > 45_000) score -= 1_200
        } else if (insights.remux) {
            score -= 800
        }
        if (capabilities.metered && resolution >= 2160) score -= 2_000

        // 6. Health: more seeds is steadier.
        if (isTorrent && seeds != null) score += (kotlin.math.ln(1.0 + seeds) * 120).toInt().coerceAtMost(900)
        return score
    }

    /** The highest resolution worth choosing on this device. */
    fun targetResolution(capabilities: PlaybackCapabilities, preferredQuality: String?): Int {
        val preferred = when (preferredQuality) {
            "2160p", "4k" -> 2160
            "1080p" -> 1080
            "720p" -> 720
            "480p" -> 480
            else -> null
        }
        val device = if (capabilities.hevc4k || capabilities.av1) capabilities.maxUsefulResolution else capabilities.maxUsefulResolution.coerceAtMost(1080)
        return preferred?.coerceAtMost(device) ?: device
    }

    fun estimatedBitrateKbps(sizeBytes: Long, runtimeMinutes: Int?): Int {
        if (sizeBytes <= 0) return 0
        val minutes = runtimeMinutes?.takeIf { it in 5..400 } ?: return 0
        return ((sizeBytes * 8.0) / (minutes * 60.0) / 1000.0).toInt()
    }

    private fun levelOf(resolution: Int): Int = when {
        resolution >= 2160 -> 4
        resolution >= 1080 -> 3
        resolution >= 720 -> 2
        resolution > 0 -> 1
        else -> 0
    }

    /** "142 min", "1h 30min", "2 h" -> minutes. */
    fun parseRuntimeMinutes(runtime: String?): Int? {
        val text = runtime?.lowercase(Locale.ROOT) ?: return null
        val hours = Regex("(\\d+)\\s*h").find(text)?.groupValues?.get(1)?.toIntOrNull() ?: 0
        val minutes = Regex("(\\d+)\\s*m").find(text)?.groupValues?.get(1)?.toIntOrNull()
            ?: Regex("^\\s*(\\d+)\\s*$").find(text)?.groupValues?.get(1)?.toIntOrNull() ?: 0
        return (hours * 60 + minutes).takeIf { it > 0 }
    }
}
