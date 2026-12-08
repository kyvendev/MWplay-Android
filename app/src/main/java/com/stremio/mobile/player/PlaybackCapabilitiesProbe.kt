package com.stremio.mobile.player

import android.content.Context
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.media.MediaFormat
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.view.Display
import android.view.WindowManager
import com.stremio.mobile.data.model.PlaybackCapabilities

/**
 * Reads what this device decodes in hardware and how tall its screen is, plus a rough idea of the
 * connection, for [com.stremio.mobile.data.model.StreamRanker]. Decoder results don't change, so
 * they're read once; the network is read on every call.
 */
object PlaybackCapabilitiesProbe {
    private data class Decoders(val hevc: Boolean, val hevc4k: Boolean, val av1: Boolean, val dolbyVision: Boolean)

    @Volatile private var decoders: Decoders? = null

    fun read(context: Context): PlaybackCapabilities {
        val decoded = decoders ?: probeDecoders().also { decoders = it }
        val network = runCatching { network(context) }.getOrDefault(0 to false)
        return PlaybackCapabilities(
            maxUsefulResolution = runCatching { displayHeightClass(context) }.getOrDefault(1080),
            hevc = decoded.hevc,
            hevc4k = decoded.hevc4k,
            av1 = decoded.av1,
            dolbyVision = decoded.dolbyVision,
            downstreamKbps = network.first,
            metered = network.second,
        )
    }

    private fun probeDecoders(): Decoders = runCatching {
        val infos = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder }
        fun hardware(info: MediaCodecInfo): Boolean = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            info.isHardwareAccelerated
        } else {
            val name = info.name.lowercase()
            !name.startsWith("omx.google.") && !name.startsWith("c2.android.")
        }
        fun supports(mime: String, width: Int, height: Int): Boolean = infos.any { info ->
            info.supportedTypes.any { it.equals(mime, ignoreCase = true) } && hardware(info) && runCatching {
                info.getCapabilitiesForType(mime).videoCapabilities?.isSizeSupported(width, height) == true
            }.getOrDefault(false)
        }
        Decoders(
            hevc = supports(MediaFormat.MIMETYPE_VIDEO_HEVC, 1920, 1080),
            hevc4k = supports(MediaFormat.MIMETYPE_VIDEO_HEVC, 3840, 2160),
            av1 = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && supports(MediaFormat.MIMETYPE_VIDEO_AV1, 1920, 1080),
            dolbyVision = infos.any { info -> info.supportedTypes.any { it.equals(MediaFormat.MIMETYPE_VIDEO_DOLBY_VISION, ignoreCase = true) } },
        )
    }.getOrDefault(Decoders(hevc = true, hevc4k = false, av1 = false, dolbyVision = false))

    /** 2160 when the screen (or the TV's best output mode) is 4K, otherwise 1080 or less. */
    private fun displayHeightClass(context: Context): Int {
        @Suppress("DEPRECATION")
        val display: Display = (context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).defaultDisplay
        val tallest = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            display.supportedModes.maxOfOrNull { minOf(it.physicalWidth, it.physicalHeight) } ?: 1080
        } else {
            1080
        }
        return when {
            tallest >= 2000 -> 2160
            tallest >= 1000 -> 1080
            tallest >= 700 -> 720
            else -> 480
        }
    }

    /** (downstream kbps or 0, metered). */
    private fun network(context: Context): Pair<Int, Boolean> {
        val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return 0 to false
        val active = manager.activeNetwork ?: return 0 to false
        val caps = manager.getNetworkCapabilities(active) ?: return 0 to false
        val cellular = caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
        // Wi-Fi and Ethernet report the link speed, not the internet speed: only trust a low value.
        val reported = caps.linkDownstreamBandwidthKbps.takeIf { it in 1..1_000_000 } ?: 0
        val usable = when {
            cellular -> reported
            reported in 1..15_000 -> reported
            else -> 0
        }
        return usable to (cellular || manager.isActiveNetworkMetered)
    }
}
