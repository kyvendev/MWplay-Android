import type { Stream } from '../services/stremio/types';
import { lacksBrowserAudio, streamInsights, type AudioCodec, type PlaybackCapabilities } from './streamRanking';

/**
 * Reads the audio tracks of a video file from its first bytes (MKV "Tracks" or MP4 "moov"), never
 * the picture or sound itself. Browsers play only the FIRST audio track of a file and cannot
 * switch to another one, so a "Multiaudio · PT-BR" file whose first track is English plays in
 * English; and a first track in Dolby/DTS plays silent in Chrome. Knowing the tracks lets the
 * site pick a source whose first track is Portuguese and audible.
 */

export interface AudioTrackInfo {
  /** "pt", "en", "es"… (ISO 639-1 when known), null when the file does not say. */
  language: string | null;
  codec: AudioCodec | 'other';
  name: string | null;
}

export interface AudioProbe {
  tracks: AudioTrackInfo[];
}

/** The track the browser plays: the first audio track of the file. */
export const playedTrack = (probe: AudioProbe): AudioTrackInfo | null => probe.tracks[0] ?? null;

export function canDecode(codec: AudioTrackInfo['codec'], capabilities: PlaybackCapabilities): boolean {
  if (codec === 'ac3') return capabilities.ac3;
  if (codec === 'eac3') return capabilities.eac3;
  if (codec === 'dts') return capabilities.dts;
  return codec !== 'truehd';
}

const isPortuguese = (track: AudioTrackInfo) => track.language === 'pt';

/** The browser will play Portuguese audio with sound. */
export function playsPortuguese(probe: AudioProbe, capabilities: PlaybackCapabilities): boolean {
  const track = playedTrack(probe);
  return track !== null && isPortuguese(track) && canDecode(track.codec, capabilities);
}

/** The browser will play this file without sound. */
export function playsSilent(probe: AudioProbe, capabilities: PlaybackCapabilities): boolean {
  const track = playedTrack(probe);
  return track !== null && !canDecode(track.codec, capabilities);
}

// region language / codec names ------------------------------------------------------------------

const ISO_639_2: Record<string, string> = {
  por: 'pt', pob: 'pt', eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', jpn: 'ja', kor: 'ko',
  chi: 'zh', zho: 'zh', rus: 'ru', ara: 'ar', hin: 'hi', pol: 'pl', tur: 'tr', dut: 'nl', nld: 'nl', swe: 'sv', cze: 'cs', ces: 'cs',
  hun: 'hu', gre: 'el', ell: 'el', heb: 'he', tha: 'th', ukr: 'uk', vie: 'vi', ind: 'id', lat: 'la', cat: 'ca',
};

export function normalizeTrackLanguage(code: string | null | undefined, name: string | null): string | null {
  const label = (name ?? '').toLowerCase();
  if (/portugu|brazil|brasil|pt-?br|dublado/.test(label)) return 'pt';
  const value = (code ?? '').trim().toLowerCase();
  if (!value || value === 'und' || value === 'zxx' || value === 'mis' || value === 'mul') return null;
  const base = value.split(/[-_]/)[0];
  if (base.length === 2) return base;
  return ISO_639_2[base] ?? base;
}

function matroskaCodec(id: string): AudioTrackInfo['codec'] {
  const value = id.toUpperCase();
  if (value.startsWith('A_AAC')) return 'aac';
  if (value === 'A_EAC3') return 'eac3';
  if (value === 'A_AC3' || value.startsWith('A_AC3/')) return 'ac3';
  if (value.startsWith('A_DTS')) return 'dts';
  if (value.startsWith('A_TRUEHD') || value === 'A_MLP') return 'truehd';
  if (value === 'A_OPUS') return 'opus';
  if (value === 'A_FLAC') return 'flac';
  if (value === 'A_MPEG/L3') return 'mp3';
  return 'other';
}

function mp4Codec(fourcc: string): AudioTrackInfo['codec'] {
  if (fourcc === 'mp4a') return 'aac';
  if (fourcc === 'ac-3') return 'ac3';
  if (fourcc === 'ec-3') return 'eac3';
  if (fourcc === 'Opus') return 'opus';
  if (fourcc === 'fLaC') return 'flac';
  if (fourcc.startsWith('dts')) return 'dts';
  if (fourcc === 'mlpa') return 'truehd';
  return 'other';
}

// region Matroska (EBML) -------------------------------------------------------------------------

const EBML_HEADER = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const SEEK_HEAD = 0x114d9b74;
const SEEK = 0x4dbb;
const SEEK_ID = 0x53ab;
const SEEK_POSITION = 0x53ac;
const TRACKS = 0x1654ae6b;
const TRACK_ENTRY = 0xae;
const TRACK_TYPE = 0x83;
const CODEC_ID = 0x86;
const LANGUAGE = 0x22b59c;
const LANGUAGE_BCP47 = 0x22b59d;
const NAME = 0x536e;
const CLUSTER = 0x1f43b675;
const AUDIO_TRACK = 2;

interface Element {
  id: number;
  /** -1: unknown size (lasts until its parent ends). */
  size: number;
  /** Offset of the element data in the buffer. */
  data: number;
}

function readElement(bytes: Uint8Array, position: number): Element | null {
  if (position >= bytes.length) return null;
  const first = bytes[position];
  let idLength = 1;
  for (let mask = 0x80; idLength <= 4 && !(first & mask); mask >>= 1) idLength++;
  if (idLength > 4 || position + idLength >= bytes.length) return null;
  let id = 0;
  for (let i = 0; i < idLength; i++) id = id * 256 + bytes[position + i];
  const sizeAt = position + idLength;
  const sizeFirst = bytes[sizeAt];
  let sizeLength = 1;
  let mask = 0x80;
  while (sizeLength <= 8 && !(sizeFirst & mask)) {
    mask >>= 1;
    sizeLength++;
  }
  if (sizeLength > 8 || sizeAt + sizeLength > bytes.length) return null;
  let size = sizeFirst & (mask - 1);
  let allOnes = size === mask - 1;
  for (let i = 1; i < sizeLength; i++) {
    size = size * 256 + bytes[sizeAt + i];
    allOnes = allOnes && bytes[sizeAt + i] === 0xff;
  }
  return { id, size: allOnes ? -1 : size, data: sizeAt + sizeLength };
}

function readUint(bytes: Uint8Array, element: Element): number {
  let value = 0;
  for (let i = 0; i < element.size && i < 8; i++) value = value * 256 + bytes[element.data + i];
  return value;
}

function readString(bytes: Uint8Array, element: Element): string {
  return new TextDecoder().decode(bytes.subarray(element.data, element.data + element.size)).replace(/\0+$/, '');
}

/** Children of [start, end), stopping at the buffer end or an unknown-size child. */
function* children(bytes: Uint8Array, start: number, end: number): Generator<Element> {
  let position = start;
  const limit = Math.min(end, bytes.length);
  while (position < limit) {
    const element = readElement(bytes, position);
    if (!element) return;
    yield element;
    if (element.size < 0) return;
    position = element.data + element.size;
  }
}

function parseTracks(bytes: Uint8Array, tracks: Element): AudioTrackInfo[] {
  const result: AudioTrackInfo[] = [];
  for (const entry of children(bytes, tracks.data, tracks.data + tracks.size)) {
    if (entry.id !== TRACK_ENTRY || entry.size < 0) continue;
    let type = 0;
    let codec = '';
    let language: string | null = 'eng'; // Matroska's default when the element is absent
    let bcp47: string | null = null;
    let name: string | null = null;
    for (const field of children(bytes, entry.data, entry.data + entry.size)) {
      if (field.id === TRACK_TYPE) type = readUint(bytes, field);
      else if (field.id === CODEC_ID) codec = readString(bytes, field);
      else if (field.id === LANGUAGE) language = readString(bytes, field);
      else if (field.id === LANGUAGE_BCP47) bcp47 = readString(bytes, field);
      else if (field.id === NAME) name = readString(bytes, field);
    }
    if (type !== AUDIO_TRACK) continue;
    result.push({ language: normalizeTrackLanguage(bcp47 ?? language, name), codec: matroskaCodec(codec), name });
  }
  return result;
}

type ParseResult = { tracks: AudioTrackInfo[] } | { readAt: number; length: number } | null;

/** Tracks from the start of a Matroska file, or where to read them (from the SeekHead). */
export function parseMatroskaStart(bytes: Uint8Array): ParseResult {
  const header = readElement(bytes, 0);
  if (!header || header.id !== EBML_HEADER || header.size < 0) return null;
  const segment = readElement(bytes, header.data + header.size);
  if (!segment || segment.id !== SEGMENT) return null;
  const segmentEnd = segment.size < 0 ? Number.MAX_SAFE_INTEGER : segment.data + segment.size;
  let tracksAt: number | null = null;
  for (const element of children(bytes, segment.data, segmentEnd)) {
    if (element.id === TRACKS) {
      if (element.data + element.size <= bytes.length) return { tracks: parseTracks(bytes, element) };
      return { readAt: element.data - 12 < 0 ? 0 : element.data - 12, length: element.size + 24 };
    }
    if (element.id === SEEK_HEAD && element.size > 0) {
      for (const seek of children(bytes, element.data, element.data + element.size)) {
        if (seek.id !== SEEK || seek.size < 0) continue;
        let id = 0;
        let position = -1;
        for (const field of children(bytes, seek.data, seek.data + seek.size)) {
          if (field.id === SEEK_ID) id = readUint(bytes, field);
          else if (field.id === SEEK_POSITION) position = readUint(bytes, field);
        }
        if (id === TRACKS && position >= 0) tracksAt = segment.data + position;
      }
    }
    if (element.id === CLUSTER) break;
  }
  return tracksAt !== null ? { readAt: tracksAt, length: 64 * 1024 } : null;
}

/** Tracks from bytes that start at (or a few bytes before) the Tracks element. */
export function parseMatroskaTracksAt(bytes: Uint8Array): AudioTrackInfo[] | null {
  for (let offset = 0; offset < Math.min(bytes.length, 32); offset++) {
    const element = readElement(bytes, offset);
    if (element?.id === TRACKS && element.size >= 0 && element.data + element.size <= bytes.length) return parseTracks(bytes, element);
  }
  return null;
}

// region MP4 (ISO BMFF) --------------------------------------------------------------------------

interface Box {
  type: string;
  /** Box data start and end in the buffer (end may pass the buffer end). */
  data: number;
  end: number;
  start: number;
}

function readBox(bytes: Uint8Array, position: number, view: DataView): Box | null {
  if (position + 8 > bytes.length) return null;
  let size = view.getUint32(position);
  const type = String.fromCharCode(bytes[position + 4], bytes[position + 5], bytes[position + 6], bytes[position + 7]);
  let data = position + 8;
  if (size === 1) {
    if (position + 16 > bytes.length) return null;
    size = Number(view.getBigUint64(position + 8));
    data = position + 16;
  } else if (size === 0) {
    size = Number.MAX_SAFE_INTEGER - position;
  }
  if (size < data - position) return null;
  return { type, data, end: position + size, start: position };
}

function* boxes(bytes: Uint8Array, view: DataView, start: number, end: number): Generator<Box> {
  let position = start;
  while (position < Math.min(end, bytes.length)) {
    const box = readBox(bytes, position, view);
    if (!box) return;
    yield box;
    position = box.end;
  }
}

function child(bytes: Uint8Array, view: DataView, parent: Box, type: string): Box | null {
  for (const box of boxes(bytes, view, parent.data, parent.end)) if (box.type === type) return box;
  return null;
}

function parseMoov(bytes: Uint8Array, view: DataView, moov: Box): AudioTrackInfo[] {
  const result: AudioTrackInfo[] = [];
  for (const trak of boxes(bytes, view, moov.data, moov.end)) {
    if (trak.type !== 'trak') continue;
    const mdia = child(bytes, view, trak, 'mdia');
    const hdlr = mdia && child(bytes, view, mdia, 'hdlr');
    if (!mdia || !hdlr || hdlr.data + 12 > bytes.length) continue;
    const handler = String.fromCharCode(...bytes.subarray(hdlr.data + 8, hdlr.data + 12));
    if (handler !== 'soun') continue;
    let language: string | null = null;
    const mdhd = child(bytes, view, mdia, 'mdhd');
    if (mdhd) {
      const at = mdhd.data + (bytes[mdhd.data] === 1 ? 32 : 20);
      if (at + 2 <= bytes.length) {
        const packed = view.getUint16(at);
        language = String.fromCharCode(((packed >> 10) & 31) + 0x60, ((packed >> 5) & 31) + 0x60, (packed & 31) + 0x60);
      }
    }
    let codec: AudioTrackInfo['codec'] = 'other';
    const minf = child(bytes, view, mdia, 'minf');
    const stbl = minf && child(bytes, view, minf, 'stbl');
    const stsd = stbl && child(bytes, view, stbl, 'stsd');
    if (stsd && stsd.data + 16 <= bytes.length) codec = mp4Codec(String.fromCharCode(...bytes.subarray(stsd.data + 12, stsd.data + 16)));
    result.push({ language: normalizeTrackLanguage(language, null), codec, name: null });
  }
  return result;
}

/** Tracks from bytes starting at a top-level box, or where the "moov" box is. */
export function parseMp4At(bytes: Uint8Array, offset: number): ParseResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let position = 0;
  while (position + 8 <= bytes.length) {
    const box = readBox(bytes, position, view);
    if (!box || !/^[\x20-\x7e]{4}$/.test(box.type)) return null;
    if (box.type === 'moov') {
      if (box.end <= bytes.length) return { tracks: parseMoov(bytes, view, box) };
      return { readAt: offset + box.start, length: box.end - box.start };
    }
    if (box.end > bytes.length) return { readAt: offset + box.end, length: 2 * 1024 * 1024 };
    position = box.end;
  }
  return null;
}

export const isMp4Start = (bytes: Uint8Array) => bytes.length >= 8 && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp';

// region fetching --------------------------------------------------------------------------------

const FIRST_READ = 512 * 1024;
const MAX_READ = 2 * 1024 * 1024;

type RangeReader = (url: string, start: number, length: number) => Promise<Uint8Array | null>;

async function readBody(response: Response, length: number): Promise<Uint8Array | null> {
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < length) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.length;
  }
  reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(Math.min(total, length));
  let offset = 0;
  for (const chunk of chunks) {
    const part = chunk.subarray(0, bytes.length - offset);
    bytes.set(part, offset);
    offset += part.length;
    if (offset >= bytes.length) break;
  }
  return bytes;
}

/**
 * Asks the file host for a byte range; hosts that refuse the site (CORS) are read through the
 * site's own /api/probe, which returns at most 2 MB and nothing else (the URL goes in the POST
 * body so it stays out of request logs).
 */
export const readRange: RangeReader = async (url, start, length) => {
  const size = Math.min(length, MAX_READ);
  try {
    const response = await fetch(url, { headers: { Range: `bytes=${start}-${start + size - 1}` }, signal: AbortSignal.timeout(6_000) });
    if (response.status === 206 || (response.status === 200 && start === 0)) return await readBody(response, size);
    if (response.status !== 200) return null;
  } catch {
    // Usually CORS: try the relay.
  }
  try {
    const response = await fetch('/api/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, start, length: size }),
      signal: AbortSignal.timeout(8_000),
    });
    return await readBody(response, size);
  } catch {
    return null;
  }
};

/** Reads the audio tracks of a file (MKV or MP4), or null when it cannot be told. */
export async function probeUrl(url: string, read: RangeReader = readRange): Promise<AudioProbe | null> {
  const head = await read(url, 0, FIRST_READ);
  if (!head || head.length < 16) return null;
  if (isMp4Start(head)) {
    let result = parseMp4At(head, 0);
    for (let step = 0; step < 3 && result && 'readAt' in result; step++) {
      const bytes = await read(url, result.readAt, Math.min(result.length, MAX_READ));
      if (!bytes) return null;
      result = parseMp4At(bytes, result.readAt);
    }
    return result && 'tracks' in result ? { tracks: result.tracks } : null;
  }
  const result = parseMatroskaStart(head);
  if (!result) return null;
  if ('tracks' in result) return { tracks: result.tracks };
  const bytes = await read(url, result.readAt, Math.min(result.length, MAX_READ));
  const tracks = bytes ? parseMatroskaTracksAt(bytes) : null;
  return tracks ? { tracks } : null;
}

// region per-stream cache ------------------------------------------------------------------------

const cache = new Map<string, Promise<AudioProbe | null>>();
const known = new Map<string, AudioProbe | null>();

/** Direct HTTP files only: HLS/DASH list their tracks themselves, torrents need the server. */
export function probeableUrl(stream: Stream): string | null {
  const url = stream.url;
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (/\.(m3u8|mpd)(\?|$)/i.test(url)) return null;
  return url;
}

export function probeStream(stream: Stream, timeoutMs = 7_000): Promise<AudioProbe | null> {
  const url = probeableUrl(stream);
  if (!url) return Promise.resolve(null);
  let pending = cache.get(url);
  if (!pending) {
    pending = probeUrl(url)
      .catch(() => null)
      .then((probe) => {
        known.set(url, probe);
        return probe;
      });
    cache.set(url, pending);
  }
  return Promise.race([pending, new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs))]);
}

/** What is already known about a stream (undefined: not probed yet). */
export function knownProbe(stream: Stream): AudioProbe | null | undefined {
  const url = probeableUrl(stream);
  return url ? known.get(url) : null;
}

/** 0: plays Portuguese with sound; 1: unknown or another language with sound; 2: silent. */
export function audioTier(stream: Stream, probe: AudioProbe | null | undefined, capabilities: PlaybackCapabilities): number {
  if (probe) return playsPortuguese(probe, capabilities) ? 0 : playsSilent(probe, capabilities) ? 2 : 1;
  return lacksBrowserAudio(streamInsights(stream), capabilities) ? 2 : 1;
}

/** Stable re-order by what the files really play: Portuguese with sound, then the rest, silent last. */
export function orderByAudio<T extends { stream: Stream }>(items: T[], capabilities: PlaybackCapabilities, probes: (AudioProbe | null | undefined)[]): T[] {
  return items
    .map((item, index) => ({ item, index, tier: audioTier(item.stream, probes[index], capabilities) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((entry) => entry.item);
}

/** Probes the best few sources (in parallel, a few seconds at most) and re-orders them. */
export async function probeAndOrder<T extends { stream: Stream }>(items: T[], capabilities: PlaybackCapabilities, limit = 8, timeoutMs = 6_000): Promise<T[]> {
  const head = items.slice(0, limit);
  const probes = await Promise.all(head.map((item) => probeStream(item.stream, timeoutMs)));
  return [...orderByAudio(head, capabilities, probes), ...items.slice(limit)];
}

/** Test hook: forget every probed file. */
export function resetProbeCache() {
  cache.clear();
  known.clear();
}
