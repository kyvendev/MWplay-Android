package com.stremio.mobile.presentation.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.stremio.mobile.data.model.StreamInsights
import com.stremio.mobile.data.model.StreamOption

/**
 * What a source is called on screen: "MW Server 1", "MW Server 2"… by its rank (best first).
 * The addon's own name and the file name stay internal (ranking still reads them).
 */
fun sourceDisplayName(rankIndex: Int): String = "MW Server ${rankIndex + 1}"

/** Labels shown on a source: resolution, Portuguese audio, multiaudio / multisubs, instant (cached). */
fun streamBadges(insights: StreamInsights): List<Pair<String, Color>> = buildList {
    when {
        insights.resolution >= 2160 -> add("4K" to Color(0xFF3B3F55))
        insights.resolution > 0 -> add("${insights.resolution}p" to Color(0xFF3B3F55))
    }
    // The flag is only the visual label; the languages themselves are kept as pt-BR / pt codes.
    when {
        insights.hasBrazilianAudio -> add("🇵🇹 PT-BR" to Color(0xFF1F6F4A))
        insights.hasPortugueseAudio -> add("🇵🇹 PT" to Color(0xFF1F6F4A))
        insights.hasPortugueseSubtitles -> add("Legenda PT" to Color(0xFF2E4D7A))
    }
    if (insights.multiAudio) add("Multiaudio" to Color(0xFF4A3A78))
    if (insights.multiSubs) add("Multisubs" to Color(0xFF4A3A78))
    if (insights.hdr) add(if (insights.dolbyVision) "DV" to Color(0xFF55402A) else "HDR" to Color(0xFF55402A))
    if (insights.debridCached) add("Instantâneo" to Color(0xFF6B4F12))
    if (insights.debridUncached) add("Não disponível agora" to Color(0xFF5A2B2B))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StreamBadges(option: StreamOption, modifier: Modifier = Modifier) {
    val badges = remember(option.key) { streamBadges(StreamInsights.of(option)) }
    if (badges.isEmpty()) return
    // Wraps to a second line on narrow screens instead of cutting the last label.
    FlowRow(modifier = modifier, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        badges.forEach { (label, color) ->
            Text(
                text = label,
                color = Color.White,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(color).padding(horizontal = 7.dp, vertical = 3.dp),
            )
        }
    }
}
