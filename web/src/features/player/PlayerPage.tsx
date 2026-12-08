import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from '../../app/router';
import { useBackHandler } from '../../app/back';
import { AspectIcon, AudioIcon, BackIcon, CastIcon, ForwardIcon, FullscreenIcon, MuteIcon, NextIcon, PauseIcon, PlayIcon, RewindIcon, SpeedIcon, SubtitlesIcon, SwapIcon, VolumeIcon } from '../../components/icons';
import { Spinner } from '../../components/States';
import { useCore, useCoreState } from '../../services/stremio/CoreProvider';
import { srtToVtt, streamKind } from '../../services/stremio/streams';
import type { Player, Stream, StreamState, Subtitles } from '../../services/stremio/types';
import { PROGRESS_REPORT_INTERVAL_MS } from '../../shared/config';
import { browserCapabilities, candidateName, candidatesFrom, getPlaybackRequest, setPlaybackRequest, type PlaybackCandidate, type PlaybackRequest } from './playbackRequest';
import { DEFAULT_FAILOVER_CONFIG, FAILOVER_MESSAGES, PlaybackStartDetector, RANKED_MAX_ATTEMPTS, SourceFailoverSession } from '../../shared/sourceFailover';
import { hasPortugueseAudio, PT_BR, rankStreams, serverName, streamInsights } from '../../shared/streamRanking';
import { audioTier, canDecode, knownProbe, orderByAudio, playedTrack, probeStream, type AudioProbe } from '../../shared/mediaProbe';
import { findNext, focusElement, type Direction } from '../tv/spatialNav';
import { requestSourceList } from '../catalog/DetailsPage';
import { AudioPanel, CastPanel, FailoverPanel, MirrorPanel, SkipIntroButton, SourcesPanel, SubtitleOverlay, SubtitlesPanel } from './PlayerPanels';
import { androidIntentUrl, castOptions, detectMirrorPlatform, mirrorGuides, startMirroring, WEB_VIDEO_CASTER_PACKAGE, type MirrorVideo } from './screenMirror';
import { dropLegacyManualMarks, episodeRef, findIntro, IntroSkipTracker, useIntroSettings, type IntroDecision, type IntroInterval } from './introSkip';
import {
  ASPECT_MODES,
  formatSpeed,
  languageBase,
  languageName,
  meaningfulTrackName,
  nextSpeed,
  normalizeLanguage,
  pickAudioTrack,
  pickSubtitle,
  SPEEDS,
  type AspectMode,
  type SubtitleOption,
} from './playerOptions';
import { EXTERNAL_TRACK_LABEL, VideoEngine, type EngineError, type TrackOption } from './videoEngine';
import './player.css';

const SEEK_STEP_S = 10;
const CONTROLS_HIDE_MS = 3500;

export function PlayerPage() {
  const request = getPlaybackRequest();
  useEffect(() => {
    if (!request) navigate({ name: 'home' }, { replace: true });
  }, [request]);
  return request ? <FailoverPlayer initial={request} /> : null;
}

/**
 * Runs the automatic source switch around the player. Each attempt mounts a fresh
 * <PlayerView> (key), so the previous engine is destroyed before the next one starts and two
 * players never run together.
 */
function FailoverPlayer({ initial }: { initial: PlaybackRequest }) {
  // Best source first, then the next best ones (any addon), up to RANKED_MAX_ATTEMPTS.
  const config = useMemo(() => ({ ...DEFAULT_FAILOVER_CONFIG, enabled: true, ranked: true, maxAttempts: RANKED_MAX_ATTEMPTS }), []);
  // Live streams of the video: "Continuar assistindo" may start before FrostStream or BestCine answer.
  // Kept in a ref: addon answers must not restart the 30 s clock.
  const liveDetails = useCoreState('meta_details');
  const details = useRef(liveDetails);
  details.current = liveDetails;
  const [attempt, setAttempt] = useState({ request: initial, index: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const [allFailed, setAllFailed] = useState(false);
  const session = useRef<SourceFailoverSession<PlaybackCandidate> | null>(null);
  const timer = useRef<number>();
  const noticeTimer = useRef<number>();

  const showNotice = useCallback((message: string | null) => {
    window.clearTimeout(noticeTimer.current);
    setNotice(message);
    if (message) noticeTimer.current = window.setTimeout(() => setNotice((value) => (value === message ? null : value)), 6_000);
  }, []);

  const beginSession = useCallback(() => {
    session.current?.cancel();
    session.current = null;
    if (!config.enabled || !initial.candidate) return;
    session.current = new SourceFailoverSession<PlaybackCandidate>(config, (item) => item.key, (item) => item.addon);
    session.current.begin(initial.candidate);
  }, [config, initial]);

  useEffect(() => {
    beginSession();
    return () => {
      session.current?.cancel();
      window.clearTimeout(timer.current);
      window.clearTimeout(noticeTimer.current);
    };
  }, [beginSession]);

  /**
   * Every source of the title, best first and named "MW Server N" (the names given on the details
   * screen are kept); sources from addons that answered later get the next numbers.
   */
  const rankSources = useCallback((): PlaybackCandidate[] => {
    const live = candidatesFrom(details.current, initial.streamRequest?.path ?? null, initial.torrentsAvailable ?? false);
    const known = initial.alternatives ?? [];
    const seen = new Set<string>();
    // The same stream may come back from the core under another key: one entry per stream.
    const identity = (item: PlaybackCandidate) => item.stream.url ?? (item.stream.infoHash ? `${item.stream.infoHash}:${item.stream.fileIdx ?? ''}` : null);
    const merged = [...known, ...live].filter((item) => {
      const id = identity(item);
      if (seen.has(item.key) || (id !== null && seen.has(id))) return false;
      seen.add(item.key);
      if (id !== null) seen.add(id);
      return true;
    });
    const labels = new Map(known.filter((item) => item.label).map((item) => [item.key, item.label!] as const));
    let nextNumber = labels.size;
    const labelled = rankStreams(merged, browserCapabilities()).map((item) => ({ ...item, label: labels.get(item.key) ?? serverName(nextNumber++) }));
    // What the files really play (read from their headers): Portuguese with sound first, silent last.
    return orderByAudio(labelled, browserCapabilities(), labelled.map((item) => knownProbe(item.stream))).sort((a, b) => Number(b.playable) - Number(a.playable));
  }, [initial]);
  const sources = useMemo(() => rankSources().filter((item) => item.playable), [rankSources, liveDetails]);
  const nameOf = useCallback(
    (candidate: PlaybackCandidate) => candidate.label ?? rankSources().find((item) => item.key === candidate.key)?.label ?? candidateName(candidate),
    [rankSources],
  );

  const log = () => {
    const attempts = session.current?.attempts ?? [];
    if (attempts.length) console.info('[MW Play] troca de fonte', attempts[attempts.length - 1]);
  };

  const fail = useCallback(
    (outcome: 'timeout' | 'failed', reason: string) => {
      const current = session.current;
      if (!current?.isWaiting) return;
      window.clearTimeout(timer.current);
      const failed = current.current!;
      const candidates = rankSources().filter((item) => item.playable);
      const position = new Map(candidates.map((item, index) => [item.key, index] as const));
      const next = current.onFailed(outcome, reason, candidates, (a, b) => (position.get(a.key) ?? 0) - (position.get(b.key) ?? 0));
      log();
      if (!next) {
        // A definitive failure already stopped the player; a slow last source keeps loading in
        // case it still starts, with the choice to retry or pick another source.
        setAllFailed(true);
        return;
      }
      showNotice(FAILOVER_MESSAGES.switching(nameOf(failed), outcome, nameOf(next), config.startTimeoutMs));
      const request: PlaybackRequest = { ...initial, stream: next.stream, streamRequest: next.streamRequest, candidate: next };
      setPlaybackRequest(request);
      setAttempt((value) => ({ request, index: value.index + 1 }));
    },
    [config.startTimeoutMs, initial, nameOf, rankSources, showNotice],
  );

  // The 30 s clock covers preparing, opening and buffering, until the video really plays.
  useEffect(() => {
    if (!session.current?.isWaiting) return;
    timer.current = window.setTimeout(() => fail('timeout', 'não iniciou em ' + config.startTimeoutMs / 1000 + ' s'), config.startTimeoutMs);
    return () => window.clearTimeout(timer.current);
  }, [attempt, config.startTimeoutMs, fail]);

  const onStarted = useCallback(() => {
    const current = session.current;
    if (!current || current.onStarted() === null) return;
    window.clearTimeout(timer.current);
    log();
    setAllFailed(false);
    // A first start keeps any notice on screen (e.g. the switch away from a silent source).
    if (current.attempts.length > 1) showNotice(FAILOVER_MESSAGES.switched(nameOf(current.current!)));
  }, [nameOf, showNotice]);

  const onFailed = useCallback((reason: string) => fail('failed', reason), [fail]);

  // A source whose audio the browser cannot decode (Dolby, DTS…) plays in silence: move on to
  // the best source not known to be silent, at the same position.
  const silent = useRef(new Set<string>());
  const pickRef = useRef<(candidate: PlaybackCandidate) => void>(() => undefined);
  const onSilent = useCallback(
    (positionMs: number) => {
      const current = attempt.request.candidate;
      if (current) silent.current.add(current.key);
      const candidates = rankSources().filter((item) => item.playable && !silent.current.has(item.key));
      const next = candidates.find((item) => audioTier(item.stream, knownProbe(item.stream), browserCapabilities()) < 2) ?? candidates[0];
      const name = current ? nameOf(current) : 'Esta fonte';
      if (!next || silent.current.size > RANKED_MAX_ATTEMPTS) {
        showNotice(SILENT_MESSAGES.none(name));
        return;
      }
      switchPositionMs = positionMs > 0 ? positionMs : null;
      pickRef.current(next);
      showNotice(SILENT_MESSAGES.switching(name, nameOf(next)));
    },
    [attempt.request.candidate, nameOf, rankSources, showNotice],
  );

  const retry = () => {
    setAllFailed(false);
    showNotice(null);
    setPlaybackRequest(initial);
    beginSession();
    setAttempt((value) => ({ request: initial, index: value.index + 1 }));
  };

  const chooseAnother = () => {
    const back = initial.returnTo;
    requestSourceList();
    navigate({ name: 'detail', type: back.type, id: back.id, videoId: back.videoId }, { replace: true });
  };

  // "Fontes" in the player: the chosen source plays now; if it does not start, the next best follow.
  const pickSource = (candidate: PlaybackCandidate) => {
    setAllFailed(false);
    showNotice(null);
    session.current?.cancel();
    session.current = config.enabled ? new SourceFailoverSession<PlaybackCandidate>(config, (item) => item.key, (item) => item.addon) : null;
    session.current?.begin(candidate);
    const request: PlaybackRequest = { ...initial, stream: candidate.stream, streamRequest: candidate.streamRequest, candidate };
    setPlaybackRequest(request);
    setAttempt((value) => ({ request, index: value.index + 1 }));
  };

  pickRef.current = pickSource;

  return (
    <>
      <PlayerView
        key={attempt.index}
        request={attempt.request}
        onStarted={onStarted}
        onFailed={onFailed}
        onSilent={onSilent}
        sources={sources}
        currentSourceKey={attempt.request.candidate?.key ?? null}
        onPickSource={pickSource}
      />
      {notice && !allFailed && (
        <div className="player__notice" role="status">
          {notice}
        </div>
      )}
      {allFailed && <FailoverPanel onRetry={retry} onChooseAnother={chooseAnother} />}
    </>
  );
}

/** Seconds of playback with no decoded audio before a source counts as silent. */
const SILENT_AFTER_S = 4;

const SILENT_MESSAGES = {
  switching: (from: string, to: string) => `${from} está sem som neste navegador. Trocando para ${to}…`,
  none: (from: string) => `${from} está sem som neste navegador e não há outra fonte com áudio compatível. No app MW Play o som funciona.`,
};

/** Where the next source starts after an audio language switch (ms); null: from the library. */
let switchPositionMs: number | null = null;

/** True when the core's Player model belongs to this request (it may still hold the previous one). */
function belongsTo(player: Player | null, stream: Stream): boolean {
  const selected = player?.selected?.stream;
  if (!selected) return false;
  return (
    selected.url === stream.url &&
    selected.infoHash === stream.infoHash &&
    (selected.fileIdx ?? null) === (stream.fileIdx ?? null) &&
    selected.ytId === stream.ytId
  );
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const isIOS = typeof navigator !== 'undefined' && /iP(hone|ad|od)/.test(navigator.userAgent);

function PlayerView({
  request,
  onStarted,
  onFailed,
  onSilent = () => undefined,
  sources = [],
  currentSourceKey = null,
  onPickSource = () => undefined,
}: {
  request: PlaybackRequest;
  onStarted: () => void;
  onFailed: (reason: string) => void;
  /** The picture plays but the browser decodes no sound; with where it is (ms). */
  onSilent?: (positionMs: number) => void;
  /** Every playable source, best first ("MW Server N"), for the "Fontes" panel. */
  sources?: PlaybackCandidate[];
  currentSourceKey?: string | null;
  onPickSource?: (source: PlaybackCandidate) => void;
}) {
  const { core } = useCore();
  const player = useCoreState('player');
  const container = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const engine = useRef<VideoEngine | null>(null);
  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(true);
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [controls, setControls] = useState(true);
  const [error, setError] = useState<EngineError | null>(null);
  const [menu, setMenu] = useState<'audio' | 'subtitles' | 'mirror' | 'cast' | 'sources' | null>(null);
  const [tracksVersion, setTracksVersion] = useState(0);
  const [externalSubtitle, setExternalSubtitle] = useState<{ id: string; src: string } | null>(null);
  const [subtitleError, setSubtitleError] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [aspect, setAspect] = useState<AspectMode>('contain');
  const [subtitleId, setSubtitleId] = useState<string | null>(null);
  const [subtitleDelay, setSubtitleDelay] = useState(0);
  const [subtitleSizeChoice, setSubtitleSizeChoice] = useState<number | null>(null);
  const [subtitleOffsetChoice, setSubtitleOffsetChoice] = useState<number | null>(null);
  const [localSubtitles, setLocalSubtitles] = useState<{ id: string; name: string }[]>([]);
  const hideTimer = useRef<number>();
  const lastReport = useRef(0);
  const settings = useCoreState('ctx')?.profile.settings;

  const current = belongsTo(player, request.stream) ? player : null;
  const converted = current?.stream ?? null;
  const playableUrl = converted?.type === 'Ready' ? converted.content.url ?? null : null;
  const coreFailed = converted?.type === 'Err';

  // Per-title choices (tracks, subtitle delay/size/position, speed) live in the core's stream
  // state, as on Android. Read once when the model is ready; afterwards the local copy is the
  // source, since StreamStateChanged replaces the whole object.
  const streamState = useRef<StreamState | null>(null);
  useEffect(() => {
    if (!current || streamState.current) return;
    const saved = current.streamState ?? {};
    streamState.current = { ...saved };
    if (saved.playbackSpeed && (SPEEDS as readonly number[]).includes(saved.playbackSpeed)) setSpeed(saved.playbackSpeed);
    if (typeof saved.subtitleDelay === 'number') setSubtitleDelay(saved.subtitleDelay);
    if (typeof saved.subtitleSize === 'number') setSubtitleSizeChoice(saved.subtitleSize);
    if (typeof saved.subtitleOffset === 'number') setSubtitleOffsetChoice(saved.subtitleOffset);
  }, [current]);

  const saveStreamState = useCallback(
    (patch: Partial<StreamState>) => {
      if (!streamState.current) return;
      streamState.current = { ...streamState.current, ...patch };
      core.playerStreamStateChanged(streamState.current);
    },
    [core],
  );

  const subtitleSize = subtitleSizeChoice ?? settings?.subtitlesSize ?? 100;
  const subtitleOffset = subtitleOffsetChoice ?? settings?.subtitlesOffset ?? 5;

  // Hand the stream to the core (conversion + progress tracking); release it when leaving.
  useEffect(() => {
    core.loadPlayer(request.stream, request.streamRequest, request.metaRequest);
    return () => {
      core.unload('player');
    };
  }, [core, request]);

  // Exactly one engine per player screen; destroyed (download aborted) on exit.
  useEffect(() => {
    const element = video.current!;
    const instance = new VideoEngine(element, setError, () => setTracksVersion((value) => value + 1));
    engine.current = instance;
    return () => {
      instance.destroy();
      engine.current = null;
    };
  }, []);

  // Resume where the library says the user stopped (same source of truth as the apps); after a
  // language switch, exactly where the previous source was.
  const resumeMs = useRef(0);
  resumeMs.current = useMemo(() => {
    if (switchPositionMs !== null) return switchPositionMs;
    const state = current?.libraryItem?.state;
    if (!state || state.timeOffset <= 0) return 0;
    const videoId = request.streamRequest?.path.id ?? null;
    return state.video_id === null || state.video_id === videoId ? state.timeOffset : 0;
  }, [current?.libraryItem, request.streamRequest]);

  useEffect(() => {
    if (!playableUrl || !engine.current) return;
    setError(null);
    setStarted(false);
    setBuffering(true);
    switchPositionMs = null;
    engine.current.load(playableUrl, resumeMs.current).then(() => {
      video.current?.play().catch(() => setPaused(true));
    });
  }, [playableUrl]);

  // defaultPlaybackRate survives the reset a new source causes.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.defaultPlaybackRate = speed;
    element.playbackRate = speed;
  }, [speed, playableUrl]);

  const showControls = useCallback(() => {
    setControls(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!video.current?.paused) setControls(false);
    }, CONTROLS_HIDE_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  // Hiding the controls drops focus to <body>; when they come back the remote resumes on the
  // last control it used (or play/pause) instead of nowhere.
  const lastFocused = useRef<HTMLElement | null>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!controls) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const target = lastFocused.current?.isConnected ? lastFocused.current : playButton.current;
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [controls]);

  const togglePlay = useCallback(() => {
    const element = video.current;
    if (!element) return;
    if (element.paused) element.play().catch(() => undefined);
    else element.pause();
    showControls();
  }, [showControls]);

  const seekTo = useCallback(
    (seconds: number) => {
      const element = video.current;
      if (!element || !Number.isFinite(element.duration)) return;
      const target = Math.min(Math.max(0, seconds), element.duration);
      element.currentTime = target;
      setTime(target);
      core.playerSeek(target * 1000, element.duration * 1000);
      showControls();
    },
    [core, showControls],
  );

  const close = useCallback(() => {
    const back = request.returnTo;
    navigate({ name: 'detail', type: back.type, id: back.id, videoId: back.videoId }, { replace: true });
  }, [request]);

  // Skip intro: decided from the time updates this screen already receives; skipping is a seek
  // on the same <video>, so tracks and subtitles stay as they are.
  const episode = useMemo(
    () => episodeRef(request.returnTo.type, request.returnTo.id, request.streamRequest?.path.id ?? request.returnTo.videoId),
    [request],
  );
  const [introSettings] = useIntroSettings();
  const [introInterval, setIntroInterval] = useState<IntroInterval | null>(null);
  const introTracker = useRef(new IntroSkipTracker());
  introTracker.current.bind(episode);
  const [introSkipVersion, setIntroSkipVersion] = useState(0);
  useEffect(dropLegacyManualMarks, []);
  // Looked up once the duration is known (the databases match releases by duration), beside
  // playback: the video never waits for it.
  const knownDuration = duration > 0;
  useEffect(() => {
    setIntroInterval(null);
    if (!episode || !knownDuration || !introSettings.enabled) return;
    let active = true;
    findIntro(episode, (video.current?.duration ?? 0) * 1000).then((interval) => {
      if (active) setIntroInterval(interval);
    });
    return () => {
      active = false;
    };
  }, [episode, knownDuration, introSettings.enabled]);
  const introDecision: IntroDecision = useMemo(
    () => introTracker.current.decide(time * 1000, duration * 1000, introInterval, introSettings),
    // introSkipVersion: re-decide right after a skip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [time, duration, introInterval, introSettings, introSkipVersion],
  );
  const skipIntro = useCallback(
    (toMs: number, automatic: boolean) => {
      if (!introTracker.current.markSkipped(automatic)) return;
      setIntroSkipVersion((value) => value + 1);
      if (!automatic) {
        seekTo(toMs / 1000);
        return;
      }
      // Automatic skips do not wake the controls.
      const element = video.current;
      if (!element || !Number.isFinite(element.duration)) return;
      element.currentTime = toMs / 1000;
      setTime(toMs / 1000);
      core.playerSeek(toMs, element.duration * 1000);
    },
    [core, seekTo],
  );
  useEffect(() => {
    if (introDecision.kind === 'auto') skipIntro(introDecision.skipToMs, true);
  }, [introDecision, skipIntro]);

  useBackHandler(() => {
    if (menu) {
      setMenu(null);
      return true;
    }
    close();
    return true;
  });

  // Remote/keyboard: hidden controls wake on the first key without acting (like the TV app);
  // media keys and Space always act.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (menu) return;
      const key = event.key;
      if (key === ' ' || key === 'MediaPlayPause' || key === 'k') {
        if ((event.target as HTMLElement)?.tagName === 'BUTTON' && key === ' ') return;
        event.preventDefault();
        togglePlay();
        return;
      }
      if (key === 'MediaPlay') return void video.current?.play();
      if (key === 'MediaPause') return void video.current?.pause();
      if (key === 'MediaFastForward') return void seekTo((video.current?.currentTime ?? 0) + SEEK_STEP_S);
      if (key === 'MediaRewind') return void seekTo((video.current?.currentTime ?? 0) - SEEK_STEP_S);
      if (!controls && key === 'Enter' && introDecision.kind === 'button') {
        // While "Pular abertura" shows over hidden controls, OK skips (like streaming apps).
        event.preventDefault();
        event.stopPropagation();
        skipIntro(introDecision.skipToMs, false);
        return;
      }
      if (!controls && (key.startsWith('Arrow') || key === 'Enter')) {
        event.preventDefault();
        event.stopPropagation();
        showControls();
        return;
      }
      showControls();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [controls, introDecision, menu, seekTo, showControls, skipIntro, togglePlay]);

  // Video element events → UI state and core progress reports.
  useEffect(() => {
    const element = video.current!;
    const onTime = () => {
      setTime(element.currentTime);
      const now = Date.now();
      if (now - lastReport.current >= PROGRESS_REPORT_INTERVAL_MS && Number.isFinite(element.duration) && !element.paused) {
        lastReport.current = now;
        core.playerTimeChanged(element.currentTime * 1000, element.duration * 1000);
      }
    };
    const onPlay = () => {
      setPaused(false);
      core.playerPausedChanged(false);
      showControls();
    };
    const onPause = () => {
      setPaused(true);
      setControls(true);
      core.playerPausedChanged(true);
      if (Number.isFinite(element.duration)) core.playerTimeChanged(element.currentTime * 1000, element.duration * 1000);
    };
    const onWaiting = () => setBuffering(true);
    const onPlaying = () => {
      setBuffering(false);
      setStarted(true);
    };
    const onCanPlay = () => setBuffering(false);
    const onDuration = () => setDuration(Number.isFinite(element.duration) ? element.duration : 0);
    const onVolume = () => {
      setMuted(element.muted);
      setVolume(element.volume);
    };
    const onEnded = () => {
      setEnded(true);
      setControls(true);
      core.playerEnded();
    };
    const onError = () => {
      const mapped = engine.current?.mediaError();
      if (mapped) setError(mapped);
    };
    element.addEventListener('timeupdate', onTime);
    element.addEventListener('play', onPlay);
    element.addEventListener('pause', onPause);
    element.addEventListener('waiting', onWaiting);
    element.addEventListener('playing', onPlaying);
    element.addEventListener('canplay', onCanPlay);
    element.addEventListener('durationchange', onDuration);
    element.addEventListener('volumechange', onVolume);
    element.addEventListener('ended', onEnded);
    element.addEventListener('error', onError);
    element.textTracks.addEventListener?.('addtrack', () => setTracksVersion((value) => value + 1));
    return () => {
      element.removeEventListener('timeupdate', onTime);
      element.removeEventListener('play', onPlay);
      element.removeEventListener('pause', onPause);
      element.removeEventListener('waiting', onWaiting);
      element.removeEventListener('playing', onPlaying);
      element.removeEventListener('canplay', onCanPlay);
      element.removeEventListener('durationchange', onDuration);
      element.removeEventListener('volumechange', onVolume);
      element.removeEventListener('ended', onEnded);
      element.removeEventListener('error', onError);
    };
  }, [core, showControls]);

  // Browser media session: notification / lock screen / hardware media keys, where supported.
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: request.title,
      artist: request.subtitle ?? 'MW Play',
      artwork: request.backdrop ? [{ src: request.backdrop }] : [],
    });
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => void video.current?.play()],
      ['pause', () => video.current?.pause()],
      ['seekbackward', () => seekTo((video.current?.currentTime ?? 0) - SEEK_STEP_S)],
      ['seekforward', () => seekTo((video.current?.currentTime ?? 0) + SEEK_STEP_S)],
      ['seekto', (details) => details.seekTime !== undefined && seekTo(details.seekTime)],
    ];
    handlers.forEach(([action, handler]) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // Action not supported by this browser.
      }
    });
    return () => {
      session.metadata = null;
      handlers.forEach(([action]) => {
        try {
          session.setActionHandler(action, null);
        } catch {
          // Ignore.
        }
      });
    };
  }, [request, seekTo]);

  // Addon subtitles: fetched, converted to WebVTT and attached as a blob track.
  const externalSubtitles: Subtitles[] = useMemo(() => {
    const fromAddons = current?.subtitles ?? [];
    const fromStream = request.stream.subtitles ?? [];
    const seen = new Set<string>();
    return [...fromStream, ...fromAddons].filter((item) => {
      const id = externalSubtitleId(item);
      if (!item.url || seen.has(item.url) || seen.has(id)) return false;
      seen.add(item.url).add(id);
      return true;
    });
  }, [current?.subtitles, request.stream.subtitles]);

  // Converted addon/local subtitles, kept for re-selection and released with the screen.
  const subtitleBlobs = useRef(new Map<string, string>());
  useEffect(() => {
    const blobs = subtitleBlobs.current;
    return () => {
      blobs.forEach((src) => URL.revokeObjectURL(src));
      blobs.clear();
    };
  }, []);

  // Text tracks are enabled as `hidden` (cues load, nothing drawn natively); the overlay renders.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    Array.from(element.textTracks).forEach((track) => {
      if (track.label === EXTERNAL_TRACK_LABEL) track.mode = externalSubtitle ? 'hidden' : 'disabled';
    });
  }, [externalSubtitle, tracksVersion]);

  const audioTracks: TrackOption[] = useMemo(() => engine.current?.audioTracks() ?? [], [tracksVersion, started]);
  const embeddedSubtitles: TrackOption[] = useMemo(() => engine.current?.embeddedSubtitles() ?? [], [tracksVersion, started]);

  // Addon variants are numbered per language instead of naming where they come from.
  const subtitleOptions: SubtitleOption[] = useMemo(() => {
    const perLanguage = new Map<string, number>();
    const variantLabel = (language: string) => {
      const key = normalizeLanguage(language) ?? 'und';
      const count = (perLanguage.get(key) ?? 0) + 1;
      perLanguage.set(key, count);
      return `Opção ${count}`;
    };
    return [
      ...embeddedSubtitles.map((track): SubtitleOption => ({
        id: track.id,
        source: 'embedded',
        language: track.language,
        label: meaningfulTrackName(track.label, track.language) ?? 'Do vídeo',
        selected: track.id === subtitleId,
      })),
      ...externalSubtitles.map((subtitle): SubtitleOption => {
        const id = externalSubtitleId(subtitle);
        return { id, source: 'addon', language: subtitle.lang, label: variantLabel(subtitle.lang), selected: id === subtitleId };
      }),
      ...localSubtitles.map((local): SubtitleOption => ({ id: local.id, source: 'local', language: null, label: local.name, selected: local.id === subtitleId })),
    ];
  }, [embeddedSubtitles, externalSubtitles, localSubtitles, subtitleId]);

  const subtitleRequest = useRef(0);
  const applySubtitle = useCallback(
    async (option: SubtitleOption | null, persist: boolean) => {
      const token = ++subtitleRequest.current;
      setSubtitleError(null);
      setSubtitleId(option?.id ?? null);
      if (persist) {
        saveStreamState({
          subtitleTrack: option && option.source !== 'local' ? { id: option.id, embedded: option.source === 'embedded', language: option.language } : null,
        });
      }
      if (!option || option.source === 'embedded') {
        setExternalSubtitle(null);
        engine.current?.selectEmbeddedSubtitle(option?.id ?? null);
        setTracksVersion((value) => value + 1);
        return;
      }
      engine.current?.selectEmbeddedSubtitle(null);
      let src = subtitleBlobs.current.get(option.id);
      if (!src) {
        const subtitle = externalSubtitles.find((item) => externalSubtitleId(item) === option.id);
        if (!subtitle) return;
        try {
          const response = await fetch(subtitle.url);
          if (!response.ok) throw new Error(String(response.status));
          src = URL.createObjectURL(new Blob([srtToVtt(await response.text())], { type: 'text/vtt' }));
          subtitleBlobs.current.set(option.id, src);
        } catch {
          if (token !== subtitleRequest.current) return;
          setSubtitleId(null);
          setExternalSubtitle(null);
          setSubtitleError('Não foi possível carregar esta legenda no navegador (o servidor pode bloquear o acesso).');
          return;
        }
      }
      if (token === subtitleRequest.current) setExternalSubtitle({ id: option.id, src });
    },
    [externalSubtitles, saveStreamState],
  );

  const openLocalSubtitle = async (file: File) => {
    try {
      const id = `local:${localSubtitles.length + 1}`;
      const src = URL.createObjectURL(new Blob([srtToVtt(await file.text())], { type: 'text/vtt' }));
      subtitleBlobs.current.set(id, src);
      autoSubtitleDone.current = true;
      setLocalSubtitles((list) => [...list, { id, name: file.name }]);
      subtitleRequest.current++;
      engine.current?.selectEmbeddedSubtitle(null);
      setSubtitleError(null);
      setSubtitleId(id);
      setExternalSubtitle({ id, src });
    } catch {
      setSubtitleError('Não foi possível abrir este arquivo de legenda.');
    }
  };

  // Automatic choice once playback started (embedded tracks are known by then): the subtitle saved
  // for this title, else the profile's preferred language. Retried as addon subtitles arrive, and
  // never after the user picked one.
  // Portuguese first (as in the apps): a Portuguese dub needs no subtitles; without one, Portuguese
  // subtitles are turned on. A choice saved for the title always wins.
  // Browsers play only the first audio track of an MP4/MKV file and list none (only Safari and HLS
  // do): the file header says which language that is. Without it, a "Multiaudio" file counts as
  // unknown, never as Portuguese (its first track is usually the original language).
  const [fileAudio, setFileAudio] = useState<AudioProbe | null | undefined>(() => knownProbe(request.stream));
  useEffect(() => {
    let alive = true;
    probeStream(request.stream).then((probe) => alive && probe && setFileAudio(probe));
    return () => {
      alive = false;
    };
  }, [request.stream]);
  const streamSaysPortuguese = useMemo(() => {
    const played = fileAudio ? playedTrack(fileAudio) : null;
    if (played) return played.language === 'pt';
    const insights = streamInsights(request.stream);
    return hasPortugueseAudio(insights) && !insights.multiAudio;
  }, [fileAudio, request.stream]);
  const fileTracksText = useMemo(() => {
    if (!fileAudio || fileAudio.tracks.length === 0) return null;
    const names = fileAudio.tracks.map((track, index) => {
      const name = track.language ? languageName(track.language) : 'Idioma não informado';
      const silent = !canDecode(track.codec, browserCapabilities());
      return index === 0 ? `${name} (é o que toca${silent ? ', sem som neste navegador' : ''})` : name;
    });
    return `Áudio deste arquivo: ${names.join(', ')}.`;
  }, [fileAudio]);
  const [languageNotice, setLanguageNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!languageNotice) return;
    const timer = window.setTimeout(() => setLanguageNotice(null), 7_000);
    return () => window.clearTimeout(timer);
  }, [languageNotice]);
  /** Finds a source whose first audio track is the language asked for, and audible here. */
  const switchLanguage = async (wantPortuguese: boolean) => {
    const others = sources.filter((source) => source.key !== currentSourceKey).slice(0, 10);
    if (others.length === 0) return;
    setLanguageNotice(wantPortuguese ? 'Procurando uma fonte com áudio em português…' : 'Procurando uma fonte no idioma original…');
    const capabilities = browserCapabilities();
    const probes = await Promise.all(others.map((source) => probeStream(source.stream)));
    const matches = (source: PlaybackCandidate, index: number) => {
      const played = probes[index] ? playedTrack(probes[index]!) : null;
      if (played) return canDecode(played.codec, capabilities) && (played.language === 'pt') === wantPortuguese;
      const insights = streamInsights(source.stream);
      // Unknown header: only a single-language release can be trusted.
      return !insights.multiAudio && hasPortugueseAudio(insights) === wantPortuguese && audioTier(source.stream, null, capabilities) < 2;
    };
    const found = others.find(matches);
    if (!found) {
      setLanguageNotice(
        wantPortuguese
          ? 'Nenhuma fonte toca o áudio em português neste navegador (o navegador só toca a primeira faixa do arquivo). No app MW Play você escolhe a faixa.'
          : 'Nenhuma fonte toca o idioma original neste navegador.',
      );
      return;
    }
    setLanguageNotice(null);
    const position = video.current?.currentTime ?? 0;
    switchPositionMs = position > 0 ? position * 1000 : null;
    onPickSource(found);
  };
  const selectedAudio = audioTracks.find((track) => track.selected) ?? null;
  const audioIsPortuguese = selectedAudio ? languageBase(selectedAudio.language) === 'pt' : audioTracks.length === 0 && streamSaysPortuguese;
  const autoSubtitleDone = useRef(false);
  useEffect(() => {
    if (autoSubtitleDone.current || !started || !streamState.current) return;
    const saved = streamState.current.subtitleTrack;
    if (saved) {
      const pick = pickSubtitle(subtitleOptions, saved, null);
      if (!pick) return;
      autoSubtitleDone.current = true;
      applySubtitle(pick, false);
      return;
    }
    if (settings?.subtitlesAutoSelect === false || audioIsPortuguese) {
      autoSubtitleDone.current = true;
      return;
    }
    const pick = pickSubtitle(subtitleOptions, null, PT_BR) ?? pickSubtitle(subtitleOptions, null, settings?.subtitlesLanguage);
    if (!pick) return;
    autoSubtitleDone.current = true;
    applySubtitle(pick, false);
  }, [applySubtitle, audioIsPortuguese, settings, started, subtitleOptions]);

  const autoAudioDone = useRef(false);
  useEffect(() => {
    if (autoAudioDone.current || !started || !streamState.current || audioTracks.length < 2) return;
    autoAudioDone.current = true;
    const pick =
      pickAudioTrack(audioTracks, streamState.current.audioTrack, null) ??
      audioTracks.find((track) => normalizeLanguage(track.language) === PT_BR) ??
      audioTracks.find((track) => languageBase(track.language) === 'pt') ??
      pickAudioTrack(audioTracks, null, settings?.audioLanguage);
    if (pick && !pick.selected) {
      engine.current?.selectAudioTrack(pick.id);
      setTracksVersion((value) => value + 1);
    }
  }, [audioTracks, settings, started]);

  // Says once per source when there is no Portuguese dub (and whether a Portuguese subtitle took its place).
  const [portugueseNotice, setPortugueseNotice] = useState<string | null>(null);
  const latestLanguages = useRef({ audioIsPortuguese, subtitleOptions, subtitleId });
  latestLanguages.current = { audioIsPortuguese, subtitleOptions, subtitleId };
  useEffect(() => {
    if (!started) return;
    let hide: number | undefined;
    const show = window.setTimeout(() => {
      const { audioIsPortuguese: portuguese, subtitleOptions: options, subtitleId: chosen } = latestLanguages.current;
      if (portuguese) return;
      const isPt = (option: SubtitleOption) => languageBase(option.language) === 'pt';
      const message = options.some((option) => option.id === chosen && isPt(option))
        ? 'Sem áudio em português: legenda em português ativada'
        : options.some(isPt)
          ? 'Sem áudio em português nesta fonte'
          : 'Sem áudio e sem legenda em português nesta fonte';
      setPortugueseNotice(message);
      hide = window.setTimeout(() => setPortugueseNotice(null), 6_000);
    }, 12_000); // addon subtitles arrive a little after the video starts
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
  }, [started]);

  // The text track whose cues the overlay draws.
  const activeSubtitleTrack = useCallback((): TextTrack | null => {
    const element = video.current;
    if (!element || !subtitleId) return null;
    if (externalSubtitle && externalSubtitle.id === subtitleId) {
      return Array.from(element.textTracks).find((track) => track.label === EXTERNAL_TRACK_LABEL) ?? null;
    }
    return engine.current?.embeddedTrack(subtitleId) ?? null;
    // tracksVersion: hls.js swaps text tracks when the selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalSubtitle, subtitleId, tracksVersion]);

  // iPhone fullscreen is the native player, which only draws `showing` tracks.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const begin = () => {
      const track = activeSubtitleTrack();
      if (track) track.mode = 'showing';
    };
    const end = () => {
      const track = activeSubtitleTrack();
      if (track) track.mode = 'hidden';
    };
    element.addEventListener('webkitbeginfullscreen', begin);
    element.addEventListener('webkitendfullscreen', end);
    return () => {
      element.removeEventListener('webkitbeginfullscreen', begin);
      element.removeEventListener('webkitendfullscreen', end);
    };
  }, [activeSubtitleTrack]);

  // "Transmitir": browser picker (Chromecast / AirPlay), another app on Android (Web Video
  // Caster, VLC…) or mirroring instructions. The video link is never shown or copied.
  const platform = detectMirrorPlatform(navigator.userAgent);
  const castUrl = playableUrl;
  const proxyHeaders = request.stream.behaviorHints?.proxyHeaders?.request;
  const needsHeaders = Boolean(proxyHeaders && Object.keys(proxyHeaders).length > 0);
  const currentCastOptions = castOptions(video.current as MirrorVideo | null, platform, castUrl, needsHeaders);
  const openPicker = () => {
    setMenu(null);
    startMirroring(video.current as MirrorVideo | null).then((result) => {
      if (result === 'instructions') setMenu('mirror');
    });
  };
  const openInApp = (packageName?: string) => {
    if (!castUrl) return;
    // The other app plays it now: stop here so the sound does not play twice.
    video.current?.pause();
    setMenu(null);
    const title = request.subtitle ? request.title + ' — ' + request.subtitle : request.title;
    window.location.href = androidIntentUrl(castUrl, title, packageName);
  };

  const enterFullscreen = () => {
    const element = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (container.current?.requestFullscreen) {
      container.current
        .requestFullscreen()
        .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => undefined))
        .catch(() => element?.webkitEnterFullscreen?.());
    } else {
      element?.webkitEnterFullscreen?.();
    }
  };

  const errorMessage = describePlaybackError(coreFailed, error, request.stream);

  // Source switch signals: real progress (not just the player opening), or a definitive error.
  const startDetector = useRef(new PlaybackStartDetector());
  useEffect(() => {
    if (startDetector.current.onUpdate(!paused, buffering, time * 1000, errorMessage !== null)) onStarted();
  }, [time, paused, buffering, errorMessage, onStarted]);
  // Chrome/Edge play a file whose audio codec they lack (AC3, E-AC3, DTS, TrueHD) without sound
  // and without an error: no audio bytes decoded after a few seconds of playback says so.
  const silentWatch = useRef<{ from: number | null; reported: boolean }>({ from: null, reported: false });
  useEffect(() => {
    const element = video.current as (HTMLVideoElement & { webkitAudioDecodedByteCount?: number; mozHasAudio?: boolean }) | null;
    const watch = silentWatch.current;
    if (!element || !started || paused || buffering || watch.reported) return;
    if (watch.from === null) {
      watch.from = time;
      return;
    }
    if (time - watch.from < SILENT_AFTER_S) return;
    const noAudio = typeof element.webkitAudioDecodedByteCount === 'number' ? element.webkitAudioDecodedByteCount === 0 : element.mozHasAudio === false;
    watch.reported = true;
    if (noAudio) onSilent(time * 1000);
  }, [time, started, paused, buffering, onSilent]);

  useEffect(() => {
    if (errorMessage) onFailed(errorMessage);
    // Reported once per message; the parent ignores reports after the attempt ended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorMessage]);

  const showLoading = !errorMessage && (!started || (buffering && !paused));

  return (
    <div
      ref={container}
      className={`player ${controls ? 'player--controls' : ''}`}
      onMouseMove={showControls}
      onClick={(event) => {
        if (event.target === event.currentTarget || event.target === video.current) {
          if (controls && !paused) setControls(false);
          else showControls();
        }
      }}
    >
      <video ref={video} className="player__video" style={{ objectFit: aspect }} playsInline preload="auto">
        {externalSubtitle && <track key={externalSubtitle.src} kind="subtitles" label={EXTERNAL_TRACK_LABEL} src={externalSubtitle.src} />}
      </video>

      <SubtitleOverlay video={video} track={activeSubtitleTrack} delayMs={subtitleDelay} sizePercent={subtitleSize} offsetPercent={subtitleOffset} settings={settings} />

      {showLoading && (
        <div className="player__loading" aria-live="polite">
          {request.backdrop && <img src={request.backdrop} alt="" />}
          <div className="player__loading-text">
            <strong>{request.title}</strong>
            {request.subtitle && <span>{request.subtitle}</span>}
            <span className="player__loading-hint">
              <Spinner /> {started ? 'Carregando…' : 'Preparando a reprodução'}
            </span>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="player__error" role="alert">
          <p>{errorMessage}</p>
          <div className="state__actions">
            {!coreFailed && playableUrl && (
              <button type="button" className="button button--primary focusable" onClick={() => engine.current?.load(playableUrl, time * 1000).then(() => video.current?.play().catch(() => undefined))}>
                Tentar novamente
              </button>
            )}
            <button type="button" className="button focusable" onClick={close}>
              Escolher outra fonte
            </button>
          </div>
        </div>
      )}

      <div className="player__chrome" onFocusCapture={(event) => (lastFocused.current = event.target as HTMLElement)}>
        <div className="player__top">
          <button type="button" className="icon-button focusable" aria-label="Voltar" onClick={close}>
            <BackIcon />
          </button>
          <div className="player__title">
            <strong>{request.title}</strong>
            {request.subtitle && <span>{request.subtitle}</span>}
          </div>
        </div>

        <div className="player__center">
          <button type="button" className="player__round focusable" aria-label={`Voltar ${SEEK_STEP_S} segundos`} onClick={() => seekTo(time - SEEK_STEP_S)}>
            <RewindIcon />
          </button>
          <button type="button" className="player__round player__round--main focusable" aria-label={paused ? 'Reproduzir' : 'Pausar'} onClick={togglePlay} ref={playButton} autoFocus>
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
          <button type="button" className="player__round focusable" aria-label={`Avançar ${SEEK_STEP_S} segundos`} onClick={() => seekTo(time + SEEK_STEP_S)}>
            <ForwardIcon />
          </button>
        </div>

        <div className="player__bottom">
          <div className="player__timeline">
            <span>{formatTime(time)}</span>
            <input
              type="range"
              className="player__range focusable"
              aria-label="Progresso do vídeo"
              aria-valuetext={`${formatTime(time)} de ${formatTime(duration)}`}
              min={0}
              max={duration || 0}
              step={1}
              value={Math.min(time, duration || 0)}
              disabled={!duration}
              data-nav-horizontal
              onKeyDown={(event) => {
                // LEFT/RIGHT seek by a fixed step; UP/DOWN are left to focus navigation.
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault();
                  seekTo(time + (event.key === 'ArrowRight' ? SEEK_STEP_S : -SEEK_STEP_S));
                } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                  // Never a value change: move to the controls above/below instead.
                  event.preventDefault();
                  moveFocus(event.currentTarget, event.key === 'ArrowUp' ? 'up' : 'down');
                }
              }}
              onChange={(event) => seekTo(Number(event.target.value))}
            />
            <span>{formatTime(duration)}</span>
          </div>
          <div className="player__actions">
            <button type="button" className="icon-button focusable" aria-label={muted ? 'Ativar som' : 'Silenciar'} onClick={() => video.current && (video.current.muted = !video.current.muted)}>
              {muted ? <MuteIcon /> : <VolumeIcon />}
            </button>
            {!isIOS && (
              <input
                type="range"
                className="player__volume focusable"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                data-nav-horizontal
                onKeyDown={(event) => {
                  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                    event.preventDefault();
                    moveFocus(event.currentTarget, event.key === 'ArrowUp' ? 'up' : 'down');
                  }
                }}
                onChange={(event) => {
                  if (!video.current) return;
                  video.current.volume = Number(event.target.value);
                  video.current.muted = Number(event.target.value) === 0;
                }}
              />
            )}
            <button
              type="button"
              className="player__text-button focusable"
              aria-label={`Velocidade ${formatSpeed(speed)}`}
              onClick={() => {
                const value = nextSpeed(speed);
                setSpeed(value);
                saveStreamState({ playbackSpeed: value });
                showControls();
              }}
            >
              <SpeedIcon /> {formatSpeed(speed)}
            </button>
            <span className="top-bar__spacer" />
            {sources.length > 1 && (
              <button type="button" className="icon-button focusable" aria-label="Fontes" title="Fontes" onClick={() => setMenu('sources')}>
                <SwapIcon />
              </button>
            )}
            {/* Always available, like the apps: local files and subtitle settings need no tracks. */}
            <button type="button" className="icon-button focusable" aria-label="Legendas" onClick={() => setMenu('subtitles')}>
              <SubtitlesIcon />
            </button>
            {(audioTracks.length > 0 || sources.length > 0) && (
              <button type="button" className="icon-button focusable" aria-label="Áudio" title="Áudio" onClick={() => setMenu('audio')}>
                <AudioIcon />
              </button>
            )}
            {current?.nextVideo && (
              <button
                type="button"
                className="icon-button focusable"
                aria-label="Próximo episódio"
                onClick={() => {
                  core.playerNextVideo();
                  navigate({ name: 'detail', type: request.returnTo.type, id: request.returnTo.id, videoId: current.nextVideo!.id, resume: true }, { replace: true });
                }}
              >
                <NextIcon />
              </button>
            )}
            <button
              type="button"
              className="player__text-button focusable"
              aria-label={`Proporção: ${ASPECT_MODES.find((item) => item.mode === aspect)!.label}`}
              onClick={() => {
                const index = ASPECT_MODES.findIndex((item) => item.mode === aspect);
                setAspect(ASPECT_MODES[(index + 1) % ASPECT_MODES.length].mode);
                showControls();
              }}
            >
              <AspectIcon /> {ASPECT_MODES.find((item) => item.mode === aspect)!.label}
            </button>
            <button type="button" className="icon-button focusable" aria-label="Transmitir"
              title="Transmitir"
              onClick={() => {
                showControls();
                setMenu('cast');
              }}
            >
              <CastIcon />
            </button>
            <button type="button" className="icon-button focusable" aria-label="Tela cheia" onClick={enterFullscreen}>
              <FullscreenIcon />
            </button>
          </div>
        </div>
      </div>

      {ended && current?.nextVideo && (
        <div className="player__next">
          <button
            type="button"
            className="button button--primary focusable"
            onClick={() => navigate({ name: 'detail', type: request.returnTo.type, id: request.returnTo.id, videoId: current.nextVideo!.id, resume: true }, { replace: true })}
          >
            <NextIcon /> Próximo episódio
          </button>
        </div>
      )}

      {introDecision.kind === 'button' && !menu && (
        <SkipIntroButton
          raised={controls}
          showOkHint={!controls && document.documentElement.dataset.ui === 'tv'}
          onSkip={() => skipIntro(introDecision.skipToMs, false)}
        />
      )}

      {portugueseNotice && !menu && (
        <div className="player__notice" role="status">
          {portugueseNotice}
        </div>
      )}

      {menu === 'sources' && (
        <SourcesPanel
          sources={sources}
          currentKey={currentSourceKey}
          onClose={() => setMenu(null)}
          onSelect={(source) => {
            setMenu(null);
            if (source.key !== currentSourceKey) onPickSource(source);
          }}
        />
      )}

      {menu === 'mirror' && <MirrorPanel guides={mirrorGuides(platform)} onClose={() => setMenu(null)} />}

      {menu === 'cast' && (
        <CastPanel
          options={currentCastOptions}
          onPicker={openPicker}
          onWebVideoCaster={() => openInApp(WEB_VIDEO_CASTER_PACKAGE)}
          onOtherApp={() => openInApp()}
          onMirror={() => setMenu('mirror')}
          onClose={() => setMenu(null)}
        />
      )}

      {languageNotice && (
        <div className="player__notice" role="status">
          {languageNotice}
        </div>
      )}

      {menu === 'audio' && (
        <AudioPanel
          tracks={audioTracks}
          languages={[
            { id: 'pt', label: 'Português (dublado)', available: sources.length > 1 },
            { id: 'original', label: 'Idioma original', available: sources.length > 1 },
          ]}
          currentLanguage={streamSaysPortuguese ? 'pt' : fileAudio ? 'original' : null}
          fileTracks={fileTracksText}
          onLanguage={(id) => {
            setMenu(null);
            if ((id === 'pt') === streamSaysPortuguese && (fileAudio || id === 'pt')) return;
            void switchLanguage(id === 'pt');
          }}
          onClose={() => setMenu(null)}
          onSelect={(track) => {
            autoAudioDone.current = true;
            engine.current?.selectAudioTrack(track.id);
            saveStreamState({ audioTrack: { id: track.id, language: track.language } });
            setTracksVersion((value) => value + 1);
            setMenu(null);
          }}
        />
      )}

      {menu === 'subtitles' && (
        <SubtitlesPanel
          options={subtitleOptions}
          delayMs={subtitleDelay}
          sizePercent={subtitleSize}
          offsetPercent={subtitleOffset}
          error={subtitleError}
          onClose={() => setMenu(null)}
          onSelect={(option) => {
            autoSubtitleDone.current = true;
            applySubtitle(option, true);
          }}
          onDelay={(value) => {
            setSubtitleDelay(value);
            saveStreamState({ subtitleDelay: value });
          }}
          onSize={(value) => {
            setSubtitleSizeChoice(value);
            saveStreamState({ subtitleSize: value });
          }}
          onOffset={(value) => {
            setSubtitleOffsetChoice(value);
            saveStreamState({ subtitleOffset: value });
          }}
          onLocalFile={openLocalSubtitle}
        />
      )}
      {subtitleError && !menu && <div className="player__toast">{subtitleError}</div>}
    </div>
  );
}

export function describePlaybackError(coreFailed: boolean, error: EngineError | null, stream: Stream): string | null {
  if (coreFailed) {
    const kind = streamKind(stream);
    return kind === 'torrent' || kind === 'youtube'
      ? 'Esta fonte só funciona no app MW Play. Escolha outra fonte.'
      : 'Não foi possível preparar esta fonte para reprodução.';
  }
  if (!error) return null;
  const kind = streamKind(stream);
  // The core still produces a streaming-server URL when no server runs; the failure shows up here.
  if (error.kind === 'network' && (kind === 'torrent' || kind === 'youtube')) {
    return 'Esta fonte só funciona no app MW Play. Escolha outra fonte.';
  }
  switch (error.kind) {
    case 'unsupported-format':
      return error.format === 'dash'
        ? 'Fluxos DASH não são suportados neste navegador. Escolha outra fonte.'
        : 'Este navegador não reproduz o formato deste vídeo (comum em MKV, HEVC/H.265 ou áudio AC3/DTS). Escolha outra fonte.';
    case 'network':
      return 'Falha de rede ao carregar o vídeo. A fonte pode estar fora do ar ou bloquear a reprodução pelo navegador.';
    case 'decode':
      return 'O navegador não conseguiu decodificar este vídeo. Tente novamente ou escolha outra fonte.';
    case 'source':
      return 'A fonte não respondeu como esperado. Tente novamente ou escolha outra fonte.';
  }
}

/** Stored in the stream state, like the subtitle id the apps save. */
function externalSubtitleId(subtitle: Subtitles): string {
  return `ext:${subtitle.id ?? subtitle.url}`;
}

function moveFocus(from: HTMLElement, direction: Direction) {
  const next = findNext(from, direction);
  if (next) focusElement(next);
}
