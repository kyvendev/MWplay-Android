// Best-source ranking, MW Server names, badges, "Semelhantes" and library clearing
// (same rules as StreamRanker / SimilarTitles / library management in the apps).
import { describe, expect, it, vi } from 'vitest';
import type { Stream } from '../src/services/stremio/types';
import { DEFAULT_CAPABILITIES, PT_BR, rankStreams, serverName, streamBadges, streamInsights } from '../src/shared/streamRanking';
import { loadSimilar, mergeSimilar, pickCatalog, catalogSources, similarEndpoints } from '../src/shared/similarTitles';
import { clearWholeLibrary, removedMessage } from '../src/shared/libraryManagement';

const item = (addon: string, stream: Stream, playable = true) => ({ addon, stream, playable });

describe('best source', () => {
  it('reads Brazilian audio, quality and debrid cache from the stream text', () => {
    const insights = streamInsights({ name: 'Torrentio\n[TB+] 1080p', description: 'Filme.2023.DUAL.1080p\n🇧🇷 / 🇺🇸\n👤 120 💾 2.1 GB ⚙️ ThePirateBay' });
    expect(insights.audioLanguages).toContain(PT_BR);
    expect(insights.resolution).toBe(1080);
    expect(insights.debridCached).toBe(true);
    expect(streamBadges(insights).map((badge) => badge.label)).toEqual(expect.arrayContaining(['1080p', '🇵🇹 PT-BR', 'Instantâneo']));
  });

  it('playable first, Torrentio before other addons, Portuguese before more seeds', () => {
    const other = item('Comet', { url: 'https://c.example/a.mp4', name: '1080p', description: '👤 999' });
    const english = item('Torrentio', { url: 'https://t.example/en.mp4', name: 'Torrentio 1080p', description: 'Movie.1080p\n👤 500' });
    const dubbed = item('Torrentio', { url: 'https://t.example/pt.mp4', name: 'Torrentio 1080p', description: 'Filme.1080p.DUBLADO\n👤 20' });
    const blocked = item('Torrentio', { infoHash: 'a'.repeat(40), name: 'Torrentio 4K', description: '👤 9999' }, false);
    const ranked = rankStreams([blocked, other, english, dubbed], DEFAULT_CAPABILITIES);
    expect(ranked).toEqual([dubbed, english, other, blocked]);
  });

  it('Dolby/DTS-only audio (silent in Chrome) goes below sources with AAC or unknown audio', () => {
    const dolby = item('Torrentio', { url: 'https://t.example/ddp.mkv', name: 'Torrentio 1080p', description: 'Serie.S01E01.1080p.WEB-DL.DDP5.1.H264\n👤 900' });
    const dts = item('Torrentio', { url: 'https://t.example/dts.mkv', name: 'Torrentio 1080p', description: 'Serie.S01E01.1080p.BluRay.DTS-HD.MA\n👤 800' });
    const aac = item('Torrentio', { url: 'https://t.example/aac.mp4', name: 'Torrentio 720p', description: 'Serie.S01E01.720p.WEB.AAC2.0\n👤 3' });
    expect(streamInsights(dolby.stream).audioCodecs).toContain('eac3');
    expect(rankStreams([dolby, dts, aac], DEFAULT_CAPABILITIES)[0]).toBe(aac);
    // Edge with Dolby support plays DDP: then the better release wins again.
    expect(rankStreams([dolby, aac], { ...DEFAULT_CAPABILITIES, eac3: true, ac3: true })[0]).toBe(dolby);
  });

  it('sources are named by rank, never by addon', () => {
    expect([0, 1, 9].map(serverName)).toEqual(['MW Server 1', 'MW Server 2', 'MW Server 10']);
  });
});

describe('Semelhantes', () => {
  const addons = [
    {
      transportUrl: 'https://v3-cinemeta.strem.io/manifest.json',
      manifest: { id: 'com.linvo.cinemeta', catalogs: [{ id: 'top', type: 'movie', extra: [{ name: 'genre', options: ['Drama', 'Comedy'] }, { name: 'skip' }] }] },
    },
  ];

  it('asks Cinemeta by the title genres and ranks titles found in more genres first', async () => {
    const source = pickCatalog(catalogSources(addons), 'movie')!;
    expect(similarEndpoints(source, ['drama', 'Comedy', 'Horror'])).toEqual([
      'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Drama.json',
      'https://v3-cinemeta.strem.io/catalog/movie/top/genre=Comedy.json',
    ]);
    const meta = (id: string) => ({ id, type: 'movie', name: id });
    expect(mergeSimilar([[meta('self'), meta('a'), meta('b')], [meta('b')]], 'self').map((m) => m.id)).toEqual(['b', 'a']);

    const fetcher = vi.fn(async () => new Response(JSON.stringify({ metas: [meta('x')] })));
    expect((await loadSimilar(addons, 'movie', 'tt-test', ['Drama'], fetcher as unknown as typeof fetch)).map((m) => m.id)).toEqual(['x']);
    expect(await loadSimilar(addons, 'series', 'tt-none', ['Drama'], fetcher as unknown as typeof fetch)).toEqual([]);
  });
});

describe('Limpar biblioteca', () => {
  it('empties every page of the unfiltered library, then restores the filter shown', async () => {
    let library = Array.from({ length: 5 }, (_, i) => ({ _id: `id${i}`, name: `T${i}`, type: 'movie', progress: 0 }));
    const listeners = new Set<(event: { name: string; args: string[] }) => void>();
    const emit = () => listeners.forEach((listener) => listener({ name: 'NewState', args: ['library'] }));
    let filter: string | null = 'series';
    const core = {
      onEvent: (listener: never) => (listeners.add(listener), () => listeners.delete(listener)),
      loadLibrary: vi.fn(async (type: string | null) => {
        filter = type;
        queueMicrotask(emit);
      }),
      getState: async () => ({ selected: { request: { type: filter, sort: 'lastwatched', page: 1 } }, catalog: library.slice(0, 2) }),
      removeFromLibrary: vi.fn(async (id: string) => {
        library = library.filter((entry) => entry._id !== id);
        queueMicrotask(emit);
      }),
    };
    const removed = await clearWholeLibrary(core as never, { type: 'series', sort: 'name' });
    expect(removed.map((entry) => entry._id)).toEqual(['id0', 'id1', 'id2', 'id3', 'id4']);
    expect(library).toEqual([]);
    expect(core.loadLibrary).toHaveBeenLastCalledWith('series', 'name');
    expect(removedMessage(5)).toBe('Biblioteca limpa: 5 títulos removidos');
  });
});

describe('audio tracks read from the file header', () => {
  it('reads Matroska audio tracks in file order, with language and codec', async () => {
    const { parseMatroskaStart } = await import('../src/shared/mediaProbe');
    const { matroska } = await import('./mkv');
    const result = parseMatroskaStart(matroska([{ codec: 'A_EAC3', language: 'eng' }, { codec: 'A_AAC', language: 'por', name: 'Português' }, { codec: 'A_DTS' }]));
    expect(result).toEqual({
      tracks: [
        { language: 'en', codec: 'eac3', name: null },
        { language: 'pt', codec: 'aac', name: 'Português' },
        // No Language element: Matroska's default, English.
        { language: 'en', codec: 'dts', name: null },
      ],
    });
  });

  it('puts files whose first track is Portuguese and audible first, silent ones last', async () => {
    const { orderByAudio } = await import('../src/shared/mediaProbe');
    const english = { stream: { url: 'https://x.example/en.mkv' } };
    const silentPt = { stream: { url: 'https://x.example/ac3.mkv' } };
    const portuguese = { stream: { url: 'https://x.example/pt.mkv' } };
    const unknown = { stream: { url: 'https://x.example/unknown.mkv' } };
    const ordered = orderByAudio([english, silentPt, unknown, portuguese], DEFAULT_CAPABILITIES, [
      { tracks: [{ language: 'en', codec: 'aac', name: null }, { language: 'pt', codec: 'aac', name: null }] },
      { tracks: [{ language: 'pt', codec: 'ac3', name: null }] },
      null,
      { tracks: [{ language: 'pt', codec: 'aac', name: null }] },
    ]);
    expect(ordered).toEqual([portuguese, english, unknown, silentPt]);
  });

  it('probes through the reader and follows the SeekHead when Tracks is further in', async () => {
    const { probeUrl } = await import('../src/shared/mediaProbe');
    const { matroska } = await import('./mkv');
    const file = matroska([{ codec: 'A_OPUS', language: 'pt-BR' }]);
    const probe = await probeUrl('https://x.example/a.mkv', async (_url, start, length) => file.subarray(start, start + length));
    expect(probe).toEqual({ tracks: [{ language: 'pt', codec: 'opus', name: null }] });
    expect(await probeUrl('https://x.example/b.mkv', async () => new Uint8Array(64))).toBeNull();
  });
});
