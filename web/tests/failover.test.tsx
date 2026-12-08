// Automatic source switch: the shared rules (same cases as SourceFailoverTest in the apps) and the
// player wiring with the video engine replaced by a test double and fake timers.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoreProvider } from '../src/services/stremio/CoreProvider';
import { PlayerPage } from '../src/features/player/PlayerPage';
import { getPlaybackRequest, setPlaybackRequest, type PlaybackCandidate, type PlaybackRequest } from '../src/features/player/playbackRequest';
import { addonRank, DEFAULT_FAILOVER_CONFIG, PlaybackStartDetector, SourceFailoverSession } from '../src/shared/sourceFailover';
import { createFakeCore } from './fakeCore';
import { ctxFixture } from './fixtures/coreStates';
import { fakeFileHost, matroska } from './mkv';
import { resetProbeCache } from '../src/shared/mediaProbe';

const engines: { load: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];

vi.mock('../src/features/player/videoEngine', () => ({
  EXTERNAL_TRACK_LABEL: 'mw-external',
  VideoEngine: class {
    load = vi.fn(() => Promise.resolve());
    destroy = vi.fn();
    audioTracks = () => [];
    embeddedSubtitles = () => [];
    selectEmbeddedSubtitle = vi.fn();
    selectAudioTrack = vi.fn();
    embeddedTrack = () => null;
    mediaError = () => null;
    constructor() {
      engines.push(this);
    }
  },
}));

type Source = { key: string; addon: string; seeds: number };
const torrentio: Source = { key: 't-a', addon: 'Torrentio', seeds: 50 };
const torrentioB: Source = { key: 't-b', addon: 'Torrentio', seeds: 10 };
const frost: Source = { key: 'f-a', addon: 'FrostStream', seeds: 0 };
const frostB: Source = { key: 'f-b', addon: 'Frost Stream', seeds: 3 };
const bestCine: Source = { key: 'b-a', addon: 'Best Cine', seeds: 0 };
const comet: Source = { key: 'o-a', addon: 'Comet', seeds: 99 };
const available = [torrentio, torrentioB, frost, frostB, bestCine, comet];
const bySeeds = (a: Source, b: Source) => b.seeds - a.seeds;

describe('source switch rules', () => {
  let clock = 0;
  const session = (config = DEFAULT_FAILOVER_CONFIG) => new SourceFailoverSession<Source>(config, (item) => item.key, (item) => item.addon, () => clock);
  beforeEach(() => (clock = 0));

  it('first source starts normally', () => {
    const s = session();
    s.begin(torrentio);
    clock = 8_000;
    expect(s.onStarted()).toBe(8_000);
    expect(s.attempts.map((attempt) => attempt.outcome)).toEqual(['started']);
  });

  it('a timeout switches to the next addon and the second source starts', () => {
    const s = session();
    s.begin(torrentio);
    clock = 30_000;
    expect(s.onFailed('timeout', null, available, bySeeds)).toBe(frostB);
    clock = 38_000;
    expect(s.onStarted()).toBe(8_000);
    expect(s.attempts.map((attempt) => attempt.outcome)).toEqual(['timeout', 'started']);
  });

  it('a definitive failure switches at once', () => {
    const s = session();
    s.begin(torrentio);
    clock = 2_000;
    expect(s.onFailed('failed', 'formato incompatível', available, bySeeds)).toBe(frostB);
    expect(s.attempts[0].elapsedMs).toBe(2_000);
  });

  it('every source fails and the chain ends, without unregistered addons', () => {
    const s = session();
    s.begin(torrentio);
    expect(s.onFailed('timeout', null, available, bySeeds)).toBe(frostB);
    expect(s.onFailed('failed', null, available, bySeeds)).toBe(bestCine);
    expect(s.onFailed('timeout', null, available, bySeeds)).toBeNull();
    expect(s.attempts.some((attempt) => attempt.addon === 'Comet')).toBe(false);
  });

  it('a started playback is never interrupted and duplicate reports are ignored', () => {
    const s = session();
    s.begin(frost);
    expect(s.onFailed('failed', null, [...available, frost], bySeeds)).toBe(torrentio);
    s.onStarted();
    expect(s.onFailed('timeout', null, available, bySeeds)).toBeNull();
    expect(s.onStarted()).toBeNull();
    expect(s.attempts.map((attempt) => attempt.key)).toEqual(['f-a', 't-a']);
  });

  it('cancelling, the switch being off or the cap stop it', () => {
    const cancelled = session();
    cancelled.begin(torrentio);
    cancelled.cancel();
    expect(cancelled.onFailed('timeout', null, available, bySeeds)).toBeNull();
    const off = session({ ...DEFAULT_FAILOVER_CONFIG, enabled: false });
    off.begin(torrentio);
    expect(off.onFailed('timeout', null, available, bySeeds)).toBeNull();
    expect(addonRank('Torrentio Brazuca')).toBe(0);
    expect(addonRank('BEST-CINE')).toBe(2);
    expect(addonRank('Comet')).toBeNull();
  });

  it('start needs real progress, not just opening or the resume seek', () => {
    const detector = new PlaybackStartDetector();
    expect(detector.onUpdate(false, true, 0, false)).toBe(false);
    expect(detector.onUpdate(true, false, 0, false)).toBe(false);
    expect(detector.onUpdate(true, false, 600_000, false)).toBe(false);
    expect(detector.onUpdate(true, false, 600_400, false)).toBe(false);
    expect(detector.onUpdate(true, false, 601_100, false)).toBe(true);
    expect(detector.onUpdate(true, false, 602_000, false)).toBe(false);
  });
});

describe('player with automatic source switch', () => {
  const candidate = (addon: string, url: string, order = 0): PlaybackCandidate => ({
    key: `${addon}|${order}`,
    addon,
    stream: { url },
    streamRequest: { base: `https://${addon.toLowerCase()}.example/manifest.json`, path: { resource: 'stream', type: 'movie', id: 'tt1', extra: [] } },
    playable: true,
    order,
  });
  const first = candidate('Torrentio', 'https://a.example/video.mp4');
  const second = candidate('FrostStream', 'https://b.example/video.mp4');
  const third = candidate('BestCine', 'https://c.example/video.mp4');
  const base: PlaybackRequest = {
    stream: first.stream,
    streamRequest: first.streamRequest,
    metaRequest: null,
    title: 'Filme de teste',
    subtitle: null,
    backdrop: null,
    returnTo: { type: 'movie', id: 'tt1', videoId: null },
    candidate: first,
    alternatives: [first, second, third],
  };
  const playerFor = (item: PlaybackCandidate, stream: unknown = { type: 'Ready', content: { url: item.stream.url } }) => ({
    selected: { stream: item.stream, streamRequest: item.streamRequest, metaRequest: null, subtitlesPath: null },
    stream,
    subtitles: [],
    nextVideo: null,
    libraryItem: null,
  });
  const mount = (player: unknown) => {
    setPlaybackRequest(base);
    const fake = createFakeCore({ ctx: ctxFixture(true), player });
    const view = render(
      <CoreProvider core={fake.core}>
        <PlayerPage />
      </CoreProvider>,
    );
    return { fake, view };
  };
  const live = () => engines.filter((engine) => engine.destroy.mock.calls.length === 0);
  const loads = (fake: ReturnType<typeof createFakeCore>) =>
    fake.dispatched.map((entry) => entry.action as { action: string; args?: { model?: string; args?: { stream?: { url?: string } } } }).filter((action) => action.action === 'Load' && action.args?.model === 'Player').map((action) => action.args!.args!.stream!.url);

  beforeEach(() => {
    vi.useFakeTimers();
    engines.length = 0;
    localStorage.clear();
    HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
    HTMLMediaElement.prototype.pause = vi.fn();
    window.location.hash = '#/player';
    vi.stubGlobal('fetch', fakeFileHost({}));
    resetProbeCache();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('switches to the next addon after 30 s without playback, with one engine at a time', async () => {
    const { fake } = mount(playerFor(first, null));
    await act(async () => {});
    await act(async () => vi.advanceTimersByTime(29_000));
    expect(loads(fake)).toEqual([first.stream.url]);
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(loads(fake)).toEqual([first.stream.url, second.stream.url]);
    expect(getPlaybackRequest()?.stream).toBe(second.stream);
    expect(document.querySelector('.player__notice')?.textContent).toBe('MW Server 1 não iniciou em 30 s. Tentando MW Server 2…');
    expect(live()).toHaveLength(1);
  });

  it('a definitive error switches at once, and every source failing shows the choice', async () => {
    const { fake } = mount(playerFor(first, { type: 'Err', content: 'falhou' }));
    await act(async () => {});
    expect(loads(fake)).toEqual([first.stream.url, second.stream.url]);
    await act(async () => vi.advanceTimersByTime(30_000));
    await act(async () => vi.advanceTimersByTime(30_000));
    expect(loads(fake)).toEqual([first.stream.url, second.stream.url, third.stream.url]);
    expect(screen.getByRole('dialog', { name: 'Nenhuma fonte conseguiu iniciar a reprodução.' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await act(async () => {});
    // The chain starts again from the chosen stream (which still fails at once here).
    expect(loads(fake).slice(3)).toEqual([first.stream.url, second.stream.url]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(live()).toHaveLength(1);
  });

  it('never interrupts a source that started playing', async () => {
    const { fake, view } = mount(playerFor(first));
    await act(async () => {});
    const element = view.container.querySelector('video')!;
    let current = 0;
    Object.defineProperty(element, 'duration', { value: 5_400, configurable: true });
    Object.defineProperty(element, 'currentTime', { get: () => current, configurable: true });
    fireEvent(element, new Event('play'));
    fireEvent(element, new Event('playing'));
    for (const position of [0.2, 0.7, 1.3]) {
      current = position;
      fireEvent(element, new Event('timeupdate'));
    }
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(loads(fake)).toEqual([first.stream.url]);
    expect(document.querySelector('.player__notice')).toBeNull();
  });

  const playFor = (element: HTMLVideoElement, positions: number[], audioBytes: number) => {
    let current = 0;
    Object.defineProperty(element, 'duration', { value: 5_400, configurable: true });
    Object.defineProperty(element, 'currentTime', { get: () => current, configurable: true });
    Object.defineProperty(element, 'webkitAudioDecodedByteCount', { value: audioBytes, configurable: true });
    fireEvent(element, new Event('play'));
    fireEvent(element, new Event('playing'));
    for (const position of positions) {
      current = position;
      fireEvent(element, new Event('timeupdate'));
    }
  };

  it('a source playing without sound moves to the next one at the same position', async () => {
    const { fake, view } = mount(playerFor(first));
    await act(async () => {});
    playFor(view.container.querySelector('video')!, [0.5, 1.5, 3, 5, 6], 0);
    await act(async () => {});
    expect(loads(fake)).toEqual([first.stream.url, second.stream.url]);
    expect(document.querySelector('.player__notice')?.textContent).toBe('MW Server 1 está sem som neste navegador. Trocando para MW Server 2…');
  });

  it('a source with sound is never switched for silence', async () => {
    const { fake, view } = mount(playerFor(first));
    await act(async () => {});
    playFor(view.container.querySelector('video')!, [0.5, 1.5, 3, 5, 6, 9], 4_096);
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(loads(fake)).toEqual([first.stream.url]);
  });

  it('Continuar assistindo: finds FrostStream in the core even if it answered after the click, without restarting the clock', async () => {
    const streamPath = first.streamRequest!.path;
    const metaDetails = (groups: { name: string; url: string }[]) => ({
      selected: { metaPath: { resource: 'meta', type: 'movie', id: 'tt1', extra: [] }, streamPath },
      metaItem: null,
      libraryItem: null,
      title: null,
      streams: groups.map((group) => ({
        content: { type: 'Ready', content: [{ url: group.url }] },
        addon: { manifest: { id: group.name.toLowerCase(), name: group.name }, transportUrl: `https://${group.name.toLowerCase()}.example/manifest.json` },
      })),
    });
    setPlaybackRequest({ ...base, alternatives: [first], torrentsAvailable: false });
    const fake = createFakeCore({ ctx: ctxFixture(true), player: playerFor(first, null), meta_details: metaDetails([{ name: 'Torrentio', url: first.stream.url! }]) });
    render(
      <CoreProvider core={fake.core}>
        <PlayerPage />
      </CoreProvider>,
    );
    await act(async () => {});
    await act(async () => vi.advanceTimersByTime(20_000));
    // FrostStream answers while Torrentio is still loading.
    act(() => fake.setState('meta_details', metaDetails([{ name: 'Torrentio', url: first.stream.url! }, { name: 'FrostStream', url: second.stream.url! }])));
    await act(async () => {});
    await act(async () => vi.advanceTimersByTime(10_000));
    expect(loads(fake)).toEqual([first.stream.url, second.stream.url]);
    expect(document.querySelector('.player__notice')?.textContent).toBe('MW Server 1 não iniciou em 30 s. Tentando MW Server 2…');
  });

  it('Áudio reads the file: a Multiaudio file playing English moves to a file whose first track is Portuguese', async () => {
    // first: Multiaudio with English first (plays English); second: Multiaudio but Portuguese
    // only as 2nd track (still English here); third: Portuguese first.
    vi.stubGlobal(
      'fetch',
      fakeFileHost({
        [first.stream.url!]: matroska([{ codec: 'A_AAC', language: 'eng' }, { codec: 'A_AAC', language: 'por' }]),
        [second.stream.url!]: matroska([{ codec: 'A_EAC3', language: 'eng' }, { codec: 'A_AAC', language: 'por' }]),
        [third.stream.url!]: matroska([{ codec: 'A_AAC', language: 'por', name: 'Português' }, { codec: 'A_AAC', language: 'eng' }]),
      }),
    );
    const multi = (item: PlaybackCandidate) => ({ ...item, stream: { url: item.stream.url, description: 'Serie.S01E01.1080p.MULTI.DUAL 🇧🇷 🇺🇸' } });
    setPlaybackRequest({ ...base, alternatives: [multi(first), multi(second), multi(third)] });
    const fake = createFakeCore({ ctx: ctxFixture(true), player: playerFor(first) });
    render(
      <CoreProvider core={fake.core}>
        <PlayerPage />
      </CoreProvider>,
    );
    // The file headers are read in the background.
    for (let i = 0; i < 10; i++) await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Áudio' }));
    expect(screen.getByText((text) => text.toLowerCase() === 'áudio deste arquivo: inglês (é o que toca), português.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Idioma original' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Português (dublado)' }));
    for (let i = 0; i < 5; i++) await act(async () => {});
    expect(loads(fake)).toEqual([first.stream.url, third.stream.url]);
  });

  it('closing the player cancels the switch', async () => {
    const { fake, view } = mount(playerFor(first, null));
    await act(async () => {});
    view.unmount();
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(loads(fake)).toEqual([first.stream.url]);
  });
});
