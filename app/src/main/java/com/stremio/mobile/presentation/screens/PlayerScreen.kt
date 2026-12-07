package com.stremio.mobile.presentation.screens

import android.os.Build
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import org.json.JSONObject
import coil3.compose.AsyncImage
import com.kyant.backdrop.backdrops.LayerBackdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import com.stremio.mobile.core.theme.AccentPurple
import com.stremio.mobile.core.theme.AccentGreen
import com.stremio.mobile.core.theme.GlassSurface
import com.stremio.mobile.core.theme.MutedText
import com.stremio.mobile.data.model.LIQUID_GLASS_RECOMMENDED_GLOBAL_ALPHA
import com.stremio.mobile.data.model.LiquidGlassTuning
import com.stremio.mobile.player.LanguageCatalog
import com.stremio.mobile.player.PlayerResizeMode
import com.stremio.mobile.player.PlayerRuntimeState
import com.stremio.mobile.player.PlayerSubtitleStyle
import com.stremio.mobile.player.PlayerTrackOption
import com.stremio.mobile.player.intro.IntroSkipDecision
import com.stremio.mobile.player.intro.IntroSkipSettings
import com.stremio.mobile.player.SeriesTrackPreference
import com.stremio.mobile.player.SubtitleDefault
import com.stremio.mobile.player.TrackDefaults
import com.stremio.mobile.player.PortugueseTracks
import com.stremio.mobile.player.intro.IntroSkipTracker
import com.stremio.mobile.player.intro.SegmentKind
import com.stremio.mobile.player.intro.PlaybackIntro
import com.stremio.mobile.presentation.screens.player.SkipIntroButton
import com.stremio.mobile.presentation.screens.player.ClassicPlayerControls
import com.stremio.mobile.presentation.screens.player.ModernPlayerControls
import com.stremio.mobile.presentation.screens.player.PlayerControlsActions
import com.stremio.mobile.presentation.screens.player.PlayerControlsState
import com.stremio.mobile.presentation.screens.player.PlayerGestureOverlays
import com.stremio.mobile.presentation.screens.player.playerGestures
import com.stremio.mobile.presentation.screens.player.rememberPlayerGestureState
import com.stremio.mobile.presentation.screens.player.PlayerRemoteAction
import com.stremio.mobile.presentation.screens.player.PlayerRemoteKey
import com.stremio.mobile.presentation.screens.player.playerRemoteAction
import com.stremio.mobile.presentation.components.tvFocusTarget
import com.stremio.mobile.presentation.components.PlaybackLoadingInfo
import com.stremio.mobile.presentation.components.PlaybackLoadingOverlay
import com.stremio.mobile.presentation.components.LocalGlassAlpha
import com.stremio.mobile.presentation.components.LocalGlobalUiTheme
import com.stremio.mobile.presentation.components.GlobalUiTheme
import com.stremio.mobile.presentation.components.LocalGlobalBackdrop
import com.stremio.mobile.presentation.components.ThemedButton
import com.stremio.mobile.presentation.components.ThemedTextButton
import com.stremio.mobile.presentation.components.ThemedIconButton

@Composable
fun PlayerScreen(
    player: com.stremio.mobile.player.Player?,
    activeUri: String?,
    title: String,
    onAttachView: (View) -> Unit,
    onDetachView: () -> Unit,
    onBack: () -> Unit,
    onRemoteBackHandlerChanged: ((() -> Unit)?) -> Unit = {},
    getSubtitlePrefs: () -> Pair<Int, Int> = { 100 to 0 },
    onSubtitlePrefsChanged: (sizePercent: Int, offsetPercent: Int) -> Unit = { _, _ -> },
    profileSettings: com.stremio.core.types.profile.Profile.Settings? = null,
    getPlayerStreamState: () -> com.stremio.core.models.Player.StreamState? = { null },
    onAudioTrackSelected: (PlayerTrackOption) -> Unit = {},
    /** Languages picked on an earlier episode of this series. */
    seriesTrackPreference: SeriesTrackPreference? = null,
    onSubtitleTrackSelected: (PlayerTrackOption) -> Unit = {},
    onSubtitlesDisabled: () -> Unit = {},
    onSubtitleStyleChanged: (PlayerSubtitleStyle) -> Unit = {},
    onLocalSubtitlePicked: (Uri) -> Unit = {},
    nextVideo: com.stremio.core.types.resource.Video? = null,
    showNextVideoPopup: Boolean = false,
    onDismissNextVideoPopup: () -> Unit = {},
    onPlayNext: () -> Unit = {},
    onTick: (positionMs: Long, durationMs: Long) -> Unit = { _, _ -> },
    onSeekReported: (positionMs: Long, durationMs: Long) -> Unit = { _, _ -> },
    onPausedChanged: (Boolean) -> Unit = {},
    onEnded: () -> Unit = {},
    showNoSeedsBanner: Boolean = false,
    noSeedsReason: String? = null,
    onPlayNextBestStream: () -> Unit = {},
    /** Every source found, best first; one can be picked in the player ("Fontes"). */
    sources: List<com.stremio.mobile.data.model.StreamOption> = emptyList(),
    currentSourceKey: String? = null,
    onSelectSource: (com.stremio.mobile.data.model.StreamOption) -> Unit = {},
    globalUiStyle: String = "classic",
    glassEffectsMode: String = "balanced",
    globalGlassAlpha: Float = LIQUID_GLASS_RECOMMENDED_GLOBAL_ALPHA,
    adaptiveGlassContrast: Boolean = true,
    glassHapticsEnabled: Boolean = true,
    hapticsIntensity: String = "Medium",
    liquidGlassTuning: LiquidGlassTuning = LiquidGlassTuning(),
    loadingInfo: PlaybackLoadingInfo? = null,
    playbackIntro: PlaybackIntro? = null,
    introSkipSettings: IntroSkipSettings = IntroSkipSettings(),
    modifier: Modifier = Modifier,
) {
    val runtimeStateHolder = player?.runtimeState?.collectAsState()
        ?: remember { mutableStateOf(PlayerRuntimeState()) }
    val runtimeState = runtimeStateHolder.value
    val initialSubtitlePrefs = remember { getSubtitlePrefs() }
    val initialStreamState = remember(activeUri, player) { getPlayerStreamState() }

    // Player State
    var isPlaying by remember { mutableStateOf(false) }
    var isBuffering by remember { mutableStateOf(false) }
    var playbackError by remember { mutableStateOf<String?>(null) }
    var positionMs by remember { mutableStateOf(0L) }
    var durationMs by remember { mutableStateOf(0L) }
    var bufferedPositionMs by remember { mutableStateOf(0L) }
    var currentSpeed by remember { mutableStateOf(1.0f) }
    var hasReportedEnded by remember { mutableStateOf(false) }

    var subtitleSizePercent by remember(activeUri, player) {
        mutableIntStateOf(initialStreamState?.subtitleSize?.roundToInt() ?: profileSettings?.subtitlesSize ?: initialSubtitlePrefs.first)
    }
    var subtitleOffsetPercent by remember(activeUri, player) {
        mutableIntStateOf(initialStreamState?.subtitleOffset?.roundToInt() ?: profileSettings?.subtitlesOffset ?: initialSubtitlePrefs.second)
    }
    var subtitleDelayMs by remember(activeUri, player) {
        mutableLongStateOf(initialStreamState?.subtitleDelay ?: 0L)
    }
    val subtitleStyle = remember(
        subtitleSizePercent,
        subtitleOffsetPercent,
        subtitleDelayMs,
        profileSettings?.subtitlesTextColor,
        profileSettings?.subtitlesBackgroundColor,
        profileSettings?.subtitlesOutlineColor,
        profileSettings?.assSubtitlesStyling,
    ) {
        PlayerSubtitleStyle(
            sizePercent = subtitleSizePercent.coerceIn(75, 250),
            offsetPercent = subtitleOffsetPercent.coerceIn(0, 100),
            delayMs = subtitleDelayMs,
            textColor = profileSettings?.subtitlesTextColor ?: "#FFFFFF",
            backgroundColor = profileSettings?.subtitlesBackgroundColor ?: "#00000000",
            outlineColor = profileSettings?.subtitlesOutlineColor ?: "#000000",
            assStyling = profileSettings?.assSubtitlesStyling ?: true,
        )
    }

    // UI Configuration
    var resizeMode by remember { mutableStateOf(PlayerResizeMode.FIT) }
    var showControls by remember { mutableStateOf(true) }
    var lastActivityTime by remember { mutableStateOf(System.currentTimeMillis()) }
    val videoSurfaceFocus = remember { FocusRequester() }
    val errorRetryFocus = remember { FocusRequester() }
    var consumedWakeKey by remember { mutableIntStateOf(-1) }
    // The next-episode card's close button has the focus: OK dismisses the card instead of playing next.
    var nextCardCloseFocused by remember { mutableStateOf(false) }
    val coroutineScope = rememberCoroutineScope()
    var singleTapJob by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    // Timestamp of the last gesture-driven (silent) seek. Used to ignore the pause→buffer→resume
    // playback transitions it triggers, so a swipe/double-tap seek never wakes the controls.
    var lastSilentSeekMs by remember { mutableStateOf(0L) }

    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val audioManager = remember(context) { context.getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    val localSubtitleLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        uri?.let(onLocalSubtitlePicked)
    }

    // Gesture state lives in its own holder (PlayerGestures.kt) so that background player-state
    // changes (buffering, play/pause) can't resurface the controls overlay mid-gesture.
    val gestureState = rememberPlayerGestureState()
    // isMuted / lastVolume are shared with the controls' mute button, so they stay here.
    var isMuted by remember { mutableStateOf(false) }
    val initialVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
    var lastVolume by remember { mutableIntStateOf(if (initialVol > 0) initialVol else (audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC) * 0.3f).toInt()) }

    // Orientation & Status Bar visibility management
    DisposableEffect(activity) {
        val originalOrientation = activity?.requestedOrientation ?: ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        val window = activity?.window
        
        // Force landscape playback
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE

        // Hide system/status bars
        if (window != null) {
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.hide(WindowInsetsCompat.Type.statusBars())
            controller.hide(WindowInsetsCompat.Type.navigationBars())
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }

        onDispose {
            activity?.requestedOrientation = originalOrientation
            if (window != null) {
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                controller.show(WindowInsetsCompat.Type.statusBars())
                controller.show(WindowInsetsCompat.Type.navigationBars())
            }
        }
    }

    // Dialogs / Track selectors
    var showAudioDialog by remember { mutableStateOf(false) }
    var showSubtitleDialog by remember { mutableStateOf(false) }
    var showSourcesDialog by remember { mutableStateOf(false) }
    var audioDefaultApplied by remember(activeUri, player) { mutableStateOf(false) }
    var subtitleDefaultApplied by remember(activeUri, player) { mutableStateOf(false) }

    // Stats Panel
    var showStatsPanel by remember { mutableStateOf(false) }
    var torrentStats by remember { mutableStateOf<JSONObject?>(null) }

    val infoHash = remember(activeUri) {
        activeUri?.let { uri ->
            Regex("/(?:stream/)?([a-fA-F0-9]{40})").find(uri)?.groupValues?.get(1)
        }
    }

    // Activity Timer Reset Helper. While a gesture is in progress the controls must stay hidden
    // (VLC-style), so background callers (e.g. buffering) can't resurface the overlay mid-gesture.
    fun resetActivityTimer() {
        if (gestureState.isGestureActive) return
        lastActivityTime = System.currentTimeMillis()
        showControls = true
    }

    val handleRemoteBack: () -> Unit = {
        when {
            showAudioDialog -> showAudioDialog = false
            showSubtitleDialog -> showSubtitleDialog = false
            showSourcesDialog -> showSourcesDialog = false
            showStatsPanel -> {
                showStatsPanel = false
                resetActivityTimer()
            }
            showControls && playbackError == null -> showControls = false
            else -> onBack()
        }
    }
    BackHandler(onBack = handleRemoteBack)
    val currentRemoteBack by rememberUpdatedState(handleRemoteBack)
    val currentBackHandlerChanged by rememberUpdatedState(onRemoteBackHandlerChanged)
    DisposableEffect(Unit) {
        currentBackHandlerChanged { currentRemoteBack() }
        onDispose { currentBackHandlerChanged(null) }
    }

    // Seek helper
    fun seekTo(pos: Long) {
        val target = pos.coerceIn(0L, durationMs.coerceAtLeast(0L))
        positionMs = target
        player?.seekTo(target)
        onSeekReported(target, durationMs)
        resetActivityTimer()
    }

    // Same as seekTo, but for gesture-driven seeks (double-tap, swipe) that must not bring up
    // the persistent controls overlay — only their own transient indicator should show.
    fun seekToSilently(pos: Long) {
        positionMs = pos
        player?.seekTo(pos)
        onSeekReported(pos, durationMs)
        lastSilentSeekMs = System.currentTimeMillis()
    }

    // Skip intro: decided from the position updates this screen already receives. Skipping is a
    // seek on the same player, so tracks, subtitles and the EXO -> VLC -> MPV fallback are untouched.
    val introTracker = remember { IntroSkipTracker() }
    introTracker.bind(playbackIntro?.ref?.episodeKey)
    var introSkipVersion by remember { mutableIntStateOf(0) }
    val introDecision = remember(positionMs, durationMs, playbackIntro, introSkipSettings, introSkipVersion) {
        introTracker.decide(positionMs, durationMs, playbackIntro?.interval, introSkipSettings)
    }

    // "Previously on…": same rules as the opening, with its own state.
    val recapTracker = remember { IntroSkipTracker() }
    recapTracker.bind(playbackIntro?.ref?.episodeKey)
    val recapDecision = remember(positionMs, durationMs, playbackIntro, introSkipSettings, introSkipVersion) {
        recapTracker.decide(positionMs, durationMs, playbackIntro?.recap, introSkipSettings, SegmentKind.RECAP)
    }
    // The recap usually comes first; the button follows whichever part is playing.
    val skipRecapNow = recapDecision !is IntroSkipDecision.None

    fun skipIntro(toMs: Long, automatic: Boolean) {
        val tracker = if (skipRecapNow) recapTracker else introTracker
        if (!tracker.markSkipped(automatic)) return
        introSkipVersion++
        if (automatic) seekToSilently(toMs) else seekTo(toMs)
    }

    LaunchedEffect(introDecision, recapDecision) {
        ((recapDecision as? IntroSkipDecision.AutoSkip) ?: (introDecision as? IntroSkipDecision.AutoSkip))
            ?.let { skipIntro(it.skipToMs, automatic = true) }
    }

    LaunchedEffect(player, activeUri) {
        val state = player?.runtimeState?.value ?: PlayerRuntimeState()
        isPlaying = state.isPlaying
        isBuffering = state.isBuffering
        positionMs = state.positionMs
        durationMs = state.durationMs
        bufferedPositionMs = state.bufferedPositionMs
        currentSpeed = state.speed
        hasReportedEnded = false
        playbackError = state.error
        showControls = true
        lastActivityTime = System.currentTimeMillis()
        gestureState.reset()
        showAudioDialog = false
        showSubtitleDialog = false
        showSourcesDialog = false
        showStatsPanel = false
        torrentStats = null
        consumedWakeKey = -1
    }

    LaunchedEffect(runtimeState) {
        val wasPlaying = isPlaying
        isPlaying = runtimeState.isPlaying
        isBuffering = runtimeState.isBuffering
        playbackError = runtimeState.error
        positionMs = runtimeState.positionMs
        durationMs = runtimeState.durationMs
        bufferedPositionMs = runtimeState.bufferedPositionMs
        currentSpeed = runtimeState.speed
        // Wake the controls only when playback settles into a real pause — never while buffering,
        // never on resume. A gesture seek causes pause→buffer→resume transitions (and double-tap
        // seek doesn't even set isGestureActive), so those must not wake the controls. The grace
        // window after a silent seek also covers the brief race before isBuffering flips true.
        val settledPause = !runtimeState.isPlaying && wasPlaying && !runtimeState.isBuffering
        val sinceSilentSeekMs = System.currentTimeMillis() - lastSilentSeekMs
        if (settledPause && sinceSilentSeekMs > 1500) {
            resetActivityTimer()
        }
        if (runtimeState.ended && !hasReportedEnded) {
            hasReportedEnded = true
            onEnded()
        }
    }

    LaunchedEffect(player, activeUri, runtimeState.audioTracks, profileSettings?.audioLanguage) {
        if (player == null || audioDefaultApplied || runtimeState.audioTracks.isEmpty()) return@LaunchedEffect
        val defaultTrack = TrackDefaults.audio(
            tracks = runtimeState.audioTracks,
            savedTrackId = getPlayerStreamState()?.audioTrack?.id,
            series = seriesTrackPreference,
            profileLanguage = profileSettings?.audioLanguage,
        )
        if (defaultTrack != null) {
            player.selectAudioTrack(defaultTrack.id)
            audioDefaultApplied = true
        }
    }

    LaunchedEffect(player, activeUri, runtimeState.subtitleTracks, runtimeState.audioTracks.isEmpty(), profileSettings?.subtitlesLanguage, profileSettings?.subtitlesAutoSelect) {
        if (player == null || subtitleDefaultApplied) return@LaunchedEffect
        // The subtitle depends on the audio (Portuguese dub -> no subtitles): wait for the audio tracks.
        if (runtimeState.audioTracks.isEmpty()) return@LaunchedEffect
        val savedTrack = getPlayerStreamState()?.subtitleTrack
        val audioTrack = TrackDefaults.audio(
            tracks = runtimeState.audioTracks,
            savedTrackId = getPlayerStreamState()?.audioTrack?.id,
            series = seriesTrackPreference,
            profileLanguage = profileSettings?.audioLanguage,
        ) ?: runtimeState.audioTracks.firstOrNull { it.selected }
        when (val choice = TrackDefaults.subtitle(
            tracks = runtimeState.subtitleTracks,
            savedId = savedTrack?.id,
            savedEmbedded = savedTrack?.embedded ?: false,
            savedLanguage = savedTrack?.language,
            series = seriesTrackPreference,
            settingsLanguage = profileSettings?.subtitlesLanguage,
            autoSelect = profileSettings?.subtitlesAutoSelect ?: true,
            originPriority = ::subtitleOriginPriority,
            audioPortuguese = audioTrack?.let(PortugueseTracks::isPortuguese) ?: false,
        )) {
            SubtitleDefault.Off -> {
                player.disableSubtitles()
                subtitleDefaultApplied = true
            }
            is SubtitleDefault.Select -> {
                player.selectSubtitleTrack(choice.track.id)
                subtitleDefaultApplied = true
            }
            SubtitleDefault.Wait -> Unit
        }
    }

    LaunchedEffect(player, resizeMode, subtitleStyle) {
        player?.setResizeMode(resizeMode)
        player?.setSubtitleStyle(subtitleStyle)
    }

    val lifecycleOwner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, player, profileSettings?.playInBackground) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_STOP) {
                val playBg = profileSettings?.playInBackground ?: false
                if (!playBg) {
                    player?.pause()
                }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    // Continuous Position Tracker
    LaunchedEffect(player, isPlaying) {
        if (player == null || !isPlaying) return@LaunchedEffect
        while (true) {
            val state = player.runtimeState.value
            positionMs = state.positionMs
            bufferedPositionMs = state.bufferedPositionMs
            durationMs = state.durationMs
            onTick(positionMs, durationMs)
            delay(500)
        }
    }

    // Inactivity Auto-Hide Timer
    LaunchedEffect(showControls, isPlaying, isBuffering, lastActivityTime, showAudioDialog, showSubtitleDialog, showSourcesDialog, showStatsPanel, showNextVideoPopup, showNoSeedsBanner, playbackError) {
        if (showControls && isPlaying && !isBuffering && !showAudioDialog && !showSubtitleDialog && !showSourcesDialog && !showStatsPanel && !showNextVideoPopup && !showNoSeedsBanner && playbackError == null) {
            delay(5000)
            if (System.currentTimeMillis() - lastActivityTime >= 5000) {
                showControls = false
            }
        }
    }

    // Frame Rate Matching
    LaunchedEffect(
        activity,
        runtimeState.videoWidth,
        runtimeState.videoHeight,
        runtimeState.videoFrameRate,
        profileSettings?.frameRateMatchingStrategy
    ) {
        val currentActivity = activity ?: return@LaunchedEffect
        val strategy = profileSettings?.frameRateMatchingStrategy ?: com.stremio.core.types.profile.Profile.FrameRateMatchingStrategy.DISABLED
        if (strategy == com.stremio.core.types.profile.Profile.FrameRateMatchingStrategy.DISABLED) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                currentActivity.window?.let { window ->
                    window.attributes = window.attributes.apply {
                        preferredDisplayModeId = 0
                    }
                }
            }
            return@LaunchedEffect
        }

        val videoWidth = runtimeState.videoWidth
        val videoHeight = runtimeState.videoHeight
        val videoFps = runtimeState.videoFrameRate
        if (videoWidth <= 0 || videoHeight <= 0 || videoFps <= 0f) return@LaunchedEffect

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val display = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                runCatching { currentActivity.display }.getOrNull()
            } else {
                @Suppress("DEPRECATION")
                currentActivity.windowManager?.defaultDisplay
            } ?: return@LaunchedEffect

            val supportedModes = display.supportedModes ?: return@LaunchedEffect
            val activeMode = display.mode ?: return@LaunchedEffect

            var bestMode: android.view.Display.Mode? = null
            var minFpsDiff = Float.MAX_VALUE
            var bestResolutionMatch = false

            for (mode in supportedModes) {
                val modeFps = mode.refreshRate
                val fpsDiff = kotlin.math.abs(modeFps - videoFps)
                val normalizedDiff = if (fpsDiff < 0.1f) 0f else fpsDiff
                
                val widthMatches = mode.physicalWidth == videoWidth
                val heightMatches = mode.physicalHeight == videoHeight
                val resolutionMatches = widthMatches && heightMatches

                if (strategy == com.stremio.core.types.profile.Profile.FrameRateMatchingStrategy.FRAME_RATE_AND_RESOLUTION) {
                    if (resolutionMatches) {
                        if (normalizedDiff < minFpsDiff) {
                            minFpsDiff = normalizedDiff
                            bestMode = mode
                            bestResolutionMatch = true
                        }
                    } else if (!bestResolutionMatch) {
                        if (normalizedDiff < minFpsDiff) {
                            minFpsDiff = normalizedDiff
                            bestMode = mode
                        }
                    }
                } else if (strategy == com.stremio.core.types.profile.Profile.FrameRateMatchingStrategy.FRAME_RATE_ONLY) {
                    val currentResolutionMatches = mode.physicalWidth == activeMode.physicalWidth && 
                                                   mode.physicalHeight == activeMode.physicalHeight
                    if (currentResolutionMatches) {
                        if (normalizedDiff < minFpsDiff) {
                            minFpsDiff = normalizedDiff
                            bestMode = mode
                        }
                    }
                }
            }

            bestMode?.let { matchedMode ->
                if (matchedMode.modeId != activeMode.modeId) {
                    currentActivity.window?.let { window ->
                        window.attributes = window.attributes.apply {
                            preferredDisplayModeId = matchedMode.modeId
                        }
                    }
                }
            }
        }
    }

    // Live Torrent Stats Polling
    LaunchedEffect(infoHash, showStatsPanel) {
        torrentStats = null
        if (infoHash == null || !showStatsPanel) {
            return@LaunchedEffect
        }
        while (true) {
            val statsStr = withContext(Dispatchers.IO) {
                fetchEngineStats(infoHash)
            }
            if (statsStr != null) {
                torrentStats = try { JSONObject(statsStr) } catch (e: Exception) { null }
            } else {
                torrentStats = null
            }
            delay(2000)
        }
    }

    val showFatalPlaybackError = playbackError != null && !isPlaying && !isBuffering
    // The cinematic loading layer covers only the initial preparation of each stream; once it has
    // played once, later rebuffering keeps using the regular spinner. Purely visual.
    var hasStartedPlayback by remember(activeUri) { mutableStateOf(false) }
    val firstFrameReady = !runtimeState.isBuffering && runtimeState.videoWidth > 0 && runtimeState.durationMs > 0
    LaunchedEffect(activeUri, runtimeState.isPlaying, firstFrameReady) {
        // A ready-but-paused stream must not stay hidden behind the loading layer.
        if (runtimeState.isPlaying || firstFrameReady) hasStartedPlayback = true
    }
    // Says once per stream when there is no Portuguese dub (and whether a Portuguese subtitle took its place).
    var portugueseNotice by remember(activeUri) { mutableStateOf<String?>(null) }
    val latestRuntime by rememberUpdatedState(runtimeState)
    LaunchedEffect(activeUri, hasStartedPlayback) {
        if (!hasStartedPlayback) return@LaunchedEffect
        delay(12_000) // addon subtitles arrive a little after the video starts
        val current = latestRuntime
        if (current.audioTracks.isEmpty()) return@LaunchedEffect
        val audioPortuguese = current.audioTracks.firstOrNull { it.selected }?.let(PortugueseTracks::isPortuguese) == true
        if (audioPortuguese) return@LaunchedEffect
        val subtitlePortuguese = current.subtitleTracks.any { it.selected && PortugueseTracks.isPortuguese(it) }
        portugueseNotice = when {
            subtitlePortuguese -> "Sem áudio em português: legenda em português ativada"
            current.subtitleTracks.any(PortugueseTracks::isPortuguese) -> "Sem áudio em português nesta fonte"
            else -> "Sem áudio e sem legenda em português nesta fonte"
        }
        delay(6_000)
        portugueseNotice = null
    }
    val showLoadingOverlay = loadingInfo != null && !hasStartedPlayback && !showFatalPlaybackError
    LaunchedEffect(showControls, showAudioDialog, showSubtitleDialog, showSourcesDialog, showFatalPlaybackError) {
        if (!showControls && !showAudioDialog && !showSubtitleDialog && !showSourcesDialog && !showFatalPlaybackError) {
            videoSurfaceFocus.requestFocus()
        }
    }
    LaunchedEffect(showFatalPlaybackError) {
        if (showFatalPlaybackError) {
            delay(80)
            errorRetryFocus.requestFocus()
        }
    }
    val realPlayerGlassEnabled = globalUiStyle == "modern" && glassEffectsMode != "static"
    val controlsBackdrop = if (realPlayerGlassEnabled) {
        rememberLayerBackdrop {
            drawContent()
        }
    } else {
        null
    }
    val maxVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    val currentVolume = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
    val volumeFraction = if (maxVolume > 0) currentVolume.toFloat() / maxVolume else 0f
    val speedOptions = listOf(0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 2.0f)
    val controlsState = PlayerControlsState(
        isPlaying = isPlaying,
        isBuffering = isBuffering,
        positionMs = positionMs,
        durationMs = durationMs,
        bufferedPositionMs = bufferedPositionMs,
        currentSpeed = currentSpeed,
        resizeMode = resizeMode,
        title = title,
        showControls = showControls && !showFatalPlaybackError,
        hasInfoHash = infoHash != null,
        isStatsVisible = showStatsPanel,
        // Local subtitle import and style settings remain available even before tracks load.
        canSelectSubtitles = true,
        canSelectAudio = runtimeState.audioTracks.isNotEmpty(),
        isMuted = currentVolume == 0,
        volumeFraction = volumeFraction,
        seekStepMs = (profileSettings?.seekTimeDuration ?: 10_000L).coerceAtLeast(1_000L),
        canPlayNext = nextVideo != null,
        canSelectSource = sources.size > 1,
    )
    val controlsActions = PlayerControlsActions(
        onBack = onBack,
        onPlayPause = {
            val willPause = isPlaying
            if (willPause) player?.pause() else player?.play()
            onPausedChanged(willPause)
            resetActivityTimer()
        },
        onSeekTo = { seekTo(it) },
        onSkipForward = {
            val seekDur = profileSettings?.seekTimeDuration ?: 10000L
            val newPos = (positionMs + seekDur).coerceAtMost(durationMs)
            seekTo(newPos)
            gestureState.showRightSeekIndicator = true
        },
        onSkipBack = {
            val seekDur = profileSettings?.seekTimeDuration ?: 10000L
            val newPos = (positionMs - seekDur).coerceAtLeast(0)
            seekTo(newPos)
            gestureState.showLeftSeekIndicator = true
        },
        onCycleSpeed = {
            val currentIndex = speedOptions
                .indexOfFirst { abs(it - currentSpeed) < 0.01f }
                .let { if (it >= 0) it else speedOptions.indexOf(1.0f) }
            val nextSpeed = speedOptions[(currentIndex + 1) % speedOptions.size]
            currentSpeed = nextSpeed
            player?.setPlaybackSpeed(nextSpeed)
            resetActivityTimer()
        },
        onCycleAspect = {
            resizeMode = when (resizeMode) {
                PlayerResizeMode.FIT -> PlayerResizeMode.STRETCH
                PlayerResizeMode.STRETCH -> PlayerResizeMode.ZOOM
                PlayerResizeMode.ZOOM -> PlayerResizeMode.FIT
            }
            resetActivityTimer()
        },
        onToggleMute = {
            if (audioManager.getStreamVolume(AudioManager.STREAM_MUSIC) == 0) {
                val restoreVol = if (lastVolume > 0) lastVolume else (maxVolume * 0.3f).toInt().coerceAtLeast(1)
                audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, restoreVol, 0)
                isMuted = false
            } else {
                lastVolume = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
                audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0)
                isMuted = true
            }
            resetActivityTimer()
        },
        onShowSubtitles = {
            showSubtitleDialog = true
            resetActivityTimer()
        },
        onShowAudio = {
            showAudioDialog = true
            resetActivityTimer()
        },
        onToggleStats = {
            showStatsPanel = !showStatsPanel
            resetActivityTimer()
        },
        onPlayNext = onPlayNext,
        onShowSources = {
            showSourcesDialog = true
            resetActivityTimer()
        },
    )

    val globalTheme = remember(
        globalUiStyle,
        glassEffectsMode,
        globalGlassAlpha,
        adaptiveGlassContrast,
        glassHapticsEnabled,
        hapticsIntensity,
        liquidGlassTuning,
    ) {
        GlobalUiTheme(
            style = globalUiStyle,
            glassEffectsMode = glassEffectsMode,
            glassAlpha = globalGlassAlpha,
            adaptiveGlassContrast = adaptiveGlassContrast,
            hapticsEnabled = glassHapticsEnabled,
            hapticsIntensity = hapticsIntensity,
            liquidGlassTuning = liquidGlassTuning,
        )
    }

    CompositionLocalProvider(
        LocalGlobalUiTheme provides globalTheme,
        LocalGlassAlpha provides globalGlassAlpha,
        LocalGlobalBackdrop provides controlsBackdrop
    ) {
        Box(
            modifier = modifier
                .fillMaxSize()
                .background(Color.Black)
                .onPreviewKeyEvent { event ->
                    val nativeEvent = event.nativeKeyEvent
                    if (consumedWakeKey == nativeEvent.keyCode) {
                        if (event.type == KeyEventType.KeyUp) consumedWakeKey = -1
                        return@onPreviewKeyEvent true
                    }
                    if (event.type == KeyEventType.KeyDown) {
                        lastActivityTime = System.currentTimeMillis()
                    }
                    val remoteKey = when (nativeEvent.keyCode) {
                        android.view.KeyEvent.KEYCODE_DPAD_LEFT,
                        android.view.KeyEvent.KEYCODE_DPAD_RIGHT,
                        android.view.KeyEvent.KEYCODE_DPAD_UP,
                        android.view.KeyEvent.KEYCODE_DPAD_DOWN -> PlayerRemoteKey.NAVIGATION
                        android.view.KeyEvent.KEYCODE_DPAD_CENTER,
                        android.view.KeyEvent.KEYCODE_ENTER,
                        android.view.KeyEvent.KEYCODE_NUMPAD_ENTER,
                        android.view.KeyEvent.KEYCODE_SPACE -> PlayerRemoteKey.ACTIVATE
                        android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> PlayerRemoteKey.PLAY_PAUSE
                        android.view.KeyEvent.KEYCODE_MEDIA_PLAY -> PlayerRemoteKey.PLAY
                        android.view.KeyEvent.KEYCODE_MEDIA_PAUSE -> PlayerRemoteKey.PAUSE
                        android.view.KeyEvent.KEYCODE_MEDIA_REWIND -> PlayerRemoteKey.REWIND
                        android.view.KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> PlayerRemoteKey.FAST_FORWARD
                        android.view.KeyEvent.KEYCODE_MEDIA_NEXT -> PlayerRemoteKey.NEXT
                        else -> PlayerRemoteKey.OTHER
                    }
                    // While "Pular abertura" shows over hidden controls, OK skips (like streaming apps).
                    val skipOffer = (recapDecision as? IntroSkipDecision.ShowButton) ?: (introDecision as? IntroSkipDecision.ShowButton)
                    if (skipOffer != null && !showControls && remoteKey == PlayerRemoteKey.ACTIVATE &&
                        event.type == KeyEventType.KeyDown && nativeEvent.repeatCount == 0 &&
                        !showAudioDialog && !showSubtitleDialog && !showSourcesDialog
                    ) {
                        consumedWakeKey = nativeEvent.keyCode
                        skipIntro(skipOffer.skipToMs, automatic = false)
                        return@onPreviewKeyEvent true
                    }
                    // While the next-episode card shows, OK plays the next episode (controls open or not),
                    // unless the card's close button has the focus.
                    if (showNextVideoPopup && nextVideo != null && !nextCardCloseFocused && remoteKey == PlayerRemoteKey.ACTIVATE &&
                        event.type == KeyEventType.KeyDown && nativeEvent.repeatCount == 0 &&
                        !showAudioDialog && !showSubtitleDialog && !showSourcesDialog
                    ) {
                        consumedWakeKey = nativeEvent.keyCode
                        onPlayNext()
                        return@onPreviewKeyEvent true
                    }
                    when (playerRemoteAction(
                        key = remoteKey,
                        controlsVisible = showControls,
                        overlayVisible = showAudioDialog || showSubtitleDialog || showSourcesDialog || showFatalPlaybackError,
                        isKeyDown = event.type == KeyEventType.KeyDown,
                        isRepeat = nativeEvent.repeatCount > 0,
                        hasNextVideo = nextVideo != null,
                    )) {
                        PlayerRemoteAction.HAND_OFF -> false
                        PlayerRemoteAction.SHOW_CONTROLS -> {
                            consumedWakeKey = nativeEvent.keyCode
                            resetActivityTimer()
                            true
                        }
                        PlayerRemoteAction.TOGGLE_PLAYBACK -> { controlsActions.onPlayPause(); true }
                        PlayerRemoteAction.PLAY -> {
                            player?.play()
                            onPausedChanged(false)
                            resetActivityTimer()
                            true
                        }
                        PlayerRemoteAction.PAUSE -> {
                            player?.pause()
                            onPausedChanged(true)
                            resetActivityTimer()
                            true
                        }
                        PlayerRemoteAction.SEEK_BACK -> { controlsActions.onSkipBack(); true }
                        PlayerRemoteAction.SEEK_FORWARD -> { controlsActions.onSkipForward(); true }
                        PlayerRemoteAction.PLAY_NEXT -> { onPlayNext(); true }
                    }
                },
        ) {
            // Backend-provided player view.
            key(player, activeUri) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .then(if (controlsBackdrop != null) Modifier.layerBackdrop(controlsBackdrop) else Modifier)
                ) {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { context ->
                            (player?.createView(context) ?: View(context)).apply {
                                keepScreenOn = true
                                isFocusable = false
                                isFocusableInTouchMode = false
                                if (this is ViewGroup) descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                                onAttachView(this)
                            }
                        },
                        update = {
                            player?.setResizeMode(resizeMode)
                            player?.setSubtitleStyle(subtitleStyle)
                        }
                    )
                }
            }

        DisposableEffect(player, activeUri) {
            onDispose { onDetachView() }
        }

        // Keep a key-event target alive while the overlay is hidden. The native video view
        // must not take focus away from the Compose controls or eat the remote's D-pad keys.
        Box(
            Modifier.fillMaxSize()
                .focusRequester(videoSurfaceFocus)
                .focusProperties { canFocus = !showControls && !showAudioDialog && !showSubtitleDialog && !showSourcesDialog && !showFatalPlaybackError }
                .focusable()
        )

        // Tap / swipe gesture layer. Detection + the transient HUDs live in PlayerGestures.kt;
        // player-owned actions are routed back through callbacks so the gesture layer never
        // touches showControls directly (VLC-style decoupling).
        Box(
            modifier = Modifier
                .fillMaxSize()
                .playerGestures(
                    state = gestureState,
                    audioManager = audioManager,
                    activity = activity,
                    context = context,
                    position = { positionMs },
                    duration = { durationMs },
                    onGestureStart = {
                        // A drag started: drop the controls and cancel any pending tap toggle so a
                        // quick flick can't later flash the overlay back on.
                        singleTapJob?.cancel()
                        singleTapJob = null
                        showControls = false
                    },
                    onSingleTap = {
                        singleTapJob?.cancel()
                        singleTapJob = coroutineScope.launch {
                            delay(250)
                            if (showControls) {
                                showControls = false
                            } else {
                                resetActivityTimer()
                            }
                            singleTapJob = null
                        }
                    },
                    onDoubleTapSeek = { forward ->
                        singleTapJob?.cancel()
                        singleTapJob = null
                        showControls = false
                        val seekDur = profileSettings?.seekTimeDuration ?: 10000L
                        val newPos = if (forward) {
                            (positionMs + seekDur).coerceAtMost(durationMs)
                        } else {
                            (positionMs - seekDur).coerceAtLeast(0)
                        }
                        seekToSilently(newPos)
                    },
                    onSeekCommit = { seekToSilently(it) },
                    key1 = player,
                    key2 = activeUri,
                )
        )

        // Playback error overlay — shown when the codec/source fails so it's visible instead
        // of an infinite buffering spinner, with a one-tap retry.
        if (showFatalPlaybackError) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xCC000000)),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                    modifier = Modifier.padding(horizontal = 32.dp),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.ErrorOutline,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(40.dp),
                    )
                    Text(
                        text = "Não foi possível reproduzir esta fonte",
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        fontSize = 17.sp,
                    )
                    Text(
                        text = playbackError ?: "",
                        color = Color.White.copy(alpha = 0.7f),
                        fontSize = 13.sp,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        ThemedButton(text = "Voltar", onClick = onBack)
                        ThemedButton(
                            text = "Tentar novamente",
                            modifier = Modifier.focusRequester(errorRetryFocus),
                            onClick = {
                                playbackError = null
                                player?.retry()
                            },
                        )
                    }
                }
            }
        }

        if (playbackError != null && !showFatalPlaybackError) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 72.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color(0xD9141422))
                    .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(12.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp)
            ) {
                Text(
                    text = playbackError ?: "",
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        // Floating Stats Overlay Panel
        if (showStatsPanel && torrentStats != null) {
            // Full-screen backdrop detector to close the stats panel when clicking outside
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) {
                        detectTapGestures {
                            showStatsPanel = false
                        }
                    }
            ) {
                val stats = torrentStats!!
                val downSpeed = stats.optDouble("downloadSpeed", 0.0)
                val upSpeed = stats.optDouble("uploadSpeed", 0.0)
                val activePeers = stats.optLong("peers", 0L)
                val swarmSize = stats.optLong("swarmSize", 0L)
                val totalDown = stats.optLong("downloaded", 0L)

                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = 80.dp, end = 20.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color(0xCC101018))
                        .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(12.dp))
                        .pointerInput(Unit) {
                            detectTapGestures {
                                // Consume taps inside the stats card so they do not propagate to the backdrop and close it
                            }
                        }
                        .padding(14.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                text = "Estatísticas do torrent",
                                color = AccentPurple,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                            )
                            ThemedIconButton(
                                imageVector = Icons.Outlined.Close,
                                contentDescription = "Fechar informações",
                                onClick = { showStatsPanel = false; resetActivityTimer() },
                                modifier = Modifier.size(48.dp),
                            )
                        }
                        HorizontalDivider(color = Color(0x22FFFFFF), modifier = Modifier.width(160.dp))
                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.width(160.dp)
                        ) {
                            Text("Download", color = Color.Gray, fontSize = 12.sp)
                            Text(formatSpeed(downSpeed), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                        }
                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.width(160.dp)
                        ) {
                            Text("Upload", color = Color.Gray, fontSize = 12.sp)
                            Text(formatSpeed(upSpeed), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                        }
                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.width(160.dp)
                        ) {
                            Text("Peers", color = Color.Gray, fontSize = 12.sp)
                            Text("$activePeers / $swarmSize", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                        }
                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.width(160.dp)
                        ) {
                            Text("Baixado", color = Color.Gray, fontSize = 12.sp)
                            Text(formatBytes(totalDown), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        // Buffer Loading Overlay
        if (isBuffering && !showLoadingOverlay) {
            CircularProgressIndicator(
                color = AccentPurple,
                modifier = Modifier
                    .align(Alignment.Center)
                    .size(56.dp)
            )
        }

        // Transient gesture HUDs — volume/brightness bar, swipe-seek preview, double-tap indicators.
        PlayerGestureOverlays(
            state = gestureState,
            modifier = Modifier.fillMaxSize(),
        )

        when (globalUiStyle) {
            "modern" -> {
                CompositionLocalProvider(LocalGlassAlpha provides globalGlassAlpha) {
                    ModernPlayerControls(
                        state = controlsState,
                        actions = controlsActions,
                        backdrop = controlsBackdrop,
                        glassEffectsMode = glassEffectsMode,
                        hapticsEnabled = glassHapticsEnabled,
                        hapticsIntensity = hapticsIntensity,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            }
            else -> ClassicPlayerControls(
                state = controlsState,
                actions = controlsActions,
                backdrop = controlsBackdrop,
                modifier = Modifier.fillMaxSize(),
            )
        }

        portugueseNotice?.let { notice ->
            Text(
                text = notice,
                color = Color.White,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 28.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(Color(0xE6141422))
                    .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(999.dp))
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }

        // No Seeds / Too Slow Banner ΓÇö independent of showControls, opposite corner from the next-episode popup
        if (showNoSeedsBanner) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 80.dp)
            ) {
                NoSeedsBanner(
                    reason = noSeedsReason ?: "Nenhuma seed encontrada para esta fonte.",
                    onPlayNextBestStream = onPlayNextBestStream,
                )
            }
        }

        // Skip intro — only inside a reliable opening interval. Above the controls while they are
        // visible (reachable with the D-pad there), lower when they hide; OK skips then.
        val skipDecision = (recapDecision as? IntroSkipDecision.ShowButton) ?: (introDecision as? IntroSkipDecision.ShowButton)
        val skipLabel = if (recapDecision is IntroSkipDecision.ShowButton) "Pular recapitulação" else "Pular abertura"
        // Kept while the button fades out after the skip.
        var lastSkipToMs by remember { mutableLongStateOf(0L) }
        if (skipDecision != null) lastSkipToMs = skipDecision.skipToMs
        AnimatedVisibility(
            visible = skipDecision != null,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 38.dp, bottom = if (showControls) 150.dp else 48.dp),
        ) {
            SkipIntroButton(
                onClick = { skipIntro(lastSkipToMs, automatic = false) },
                showOkHint = !showControls,
                label = skipLabel,
            )
        }

        // Next Episode Popup — shown near the end of an episode, independent of showControls, no animation
        if (showNextVideoPopup && nextVideo != null) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 20.dp, bottom = 90.dp)
            ) {
                NextEpisodePopup(
                    video = nextVideo,
                    onPlayNext = onPlayNext,
                    onDismiss = onDismissNextVideoPopup,
                    onCloseFocusChanged = { nextCardCloseFocused = it },
                )
            }
        }

        // Cinematic preparation layer: continues the streams-screen loading state until the
        // first frame plays, then fades out over the video. Not focusable; input is unchanged.
        PlaybackLoadingOverlay(
            info = loadingInfo,
            visible = showLoadingOverlay,
            startVisible = loadingInfo != null,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

    // Sources ("Fontes"): every source found, best first; picking one switches to it.
    if (showSourcesDialog) {
        SourcesDialog(
            sources = sources,
            currentKey = currentSourceKey,
            onSelect = { option ->
                showSourcesDialog = false
                if (option.key != currentSourceKey) onSelectSource(option)
            },
            onDismiss = { showSourcesDialog = false },
        )
    }

    // Audio Tracks Dialogue
    if (showAudioDialog) {
        AudioTracksDialog(
            tracks = runtimeState.audioTracks,
            onSelect = { track ->
                player?.selectAudioTrack(track.id)
                onAudioTrackSelected(track)
                showAudioDialog = false
            },
            onDismiss = { showAudioDialog = false }
        )
    }

    // Subtitle Tracks Dialogue
    if (showSubtitleDialog) {
        WebSubtitlesDialog(
            tracks = runtimeState.subtitleTracks,
            subtitlesDisabled = runtimeState.subtitlesDisabled,
            subtitlesLanguage = profileSettings?.subtitlesLanguage,
            interfaceLanguage = profileSettings?.interfaceLanguage,
            subtitleStyle = subtitleStyle,
            onSelectTrack = { track ->
                player?.selectSubtitleTrack(track.id)
                onSubtitleTrackSelected(track)
                showSubtitleDialog = false
            },
            onDisableSubtitles = {
                player?.disableSubtitles()
                onSubtitlesDisabled()
                showSubtitleDialog = false
            },
            onSubtitleSizeChange = { size ->
                subtitleSizePercent = size
                onSubtitleStyleChanged(subtitleStyle.copy(sizePercent = size))
            },
            onSubtitleOffsetChange = { offset ->
                subtitleOffsetPercent = offset
                onSubtitleStyleChanged(subtitleStyle.copy(offsetPercent = offset))
            },
            onSubtitleDelayChange = { delay ->
                subtitleDelayMs = delay
                onSubtitleStyleChanged(subtitleStyle.copy(delayMs = delay))
            },
            onImportLocalSubtitle = {
                localSubtitleLauncher.launch(
                    arrayOf(
                        "application/x-subrip",
                        "text/vtt",
                        "text/plain",
                        "application/octet-stream",
                    )
                )
            },
            onDismiss = { showSubtitleDialog = false }
        )
    }
}

@Composable
fun NoSeedsBanner(
    reason: String,
    onPlayNextBestStream: () -> Unit,
) {
    Row(
        modifier = Modifier
            .widthIn(max = 720.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0xF2141422))
            .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(
            imageVector = Icons.Outlined.ErrorOutline,
            contentDescription = null,
            tint = Color(0xFFFFC66D),
            modifier = Modifier.size(20.dp),
        )
        Text(
            text = reason,
            color = Color.White,
            fontSize = 13.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.weight(1f),
        )
        ThemedButton(
            text = "Tentar a próxima melhor fonte",
            onClick = onPlayNextBestStream,
            containerColor = AccentPurple,
        )
    }
}

@Composable
fun NextEpisodePopup(
    video: com.stremio.core.types.resource.Video,
    onPlayNext: () -> Unit,
    onDismiss: () -> Unit,
    onCloseFocusChanged: (Boolean) -> Unit = {},
) {
    Row(
        modifier = Modifier
            .width(300.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0xF2141422))
            .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            modifier = Modifier
                .size(width = 64.dp, height = 40.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(Color(0xFF1A1A26)),
        ) {
            if (video.thumbnail != null) {
                AsyncImage(
                    model = video.thumbnail,
                    contentDescription = null,
                    modifier = Modifier.fillMaxSize(),
                    contentScale = ContentScale.Crop,
                )
            }
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            val seriesInfo = video.seriesInfo
            Text(
                text = if (seriesInfo != null) "Next: S${seriesInfo.season}E${seriesInfo.episode}" else "Próximo episódio",
                color = MutedText,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
            )
            Text(
                text = video.title,
                color = Color.White,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        ThemedIconButton(
            imageVector = Icons.Outlined.Close,
            contentDescription = "Dispensar",
            onClick = onDismiss,
            modifier = Modifier
                .size(48.dp)
                .onFocusChanged { onCloseFocusChanged(it.hasFocus) },
        )
        ThemedIconButton(
            imageVector = Icons.Filled.PlayArrow,
            contentDescription = "Reproduzir próximo episódio",
            onClick = onPlayNext,
            modifier = Modifier
                .size(48.dp),
            selected = true,
        )
    }
}

@Composable
fun SourcesDialog(
    sources: List<com.stremio.mobile.data.model.StreamOption>,
    currentKey: String?,
    onSelect: (com.stremio.mobile.data.model.StreamOption) -> Unit,
    onDismiss: () -> Unit,
) {
    val surfaceColor = themedSurfaceColor()
    val initialIndex = sources.indexOfFirst { it.key == currentKey }.coerceAtLeast(0)
    val initialFocus = remember { FocusRequester() }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialIndex)
    Dialog(onDismissRequest = onDismiss) {
        LaunchedEffect(Unit) {
            delay(80)
            runCatching { initialFocus.requestFocus() }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth(0.9f)
                .heightIn(max = 460.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(surfaceColor)
                .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
                .padding(20.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(text = "Fontes", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text(
                    text = "A melhor fonte já é escolhida sozinha. Escolha outra só se quiser.",
                    color = MutedText,
                    fontSize = 12.sp,
                )
                LazyColumn(
                    state = listState,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.weight(1f, fill = false),
                ) {
                    itemsIndexed(sources, key = { _, option -> option.key }) { index, option ->
                        val selected = option.key == currentKey
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .then(if (index == initialIndex) Modifier.focusRequester(initialFocus) else Modifier)
                                .tvFocusTarget(cornerRadius = 8.dp, focusedScale = 1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (selected) Color(0x337457F2) else Color.Transparent)
                                .clickable { onSelect(option) }
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = (if (selected) "▶ " else "") + option.name.replace('\n', ' '),
                                color = if (selected) Color.White else Color(0xFFE2E2E6),
                                fontSize = 14.sp,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            com.stremio.mobile.presentation.components.StreamBadges(option)
                            (option.cleanDescription ?: option.description)?.takeIf { it.isNotBlank() }?.let {
                                Text(text = it, color = MutedText, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
                ThemedTextButton(
                    text = "Fechar",
                    onClick = onDismiss,
                    modifier = Modifier.align(Alignment.End).then(if (sources.isEmpty()) Modifier.focusRequester(initialFocus) else Modifier),
                )
            }
        }
    }
}

@Composable
fun AudioTracksDialog(
    tracks: List<PlayerTrackOption>,
    onSelect: (PlayerTrackOption) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val surfaceColor = themedSurfaceColor()
    val initialTrackIndex = tracks.indexOfFirst { it.selected }.coerceAtLeast(0)
    val initialTrackId = tracks.getOrNull(initialTrackIndex)?.id
    val initialFocus = remember { FocusRequester() }
    val listState = rememberLazyListState(initialFirstVisibleItemIndex = initialTrackIndex)
    Dialog(onDismissRequest = onDismiss) {
        LaunchedEffect(Unit) {
            delay(80)
            initialFocus.requestFocus()
        }
        Box(
            modifier = Modifier
                .fillMaxWidth(0.9f)
                .heightIn(max = 420.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(surfaceColor)
                .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
                .padding(20.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(
                    text = "Faixas de áudio",
                    color = Color.White,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                )
                LazyColumn(
                    state = listState,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.weight(1f, fill = false)
                ) {
                    items(tracks) { track ->
                        TrackInfoRow(
                            title = LanguageCatalog.label(context, track.languageCode ?: track.language),
                            subtitle = track.label,
                            isSelected = track.selected,
                            onClick = { onSelect(track) },
                            modifier = if (track.id == initialTrackId) Modifier.focusRequester(initialFocus) else Modifier,
                        )
                    }
                }
                ThemedTextButton(
                    text = "Fechar",
                    onClick = onDismiss,
                    modifier = Modifier.align(Alignment.End).then(if (tracks.isEmpty()) Modifier.focusRequester(initialFocus) else Modifier)
                )
            }
        }
    }
}

@Composable
fun WebSubtitlesDialog(
    tracks: List<PlayerTrackOption>,
    subtitlesDisabled: Boolean,
    subtitlesLanguage: String?,
    interfaceLanguage: String?,
    subtitleStyle: PlayerSubtitleStyle,
    onSelectTrack: (PlayerTrackOption) -> Unit,
    onDisableSubtitles: () -> Unit,
    onSubtitleSizeChange: (Int) -> Unit,
    onSubtitleOffsetChange: (Int) -> Unit,
    onSubtitleDelayChange: (Long) -> Unit,
    onImportLocalSubtitle: () -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val initialFocus = remember { FocusRequester() }
    val clipboard = remember(context) {
        context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    }
    val surfaceColor = themedSurfaceColor()
    val selectedTrack = tracks.firstOrNull { it.selected }
    val selectedLanguage = if (subtitlesDisabled) null else selectedTrack?.let { subtitleLanguageCode(it) }
    val subtitleLanguages = remember(tracks, subtitlesLanguage, interfaceLanguage, context) {
        val priority = listOfNotNull(
            LanguageCatalog.LOCAL_SUBTITLES_LANGUAGE,
            LanguageCatalog.toCode(subtitlesLanguage),
            LanguageCatalog.toCode(interfaceLanguage),
        ).distinct()
        tracks.mapNotNull { subtitleLanguageCode(it) }
            .distinct()
            .sortedWith(
                compareBy<String> { code ->
                    priority.indexOf(code).takeIf { it >= 0 } ?: Int.MAX_VALUE
                }.thenBy { code ->
                    LanguageCatalog.label(context, code).lowercase(java.util.Locale.ROOT)
                }
            )
    }
    val variants = remember(tracks, selectedLanguage) {
        if (selectedLanguage == null) {
            emptyList()
        } else {
            tracks.filter { subtitleLanguageCode(it) == selectedLanguage }
                .sortedWith(
                    compareBy<PlayerTrackOption> { subtitleOriginPriority(it) }
                        .thenBy { it.label.lowercase(java.util.Locale.ROOT) }
                )
        }
    }

    fun selectFirstForLanguage(language: String?) {
        if (language == null) {
            onDisableSubtitles()
            return
        }
        tracks.filter { subtitleLanguageCode(it) == language }
            .sortedWith(
                compareBy<PlayerTrackOption> { subtitleOriginPriority(it) }
                    .thenBy { it.label.lowercase(java.util.Locale.ROOT) }
            )
            .firstOrNull()
            ?.let(onSelectTrack)
    }

    fun copyText(label: String, value: String) {
        clipboard.setPrimaryClip(ClipData.newPlainText(label, value))
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        LaunchedEffect(Unit) {
            delay(80)
            initialFocus.requestFocus()
        }
        Box(
            modifier = Modifier
                .fillMaxWidth(0.9f)
                .fillMaxHeight(0.88f)
                .clip(RoundedCornerShape(16.dp))
                .background(surfaceColor)
                .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
                .padding(18.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "Legendas",
                        color = Color.White,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    ThemedButton(
                        onClick = onImportLocalSubtitle,
                        containerColor = Color.Transparent,
                    ) {
                        Icon(
                            imageVector = Icons.Outlined.FileOpen,
                            contentDescription = null,
                            tint = AccentPurple,
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(Modifier.width(6.dp))
                        Text("Local", color = AccentPurple, fontWeight = FontWeight.Bold)
                    }
                }

                Row(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Column(
                        modifier = Modifier.weight(0.9f),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        MenuHeader("Idiomas")
                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            item {
                                TrackRow(
                                    label = "Desativadas",
                                    isSelected = selectedLanguage == null,
                                    modifier = Modifier.focusRequester(initialFocus),
                                    onClick = { selectFirstForLanguage(null) }
                                )
                            }
                            items(subtitleLanguages) { code ->
                                TrackRow(
                                    label = LanguageCatalog.label(context, code),
                                    isSelected = selectedLanguage == code,
                                    onClick = { selectFirstForLanguage(code) }
                                )
                            }
                        }
                    }

                    Column(
                        modifier = Modifier.weight(1.25f),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        MenuHeader("Variantes")
                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            if (variants.isEmpty()) {
                                item {
                                    Text(
                                        text = "Desativadas",
                                        color = MutedText,
                                        fontSize = 13.sp,
                                        modifier = Modifier.padding(12.dp)
                                    )
                                }
                            } else {
                                items(variants) { track ->
                                    SubtitleVariantRow(
                                        track = track,
                                        onSelect = { onSelectTrack(track) },
                                        onOpenUrl = { url ->
                                            runCatching {
                                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                                            }
                                        },
                                        onCopyUrl = { url -> copyText("URL da legenda", url) },
                                        onCopyId = { id -> copyText("ID da legenda", id) },
                                    )
                                }
                            }
                        }
                    }

                    Column(
                        modifier = Modifier.width(210.dp).fillMaxHeight().verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        MenuHeader("Ajustes")
                        Stepper(
                            label = "ATRASO",
                            value = subtitleStyle.delayMs / 1000f,
                            unit = "s",
                            step = 0.25f,
                            min = -10.0f,
                            max = 10.0f,
                            formatValue = { String.format(java.util.Locale.US, if (it >= 0) "+%.2f" else "%.2f", it) },
                            onChange = { onSubtitleDelayChange((it * 1000).roundToLong()) }
                        )
                        Stepper(
                            label = "TAMANHO",
                            value = subtitleStyle.sizePercent.toFloat(),
                            unit = "%",
                            step = 25f,
                            min = 75f,
                            max = 250f,
                            formatValue = { "${it.toInt()}" },
                            onChange = { onSubtitleSizeChange(it.roundToInt()) }
                        )
                        Stepper(
                            label = "POSIÇÃO",
                            value = subtitleStyle.offsetPercent.toFloat(),
                            unit = "%",
                            step = 1f,
                            min = 0f,
                            max = 100f,
                            formatValue = { "${it.toInt()}" },
                            onChange = { onSubtitleOffsetChange(it.roundToInt()) }
                        )
                    }
                }

                ThemedTextButton(
                    text = "Fechar",
                    onClick = onDismiss,
                    modifier = Modifier.align(Alignment.End)
                )
            }
        }
    }
}

@Composable
private fun MenuHeader(label: String) {
    Text(
        text = label,
        color = Color.Gray,
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(start = 2.dp)
    )
}

@Composable
private fun TrackInfoRow(
    title: String,
    subtitle: String,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 54.dp)
            .tvFocusTarget(cornerRadius = 8.dp, focusedScale = 1f)
            .clip(RoundedCornerShape(8.dp))
            .background(if (isSelected) Color(0x337457F2) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = title,
                color = if (isSelected) Color.White else Color(0xFFE2E2E6),
                fontSize = 14.sp,
                fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitle,
                color = MutedText,
                fontSize = 12.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (isSelected) {
            Icon(
                imageVector = Icons.Outlined.Check,
                contentDescription = null,
                tint = AccentPurple,
                modifier = Modifier
                    .padding(start = 8.dp)
                    .size(18.dp)
            )
        }
    }
}

@Composable
private fun SubtitleVariantRow(
    track: PlayerTrackOption,
    onSelect: () -> Unit,
    onOpenUrl: (String) -> Unit,
    onCopyUrl: (String) -> Unit,
    onCopyId: (String) -> Unit,
) {
    val downloadUrl = track.fallbackUrl ?: track.url
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 58.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(if (track.selected) Color(0x337457F2) else Color.Transparent)
            .padding(start = 12.dp, end = 6.dp, top = 8.dp, bottom = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(
            modifier = Modifier.weight(1f)
                .heightIn(min = 48.dp)
                .tvFocusTarget(cornerRadius = 8.dp, focusedScale = 1f)
                .clickable(onClick = onSelect)
                .padding(horizontal = 6.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Text(
                text = track.label,
                color = if (track.selected) Color.White else Color(0xFFE2E2E6),
                fontSize = 13.sp,
                fontWeight = if (track.selected) FontWeight.Bold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = subtitleOriginLabel(track),
                color = MutedText,
                fontSize = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        if (!track.embedded) {
            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                if (!downloadUrl.isNullOrBlank()) {
                    ThemedIconButton(
                        imageVector = Icons.AutoMirrored.Outlined.OpenInNew,
                        contentDescription = "Abrir URL da legenda",
                        onClick = { onOpenUrl(downloadUrl) },
                        modifier = Modifier.size(48.dp)
                    )
                    ThemedIconButton(
                        imageVector = Icons.Outlined.ContentCopy,
                        contentDescription = "Copiar URL da legenda",
                        onClick = { onCopyUrl(downloadUrl) },
                        modifier = Modifier.size(48.dp)
                    )
                }
                if (!track.addonSubtitleId.isNullOrBlank()) {
                    ThemedIconButton(
                        imageVector = Icons.Outlined.Badge,
                        contentDescription = "Copiar ID da legenda",
                        onClick = { onCopyId(track.addonSubtitleId) },
                        modifier = Modifier.size(48.dp)
                    )
                }
            }
        }

        if (track.selected) {
            Icon(
                imageVector = Icons.Outlined.Check,
                contentDescription = null,
                tint = AccentPurple,
                modifier = Modifier
                    .padding(start = 4.dp)
                    .size(18.dp)
            )
        }
    }
}

private fun subtitleLanguageCode(track: PlayerTrackOption): String? {
    if (track.local) return LanguageCatalog.LOCAL_SUBTITLES_LANGUAGE
    return track.languageCode ?: LanguageCatalog.toCode(track.language) ?: "und"
}

private fun subtitleOriginPriority(track: PlayerTrackOption): Int = when {
    track.local || track.origin.equals("LOCAL", ignoreCase = true) -> 0
    track.embedded || track.origin.equals("EMBEDDED", ignoreCase = true) -> 1
    track.exclusive || track.origin.equals("EXCLUSIVE", ignoreCase = true) -> 2
    else -> 3
}

private fun subtitleOriginLabel(track: PlayerTrackOption): String = when {
    track.local || track.origin.equals("LOCAL", ignoreCase = true) -> "LOCAL"
    track.embedded || track.origin.equals("EMBEDDED", ignoreCase = true) -> "NO VÍDEO"
    track.exclusive || track.origin.equals("EXCLUSIVE", ignoreCase = true) -> "EXCLUSIVA"
    else -> track.origin
}

// Track Options helper data structure
data class TrackOption(
    val id: String,
    val label: String,
    val isSelected: Boolean
)

@Composable
fun TrackSelectorDialog(
    title: String,
    options: List<TrackOption>,
    hasNoneOption: Boolean = false,
    isNoneSelected: Boolean = false,
    onSelect: (TrackOption) -> Unit,
    onSelectNone: () -> Unit = {},
    onDismiss: () -> Unit
) {
    val surfaceColor = themedSurfaceColor()
    val initialFocus = remember { FocusRequester() }
    Dialog(onDismissRequest = onDismiss) {
        LaunchedEffect(Unit) {
            delay(80)
            initialFocus.requestFocus()
        }
        Box(
            modifier = Modifier
                .fillMaxWidth(0.9f)
                .heightIn(max = 400.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(surfaceColor)
                .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
                .padding(20.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(
                    text = title,
                    color = Color.White,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(bottom = 4.dp)
                )

                LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.weight(1f, fill = false)
                ) {
                    if (hasNoneOption) {
                        item {
                            TrackRow(
                                label = "Nenhuma",
                                isSelected = isNoneSelected,
                                onClick = onSelectNone,
                                modifier = Modifier.focusRequester(initialFocus),
                            )
                        }
                    }

                    items(options) { option ->
                        TrackRow(
                            label = option.label,
                            isSelected = option.isSelected && (!hasNoneOption || !isNoneSelected),
                            onClick = { onSelect(option) },
                            modifier = if (!hasNoneOption && option == options.firstOrNull()) Modifier.focusRequester(initialFocus) else Modifier,
                        )
                    }
                }

                ThemedTextButton(
                    text = "Fechar",
                    onClick = onDismiss,
                    modifier = Modifier.align(Alignment.End).then(if (!hasNoneOption && options.isEmpty()) Modifier.focusRequester(initialFocus) else Modifier)
                )
            }
        }
    }
}

@Composable
fun TrackRow(
    label: String,
    isSelected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .tvFocusTarget(cornerRadius = 8.dp, focusedScale = 1f)
            .clip(RoundedCornerShape(8.dp))
            .background(if (isSelected) Color(0x337457F2) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            color = if (isSelected) Color.White else Color(0xFFE2E2E6),
            fontSize = 15.sp,
            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Normal,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (isSelected) {
            Icon(
                imageVector = Icons.Outlined.Check,
                contentDescription = null,
                tint = AccentPurple,
                modifier = Modifier
                    .padding(start = 8.dp)
                    .size(18.dp)
            )
        }
    }
}

// Bytes Formatting Helper
private fun formatBytes(bytes: Long): String {
    if (bytes <= 0) return "0 B"
    val units = arrayOf("B", "KB", "MB", "GB", "TB")
    val digitGroups = (Math.log10(bytes.toDouble()) / Math.log10(1024.0)).toInt()
    return String.format("%.1f %s", bytes / Math.pow(1024.0, digitGroups.toDouble()), units[digitGroups])
}

// Speed Formatting Helper
private fun formatSpeed(bytesPerSec: Double): String {
    val kb = bytesPerSec / 1024.0
    if (kb < 1024.0) {
        return String.format("%.1f KB/s", kb)
    }
    val mb = kb / 1024.0
    return String.format("%.1f MB/s", mb)
}

// Network fetch stats helper
private fun fetchEngineStats(infoHash: String): String? {
    return try {
        val url = URL("http://127.0.0.1:11470/$infoHash/stats.json")
        val conn = url.openConnection() as HttpURLConnection
        conn.requestMethod = "GET"
        conn.connectTimeout = 1500
        conn.readTimeout = 1500
        if (conn.responseCode == 200) {
            conn.inputStream.bufferedReader().use { it.readText() }
        } else {
            null
        }
    } catch (e: Exception) {
        null
    }
}

private fun Context.findActivity(): Activity? {
    var context = this
    while (context is android.content.ContextWrapper) {
        if (context is Activity) return context
        context = context.baseContext
    }
    return null
}

@Composable
fun SubtitlesCustomizationDialog(
    options: List<TrackOption>,
    isNoneSelected: Boolean,
    subtitleSize: Float,
    subtitleOffset: Float,
    subtitleDelay: Float,
    onSubtitleSizeChange: (Float) -> Unit,
    onSubtitleOffsetChange: (Float) -> Unit,
    onSubtitleDelayChange: (Float) -> Unit,
    onSelect: (TrackOption) -> Unit,
    onSelectNone: () -> Unit,
    onDismiss: () -> Unit
) {
    val surfaceColor = themedSurfaceColor()
    val initialFocus = remember { FocusRequester() }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        LaunchedEffect(Unit) {
            delay(80)
            initialFocus.requestFocus()
        }
        Box(
            modifier = Modifier
                .fillMaxWidth(0.85f)
                .fillMaxHeight(0.85f)
                .clip(RoundedCornerShape(16.dp))
                .background(surfaceColor)
                .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(16.dp))
                .padding(20.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(
                    text = "Ajustes de legenda",
                    color = Color.White,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(bottom = 4.dp)
                )

                Row(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(20.dp)
                ) {
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "Faixas",
                            color = Color.Gray,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(bottom = 2.dp)
                        )

                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            item {
                                TrackRow(
                                    label = "Nenhuma",
                                    isSelected = isNoneSelected,
                                    onClick = onSelectNone,
                                    modifier = Modifier.focusRequester(initialFocus),
                                )
                            }

                            items(options) { option ->
                                TrackRow(
                                    label = option.label,
                                    isSelected = option.isSelected && !isNoneSelected,
                                    onClick = { onSelect(option) }
                                )
                            }
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxHeight()
                            .width(1.dp)
                            .background(Color(0x22FFFFFF))
                    )

                    Column(
                        modifier = Modifier.width(200.dp).fillMaxHeight().verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = "Personalizar",
                            color = Color.Gray,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(bottom = 2.dp)
                        )

                        Stepper(
                            label = "ATRASO",
                            value = subtitleDelay,
                            unit = "s",
                            step = 0.25f,
                            min = -10.0f,
                            max = 10.0f,
                            formatValue = { String.format(java.util.Locale.US, if (it >= 0) "+%.2f" else "%.2f", it) },
                            onChange = onSubtitleDelayChange
                        )

                        Stepper(
                            label = "TAMANHO",
                            value = subtitleSize * 100f,
                            unit = "%",
                            step = 25f,
                            min = 75f,
                            max = 250f,
                            formatValue = { "${it.toInt()}" },
                            onChange = { onSubtitleSizeChange(it / 100f) }
                        )

                        Stepper(
                            label = "POSIÇÃO",
                            value = subtitleOffset * 100f,
                            unit = "%",
                            step = 1f,
                            min = 0f,
                            max = 100f,
                            formatValue = { "${it.toInt()}" },
                            onChange = { onSubtitleOffsetChange(it / 100f) }
                        )
                    }
                }

                ThemedTextButton(
                    text = "Fechar",
                    onClick = onDismiss,
                    modifier = Modifier.align(Alignment.End)
                )
            }
        }
    }
}

@Composable
fun Stepper(
    label: String,
    value: Float?,
    unit: String,
    step: Float,
    min: Float? = null,
    max: Float? = null,
    disabled: Boolean = false,
    formatValue: (Float) -> String = { "${it.toInt()}" },
    onChange: (Float) -> Unit
) {
    val decreaseDisabled = disabled || value == null || (min != null && value <= min)
    val increaseDisabled = disabled || value == null || (max != null && value >= max)
    val valueLabel = if (disabled || value == null) "--" else formatValue(value) + unit

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier.width(180.dp)
    ) {
        Text(
            text = label,
            color = Color.Gray,
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold
        )

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0x1AFFFFFF))
                .padding(horizontal = 4.dp, vertical = 4.dp)
        ) {
            ThemedIconButton(
                imageVector = Icons.Outlined.Remove,
                contentDescription = "$label: diminuir",
                onClick = {
                    val current = value ?: return@ThemedIconButton
                    if (!disabled && (min == null || current > min)) {
                        onChange((current - step).coerceAtLeast(min ?: (current - step)))
                    }
                },
                enabled = !decreaseDisabled,
                modifier = Modifier.size(48.dp)
            )

            Text(
                text = valueLabel,
                color = if (disabled) Color.Gray else Color.White,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.width(56.dp),
                textAlign = androidx.compose.ui.text.style.TextAlign.Center
            )

            ThemedIconButton(
                imageVector = Icons.Outlined.Add,
                contentDescription = "$label: aumentar",
                onClick = {
                    val current = value ?: return@ThemedIconButton
                    if (!disabled && (max == null || current < max)) {
                        onChange((current + step).coerceAtMost(max ?: (current + step)))
                    }
                },
                enabled = !increaseDisabled,
                modifier = Modifier.size(48.dp)
            )
        }
    }
}

@Composable
private fun themedSurfaceColor(): Color {
    val theme = LocalGlobalUiTheme.current
    return if (theme.style == "modern") {
        Color.White.copy(alpha = (theme.glassAlpha * 0.42f + 0.10f).coerceIn(0.10f, 0.36f))
    } else {
        GlassSurface
    }
}

