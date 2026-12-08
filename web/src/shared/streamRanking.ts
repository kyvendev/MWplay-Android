import type { Stream } from '../services/stremio/types';

/**
 * Which source to play first, the same rules as the apps (StreamInsights / StreamRanker on
 * Android): sources that play now (debrid cached, direct links, seeded torrents), that this browser
 * can decode, with Portuguese audio (pt-BR first), then the best resolution the screen and the
 * connection can really carry. Sources are shown as "MW Server N" by that rank.
 */

export const PT_BR = 'pt-BR';
export const PT_PT = 'pt-PT';
export const PT = 'pt';

export interface StreamInsights {
  /** 2160, 1440, 1080, 720, 480, or 0 when the text does not say. */
  resolution: number;
  audioLanguages: string[];
  subtitleLanguages: string[];
  multiAudio: boolean;
  multiSubs: boolean;
  hevc: boolean;
  av1: boolean;
  hdr: boolean;
  dolbyVision: boolean;
  /** Dolby Vision with no HDR10 layer mentioned: wrong colours without a DV decoder. */
  dolbyVisionOnly: boolean;
  camOrTelesync: boolean;
  remux: boolean;
  /** Debrid service (TorBox, Real-Debrid…) already has the file: plays at once. */
  debridCached: boolean;
  /** Debrid service would first have to download it: does not play now. */
  debridUncached: boolean;
  sizeBytes: number;
  seeds: number | null;
  /** Release group / tracker line ("⚙️ ThePirateBay"), internal only. */
  origin: string | null;
  /** Audio codecs the text names: aac, opus, flac, mp3, ac3, eac3, dts, truehd. */
  audioCodecs: AudioCodec[];
}

export type AudioCodec = 'aac' | 'opus' | 'flac' | 'mp3' | 'ac3' | 'eac3' | 'dts' | 'truehd';

/** Audio codecs named in a release text ("DDP5.1", "E-AC-3", "DTS-HD MA", "AAC2.0"…). */
export function audioCodecsOf(upper: string): AudioCodec[] {
  const codecs: AudioCodec[] = [];
  if (/E-?AC-?3|\bDDP|\bDD\+|DOLBY DIGITAL PLUS/.test(upper)) codecs.push('eac3');
  if (/\bAC-?3\b|\bDD[-_ .]?[257][-_ .]?[01]\b|\bDD\b|DOLBY DIGITAL(?! PLUS)/.test(upper)) codecs.push('ac3');
  if (/\bDTS/.test(upper)) codecs.push('dts');
  if (/TRUE-?HD/.test(upper)) codecs.push('truehd');
  if (/\bAAC/.test(upper)) codecs.push('aac');
  if (/\bOPUS\b/.test(upper)) codecs.push('opus');
  if (/\bFLAC/.test(upper)) codecs.push('flac');
  if (/\bMP3\b/.test(upper)) codecs.push('mp3');
  return codecs;
}

export const hasBrazilianAudio = (insights: StreamInsights) => insights.audioLanguages.includes(PT_BR);
export const hasPortugueseAudio = (insights: StreamInsights) => insights.audioLanguages.some((code) => code === PT_BR || code === PT || code === PT_PT);
export const hasPortugueseSubtitles = (insights: StreamInsights) => insights.subtitleLanguages.some((code) => code === PT_BR || code === PT || code === PT_PT);

/** Torrentio's Brazilian providers: their "DUAL" releases carry the Portuguese dub. */
const BRAZILIAN_SOURCES = ['Comando', 'BluDV', 'MicoLeao', 'Lapumia', 'Torrent dos Filmes'];

/** Seeds, size and origin from the emoji lines addons such as Torrentio use (StreamParser.kt). */
export function parseDescription(description: string | null | undefined): { seeds: number | null; sizeBytes: number; origin: string | null } {
  const text = description ?? '';
  const seeds = /👤\s*(\d+)/u.exec(text)?.[1] ?? /(?:seeds|peers):?\s*(\d+)/i.exec(text)?.[1];
  const size = /💾\s*([\d.]+\s*(?:GB|MB|KB|B))/iu.exec(text)?.[1] ?? /size:?\s*([\d.]+\s*(?:GB|MB|KB|B))/i.exec(text)?.[1];
  const origin = /⚙️\s*([^\n💾👤]+)/u.exec(text)?.[1]?.trim() ?? null;
  return { seeds: seeds !== undefined ? Number(seeds) : null, sizeBytes: parseSizeBytes(size ?? null), origin };
}

export function parseSizeBytes(size: string | null): number {
  const match = size ? /([\d.]+)\s*(GB|MB|KB|B)/i.exec(size) : null;
  if (!match) return 0;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return 0;
  const unit = match[2].toUpperCase();
  const factor = unit === 'GB' ? 1024 ** 3 : unit === 'MB' ? 1024 ** 2 : unit === 'KB' ? 1024 : 1;
  return Math.round(value * factor);
}

function flagCount(text: string): number {
  // A flag is a pair of regional indicator symbols (U+1F1E6..U+1F1FF).
  const matches = text.match(/[\u{1F1E6}-\u{1F1FF}]{2}/gu);
  return matches ? matches.length : 0;
}

export function streamInsights(stream: Stream): StreamInsights {
  const parsed = parseDescription(stream.description);
  const filename = stream.behaviorHints?.filename ?? null;
  const text = [stream.name, stream.description, filename].filter(Boolean).join('\n');
  const upper = text.toUpperCase();
  // Words split on anything that isn't a letter or digit: "Filme.2023.DUAL.1080p" -> DUAL, 1080P.
  const words = new Set(upper.split(/[^\p{L}\p{N}+]+/u).filter(Boolean));
  const has = (...values: string[]) => values.some((value) => words.has(value));

  const audio = new Set<string>();
  const subs = new Set<string>();
  // Flags as used by Torrentio's language line. Brazil's flag means Brazilian Portuguese.
  if (text.includes('🇧🇷')) audio.add(PT_BR);
  if (text.includes('🇵🇹')) audio.add(PT_PT);
  if (has('DUBLADO', 'DUBLADA', 'NACIONAL', 'PTBR', 'BRAZILIAN', 'BRASILEIRO') || /PT[-_ .]?BR/.test(upper)) audio.add(PT_BR);
  if (has('PORTUGUESE', 'PORTUGUÊS', 'PORTUGUES') && !audio.has(PT_BR) && !audio.has(PT_PT)) audio.add(PT);
  const origin = parsed.origin;
  const brazilianSource = origin !== null && BRAZILIAN_SOURCES.some((source) => origin.toLowerCase().includes(source.toLowerCase()));
  if (brazilianSource && has('DUAL', 'DUB')) audio.add(PT_BR);
  if (has('LEGENDADO', 'LEG') || /PT[-_ .]?BR[-_ .]?SUBS?/.test(upper)) subs.add(PT_BR);

  const resolution = has('2160P', '4K', 'UHD')
    ? 2160
    : has('1440P')
      ? 1440
      : has('1080P', '1080I', 'FHD')
        ? 1080
        : has('720P')
          ? 720
          : has('576P', '480P', 'SD', 'DVDRIP')
            ? 480
            : 0;
  const dolbyVision = has('DV', 'DOVI') || /DOLBY[ .]?VISION/.test(upper);
  const hdr10 = [...words].some((word) => word.startsWith('HDR'));
  const cached = /\[(TB|RD|AD|PM|DL|ED|OC|PP)\+]/i.test(text);
  const uncached = /\[(TB|RD|AD|PM|DL|ED|OC|PP)\s+download]/i.test(text);

  return {
    resolution,
    audioLanguages: [...audio],
    subtitleLanguages: [...subs],
    multiAudio: has('MULTI', 'DUAL') || /MULTI[-_ .]?AUDIO|DUAL[-_ .]?AUDIO/.test(upper) || flagCount(text) >= 2,
    multiSubs: /MULTI[-_ .]?SUBS?|MULTISUBS?|MSUBS?/.test(upper),
    hevc: has('HEVC', 'X265', 'H265') || /H\.265/.test(upper),
    av1: has('AV1'),
    hdr: hdr10 || dolbyVision,
    dolbyVision,
    dolbyVisionOnly: dolbyVision && !hdr10,
    camOrTelesync: has('CAM', 'HDCAM', 'CAMRIP', 'TS', 'HDTS', 'TELESYNC', 'TELECINE', 'TC', 'HDTC'),
    remux: has('REMUX'),
    debridCached: cached,
    debridUncached: uncached && !cached,
    sizeBytes: stream.behaviorHints?.videoSize && stream.behaviorHints.videoSize > 0 ? stream.behaviorHints.videoSize : parsed.sizeBytes,
    seeds: parsed.seeds,
    origin,
    audioCodecs: audioCodecsOf(upper),
  };
}

// region capabilities ----------------------------------------------------------------------------

/** What this browser can decode and show, and how fast the connection looks. */
export interface PlaybackCapabilities {
  /** Tallest picture worth playing: 2160 on a 4K screen, 1080 otherwise. */
  maxUsefulResolution: number;
  hevc: boolean;
  av1: boolean;
  dolbyVision: boolean;
  /** Rough downstream bandwidth in kbps, 0 when unknown. */
  downstreamKbps: number;
  metered: boolean;
  /** Dolby / DTS audio: Chrome never decodes them, Edge and Safari sometimes do. */
  ac3: boolean;
  eac3: boolean;
  dts: boolean;
}

export const DEFAULT_CAPABILITIES: PlaybackCapabilities = { maxUsefulResolution: 1080, hevc: false, av1: false, dolbyVision: false, downstreamKbps: 0, metered: false, ac3: false, eac3: false, dts: false };

/**
 * The browser would play the picture in silence: every audio codec the release names is one it
 * cannot decode (a release also naming AAC/Opus is fine). Unknown audio is assumed to play.
 */
export function lacksBrowserAudio(insights: StreamInsights, capabilities: PlaybackCapabilities): boolean {
  const codecs = insights.audioCodecs;
  if (codecs.length === 0) return false;
  const playable = (codec: AudioCodec) => (codec === 'ac3' ? capabilities.ac3 : codec === 'eac3' ? capabilities.eac3 : codec === 'dts' ? capabilities.dts : codec !== 'truehd');
  return !codecs.some(playable);
}

function supports(type: string): boolean {
  try {
    const source = (globalThis as { MediaSource?: { isTypeSupported?: (type: string) => boolean } }).MediaSource;
    if (source?.isTypeSupported?.(type)) return true;
    if (typeof document === 'undefined') return false;
    return document.createElement('video').canPlayType(type) !== '';
  } catch {
    return false;
  }
}

/** Read once per page: codecs from MediaSource/canPlayType, screen size, Network Information. */
export function detectCapabilities(): PlaybackCapabilities {
  try {
    const height = typeof window !== 'undefined' ? Math.max(window.screen?.height ?? 0, window.screen?.width ?? 0) * (window.devicePixelRatio || 1) : 0;
    const connection = (typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: { downlink?: number; saveData?: boolean; type?: string } }).connection : undefined) ?? undefined;
    return {
      maxUsefulResolution: height >= 3000 ? 2160 : 1080,
      hevc: supports('video/mp4; codecs="hvc1.1.6.L120.90"') || supports('video/mp4; codecs="hev1.1.6.L120.90"'),
      av1: supports('video/mp4; codecs="av01.0.08M.08"'),
      dolbyVision: supports('video/mp4; codecs="dvh1.05.06"'),
      downstreamKbps: connection?.downlink ? Math.round(connection.downlink * 1000) : 0,
      metered: Boolean(connection?.saveData) || connection?.type === 'cellular',
      ac3: supports('audio/mp4; codecs="ac-3"'),
      eac3: supports('audio/mp4; codecs="ec-3"'),
      dts: supports('audio/mp4; codecs="dtsc"'),
    };
  } catch {
    return DEFAULT_CAPABILITIES;
  }
}

// region ranking ---------------------------------------------------------------------------------

const TORRENTIO = 'torrentio';

export const isPrimaryAddon = (addon: string | null | undefined) => (addon ?? '').toLowerCase().includes(TORRENTIO);

function levelOf(resolution: number): number {
  if (resolution >= 2160) return 4;
  if (resolution >= 1080) return 3;
  if (resolution >= 720) return 2;
  return resolution > 0 ? 1 : 0;
}

export function estimatedBitrateKbps(sizeBytes: number, runtimeMinutes: number | null): number {
  if (sizeBytes <= 0 || !runtimeMinutes || runtimeMinutes < 5 || runtimeMinutes > 400) return 0;
  return Math.floor((sizeBytes * 8) / (runtimeMinutes * 60) / 1000);
}

/** "142 min", "1h 30min", "2 h" -> minutes. */
export function parseRuntimeMinutes(runtime: string | null | undefined): number | null {
  const text = runtime?.toLowerCase();
  if (!text) return null;
  const hours = Number(/(\d+)\s*h/.exec(text)?.[1] ?? 0);
  const minutes = Number(/(\d+)\s*m/.exec(text)?.[1] ?? /^\s*(\d+)\s*$/.exec(text)?.[1] ?? 0);
  const total = hours * 60 + minutes;
  return total > 0 ? total : null;
}

/** Higher is better; mirrors StreamRanker.score on Android. */
export function scoreStream(stream: Stream, insights: StreamInsights, capabilities: PlaybackCapabilities, runtimeMinutes: number | null): number {
  let score = 0;
  const isTorrent = Boolean(stream.infoHash) && !stream.url;
  const seeds = insights.seeds;

  // 1. Plays now: a cached debrid link or a direct link, or a torrent with peers.
  if (insights.debridUncached) score += 0;
  else if (insights.debridCached) score += 100_000;
  else if (isTorrent && seeds !== null && seeds >= 5) score += 95_000;
  else if (isTorrent && seeds !== null && seeds >= 1) score += 70_000;
  else if (isTorrent) score += 20_000;
  else score += 100_000;
  if (insights.camOrTelesync) score -= 60_000;

  // 2. The browser can decode it.
  const ceiling = capabilities.hevc || capabilities.av1 ? capabilities.maxUsefulResolution : Math.min(capabilities.maxUsefulResolution, 1080);
  const incompatible = (insights.av1 && !capabilities.av1) || (insights.hevc && !capabilities.hevc) || (insights.dolbyVisionOnly && !capabilities.dolbyVision);
  if (incompatible) score -= 50_000;
  // Picture without sound is worse than any other playable source.
  if (lacksBrowserAudio(insights, capabilities)) score -= 150_000;

  // 3. Portuguese audio first; Portuguese subtitles help when there is no dub.
  if (hasBrazilianAudio(insights)) score += 30_000;
  else if (hasPortugueseAudio(insights)) score += 28_000;
  else if (hasPortugueseSubtitles(insights)) score += 4_000;

  // 4. Resolution, up to what the screen shows.
  const resolution = insights.resolution;
  if (resolution === 0) score += 4_000;
  else if (resolution > ceiling) score += levelOf(ceiling) * 3_000 - 1_500;
  else score += levelOf(resolution) * 3_000;

  // 5. A bitrate the connection can carry.
  const bitrate = estimatedBitrateKbps(insights.sizeBytes, runtimeMinutes);
  if (bitrate > 0) {
    const budget = capabilities.downstreamKbps > 0 ? Math.floor(capabilities.downstreamKbps * 0.7) : capabilities.metered ? 8_000 : 0;
    if (budget > 0 && bitrate > budget) score -= 4_500;
    if (bitrate > 45_000) score -= 1_200;
  } else if (insights.remux) {
    score -= 800;
  }
  if (capabilities.metered && resolution >= 2160) score -= 2_000;

  // 6. Health: more seeds is steadier.
  if (isTorrent && seeds !== null) score += Math.min(900, Math.floor(Math.log(1 + seeds) * 120));
  return score;
}

/**
 * Order to try streams in. Playable here first; among those Torrentio (the main source) before the
 * other addons, then by score; the addon's own order breaks ties.
 */
export function rankStreams<T extends { stream: Stream; addon: string; playable: boolean }>(
  items: T[],
  capabilities: PlaybackCapabilities,
  runtimeMinutes: number | null = null,
): T[] {
  return items
    .map((item, index) => ({ item, index, primary: isPrimaryAddon(item.addon), score: scoreStream(item.stream, streamInsights(item.stream), capabilities, runtimeMinutes) }))
    .sort((a, b) => Number(b.item.playable) - Number(a.item.playable) || Number(b.primary) - Number(a.primary) || b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

// region display ---------------------------------------------------------------------------------

/** What a source is called on screen: "MW Server 1", "MW Server 2"… by its rank (best first). */
export function serverName(rankIndex: number): string {
  return `MW Server ${rankIndex + 1}`;
}

export type BadgeTone = 'quality' | 'portuguese' | 'subtitles' | 'multi' | 'hdr' | 'instant' | 'unavailable';

/** Labels shown on a source: resolution, Portuguese audio/subtitles, multiaudio/multisubs, HDR, cached. */
export function streamBadges(insights: StreamInsights): { label: string; tone: BadgeTone }[] {
  const badges: { label: string; tone: BadgeTone }[] = [];
  if (insights.resolution >= 2160) badges.push({ label: '4K', tone: 'quality' });
  else if (insights.resolution > 0) badges.push({ label: `${insights.resolution}p`, tone: 'quality' });
  // The flag is only the visual label; the languages themselves stay pt-BR / pt codes.
  if (hasBrazilianAudio(insights)) badges.push({ label: '🇵🇹 PT-BR', tone: 'portuguese' });
  else if (hasPortugueseAudio(insights)) badges.push({ label: '🇵🇹 PT', tone: 'portuguese' });
  else if (hasPortugueseSubtitles(insights)) badges.push({ label: 'Legenda PT', tone: 'subtitles' });
  if (insights.multiAudio) badges.push({ label: 'Multiaudio', tone: 'multi' });
  if (insights.multiSubs) badges.push({ label: 'Multisubs', tone: 'multi' });
  if (insights.hdr) badges.push({ label: insights.dolbyVision ? 'DV' : 'HDR', tone: 'hdr' });
  if (insights.debridCached) badges.push({ label: 'Instantâneo', tone: 'instant' });
  if (insights.debridUncached) badges.push({ label: 'Não disponível agora', tone: 'unavailable' });
  return badges;
}
