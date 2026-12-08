import { useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from '../../app/router';
import { useBackHandler } from '../../app/back';
import { BackIcon, CheckIcon, PlayIcon, PlusIcon } from '../../components/icons';
import { Modal } from '../../components/Modal';
import { Poster, Shelf } from '../../components/Poster';
import { StreamBadges } from '../../components/StreamBadges';
import { EmptyState, ErrorState, LoadingState, Spinner } from '../../components/States';
import { useCore, useCoreState } from '../../services/stremio/CoreProvider';
import { episodeLabel, metaLinks, streamKind } from '../../services/stremio/streams';
import type { MetaItem, MetaItemPreview, Stream, StreamsGroup, Video } from '../../services/stremio/types';
import { genreName } from '../../shared/contentLabels';
import { loadSimilar } from '../../shared/similarTitles';
import { parseRuntimeMinutes, streamInsights } from '../../shared/streamRanking';
import { pickRemembered, recallStream, rememberStream, selectionOf } from '../../shared/streamMemory';
import { browserCapabilities, candidatesFrom, playableInBrowser, rankCandidates, setPlaybackRequest, type PlaybackCandidate } from '../player/playbackRequest';
import { probeAndOrder } from '../../shared/mediaProbe';

interface Props {
  type: string;
  id: string;
  videoId: string | null;
  /** From Continuar assistindo: play the remembered server as soon as its stream arrives. */
  resume?: boolean;
  /** Find the best source and play it, without the list of sources. */
  autoplay?: boolean;
}

/** Longest wait for slow addons before playing the best source found so far. */
const AUTOPLAY_WAIT_MS = 12_000;

/** "Escolher outra fonte" in the player: the next details screen opens with the list shown. */
let showSourcesNext = false;
export function requestSourceList() {
  showSourcesNext = true;
}

export function DetailsPage({ type, id, videoId, resume = false, autoplay = false }: Props) {
  const { core } = useCore();
  const details = useCoreState('meta_details');
  const server = useCoreState('streaming_server');
  const ctx = useCoreState('ctx');

  // One load per title/episode; revisiting the same route reuses the core's state.
  useEffect(() => {
    const selected = details?.selected;
    if (!details) return;
    const sameMeta = selected?.metaPath.type === type && selected?.metaPath.id === id;
    const expectedStream = videoId ?? (type === 'movie' ? id : null);
    const sameStream = (selected?.streamPath?.id ?? null) === expectedStream;
    if (!sameMeta || !sameStream) core.loadMetaDetails(type, id, videoId);
  }, [core, type, id, videoId, details === null]);

  const [resumeDone, setResumeDone] = useState(false);
  const [showSources, setShowSources] = useState(() => {
    const value = showSourcesNext;
    showSourcesNext = false;
    return value;
  });
  /** The automatic search for the best source: which video it is for, while it runs. */
  const [auto, setAuto] = useState<{ videoId: string | null; startedAt: number } | null>(autoplay ? { videoId, startedAt: Date.now() } : null);
  const [autoFailure, setAutoFailure] = useState<string | null>(null);
  const metaContent = details?.metaItem?.content;
  const meta: MetaItem | null = metaContent?.type === 'Ready' ? metaContent.content : null;
  const isCurrent = details?.selected?.metaPath.id === id;

  useBackHandler(() => {
    if (auto) {
      setAuto(null);
      return true;
    }
    window.history.length > 1 ? window.history.back() : navigate({ name: 'home' });
    return true;
  });

  // An episode picked with "play" (route flag) starts its own search. The flag is then dropped
  // from the address, so going back to this screen later does not play again by itself.
  useEffect(() => {
    if (!autoplay) return;
    setAutoFailure(null);
    setAuto({ videoId, startedAt: Date.now() });
    navigate({ name: 'detail', type, id, videoId }, { replace: true });
  }, [autoplay, videoId, type, id]);

  const torrentsAvailable = Boolean(server?.baseUrl) && server?.settings.type === 'Ready';
  const expectedStreamId = videoId ?? (type === 'movie' ? id : null);
  const streamsForThis = details?.selected?.streamPath?.id === expectedStreamId && isCurrent ? details?.streams ?? [] : [];
  const runtimeMinutes = parseRuntimeMinutes(meta?.runtime);
  // Every source of this video, best first, named "MW Server N".
  const ranked = useMemo(
    () => (details && isCurrent ? rankCandidates(candidatesFrom(details, details.selected?.streamPath ?? null, torrentsAvailable), runtimeMinutes) : []),
    [details, isCurrent, torrentsAvailable, runtimeMinutes],
  );

  // Resume: once streams load, play the remembered source/server; without it, the best source.
  const resumeState = useResume(resume && !resumeDone, type, id, expectedStreamId ?? id, streamsForThis);
  useEffect(() => {
    if (!resumeState || resumeDone || !meta || !details) return;
    setResumeDone(true);
    if (resumeState.kind === 'play') play(resumeState.stream, resumeState.group);
    else setAuto({ videoId, startedAt: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeState]);

  // Automatic best source: plays at once when a Torrentio source is instant (cached), otherwise
  // when every addon answered or after AUTOPLAY_WAIT_MS with what was found.
  const [, setTick] = useState(0);
  const autoRef = useRef(auto);
  autoRef.current = auto;
  const probing = useRef<typeof auto>(null);
  useEffect(() => {
    if (!auto) return;
    const timer = window.setTimeout(() => setTick((value) => value + 1), AUTOPLAY_WAIT_MS + 50);
    return () => window.clearTimeout(timer);
  }, [auto]);
  useEffect(() => {
    if (!auto || !meta || !details || auto.videoId !== videoId) return;
    if (details.selected?.streamPath?.id !== expectedStreamId) return;
    const groups = streamsForThis;
    const settled = groups.length > 0 && groups.every((group) => group.content.type !== 'Loading');
    const waited = Date.now() - auto.startedAt >= AUTOPLAY_WAIT_MS;
    const playable = ranked.filter((candidate) => candidate.playable);
    const best = playable[0];
    const instant = best !== undefined && best.addon.toLowerCase().includes('torrentio') && streamInsights(best.stream).debridCached;
    if (best && (instant || settled || waited)) {
      // Before playing, the best few files' headers say which one really plays Portuguese with
      // sound in this browser (the first audio track is the only one a browser plays).
      if (probing.current === auto) return;
      probing.current = auto;
      const token = auto;
      probeAndOrder(playable, browserCapabilities()).then((ordered) => {
        if (autoRef.current !== token) return; // cancelled meanwhile
        setAuto(null);
        playCandidate(ordered[0] ?? best);
      });
      return;
    }
    if (settled) {
      setAuto(null);
      setAutoFailure(
        ranked.length > 0
          ? 'Nenhuma das fontes encontradas toca neste navegador. Escolha uma fonte ou tente no app MW Play.'
          : 'Nenhuma fonte encontrada para este título agora. Tente novamente em instantes.',
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  if (!details || !isCurrent || !details.metaItem || metaContent?.type === 'Loading') {
    return (
      <main className="page">
        <DetailsTopBar />
        <LoadingState label="Carregando detalhes…" />
      </main>
    );
  }
  if (!meta) {
    return (
      <main className="page">
        <DetailsTopBar />
        <ErrorState message="Não foi possível carregar os detalhes deste título." onRetry={() => core.loadMetaDetails(type, id, videoId)} />
      </main>
    );
  }

  const links = metaLinks(meta);
  const isSeries = meta.videos.length > 0 && type !== 'movie';
  const selectedVideo = isSeries ? meta.videos.find((video) => video.id === details.selected?.streamPath?.id) ?? null : null;
  const canWatch = !isSeries || selectedVideo !== null;

  function playCandidate(candidate: PlaybackCandidate) {
    if (!details || !meta) return;
    const streamPath = details.selected?.streamPath ?? null;
    const video = meta.videos.find((item) => item.id === streamPath?.id);
    const transportUrl = candidate.streamRequest?.base;
    if (transportUrl) rememberStream(type, id, streamPath?.id ?? id, selectionOf(candidate.stream, transportUrl));
    setPlaybackRequest({
      candidate,
      // Every stream of the title, best first, for the automatic switch when one does not start.
      alternatives: ranked,
      torrentsAvailable,
      stream: candidate.stream,
      streamRequest: candidate.streamRequest,
      metaRequest: details.metaItem?.addon.transportUrl && details.selected ? { base: details.metaItem.addon.transportUrl, path: details.selected.metaPath } : null,
      title: meta.name,
      subtitle: video ? [episodeLabel(video.season, video.episode), video.title].filter(Boolean).join(' — ') : null,
      backdrop: meta.background ?? meta.poster ?? null,
      returnTo: { type, id, videoId },
    });
    navigate({ name: 'player' });
  }

  function play(stream: Stream, group: StreamsGroup) {
    const candidate = ranked.find((item) => item.stream === stream);
    if (candidate) playCandidate(candidate);
    else if (group.addon.transportUrl && details?.selected?.streamPath) {
      playCandidate({
        key: `${group.addon.transportUrl}|manual`,
        addon: group.addon.manifest.name,
        stream,
        streamRequest: { base: group.addon.transportUrl, path: details.selected.streamPath },
        playable: playableInBrowser(stream, torrentsAvailable),
        order: 0,
      });
    }
  }

  const watch = () => {
    setAutoFailure(null);
    setAuto({ videoId, startedAt: Date.now() });
  };
  const watchLabel = selectedVideo
    ? `Assistir T${selectedVideo.season ?? 0} · E${selectedVideo.episode ?? ''}`
    : 'Assistir';

  return (
    <main className="details">
      {(meta.background || meta.poster) && (
        <div className="details__backdrop" aria-hidden="true">
          <img src={meta.background ?? meta.poster!} alt="" />
        </div>
      )}
      <div className="details__body">
        <DetailsTopBar />
        {meta.logo ? <img className="details__logo" src={meta.logo} alt={meta.name} /> : null}
        <h1 className={meta.logo ? 'visually-hidden' : 'details__title'}>{meta.name}</h1>
        <div className="meta-line">
          {links.imdbRating && <span className="imdb">IMDb {links.imdbRating}</span>}
          {[meta.releaseInfo, meta.runtime, type === 'movie' ? 'Filme' : type === 'series' ? 'Série' : null].filter(Boolean).join('  •  ')}
        </div>
        {links.genres.length > 0 && <div className="settings__hint">{links.genres.slice(0, 4).map(genreName).join('  ·  ')}</div>}
        {meta.description && <p className="details__description">{meta.description}</p>}
        <div className="details__actions">
          {canWatch && (
            <button type="button" className="button button--primary focusable" onClick={watch}>
              <PlayIcon /> {watchLabel}
            </button>
          )}
          <LibraryButton meta={meta} />
        </div>
        {links.cast.length > 0 && <p className="settings__hint">Elenco: {links.cast.slice(0, 5).join(', ')}</p>}

        {isSeries && (
          <Episodes
            videos={meta.videos}
            selectedVideoId={details.selected?.streamPath?.id ?? null}
            onSelect={(video) => navigate({ name: 'detail', type, id, videoId: video.id, autoplay: true }, { replace: true })}
          />
        )}

        {resume && !resumeDone && (
          <div className="settings__hint" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', margin: '0.75rem 0' }}>
            <Spinner /> Retomando no último servidor…
          </div>
        )}
        {canWatch && (
          <section aria-label="Fontes" className="details__sources">
            <button type="button" className="pill-button focusable" aria-expanded={showSources} onClick={() => setShowSources((value) => !value)}>
              {showSources ? 'Ocultar fontes' : 'Escolher fonte'}
            </button>
            {showSources && <Streams groups={streamsForThis} ranked={ranked} torrentsAvailable={torrentsAvailable} onPlay={play} episode={selectedVideo} />}
          </section>
        )}

        <SimilarTitles meta={meta} type={type} addons={ctx?.profile.addons ?? null} genres={links.genres} />
      </div>

      {auto && (
        <Modal title="Procurando a melhor fonte…" onClose={() => setAuto(null)}>
          <div className="settings__hint" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <Spinner /> {selectedVideo ? episodeLabel(selectedVideo.season, selectedVideo.episode) ?? meta.name : meta.name}
          </div>
          <div className="state__actions">
            <button type="button" className="button focusable" onClick={() => setAuto(null)}>
              Cancelar
            </button>
          </div>
        </Modal>
      )}

      {autoFailure && (
        <Modal title="Não foi possível reproduzir" onClose={() => setAutoFailure(null)}>
          <p className="settings__hint">{autoFailure}</p>
          <div className="state__actions">
            <button
              type="button"
              className="button button--primary focusable"
              onClick={() => {
                core.loadMetaDetails(type, id, videoId);
                watch();
              }}
            >
              Tentar novamente
            </button>
            {ranked.length > 0 && (
              <button
                type="button"
                className="button focusable"
                onClick={() => {
                  setAutoFailure(null);
                  setShowSources(true);
                }}
              >
                Escolher fonte
              </button>
            )}
            <button type="button" className="button focusable" onClick={() => setAutoFailure(null)}>
              Fechar
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}

function DetailsTopBar() {
  return (
    <div className="top-bar" style={{ padding: 0 }}>
      <button type="button" className="icon-button focusable" aria-label="Voltar" onClick={() => (window.history.length > 1 ? window.history.back() : navigate({ name: 'home' }))}>
        <BackIcon />
      </button>
    </div>
  );
}

function LibraryButton({ meta }: { meta: MetaItem }) {
  const { core } = useCore();
  const preview: MetaItemPreview = useMemo(() => {
    const { id, type, name, poster, background, logo, description, releaseInfo, runtime, released, posterShape, links } = meta;
    return { id, type, name, poster, background, logo, description, releaseInfo, runtime, released, posterShape, links };
  }, [meta]);
  return meta.inLibrary ? (
    <button type="button" className="button focusable" onClick={() => core.removeFromLibrary(meta.id)}>
      <CheckIcon /> Na minha lista
    </button>
  ) : (
    <button type="button" className="button focusable" onClick={() => core.addToLibrary(preview)}>
      <PlusIcon /> Minha lista
    </button>
  );
}

/** "Semelhantes": same type and genres, from an installed catalog (Cinemeta "Popular" when there). */
function SimilarTitles({ meta, type, addons, genres }: { meta: MetaItem; type: string; addons: { manifest: unknown; transportUrl: string }[] | null; genres: string[] }) {
  const [titles, setTitles] = useState<MetaItemPreview[]>([]);
  const genresKey = genres.join('|');
  const requested = useRef<string | null>(null);
  useEffect(() => {
    if (!addons || addons.length === 0 || !genresKey) return;
    const key = `${type}:${meta.id}`;
    if (requested.current === key) return;
    requested.current = key;
    let active = true;
    setTitles([]);
    loadSimilar(addons, type, meta.id, genresKey.split('|')).then((found) => active && setTitles(found));
    return () => {
      active = false;
      requested.current = null;
    };
  }, [addons, genresKey, meta.id, type]);
  if (titles.length === 0) return null;
  return (
    <Shelf title="Semelhantes">
      {titles.map((item) => (
        <Poster key={`${item.type}:${item.id}`} name={item.name} poster={item.poster} shape={item.posterShape} onSelect={() => navigate({ name: 'detail', type: item.type, id: item.id, videoId: null })} />
      ))}
    </Shelf>
  );
}

function Episodes({ videos, selectedVideoId, onSelect }: { videos: Video[]; selectedVideoId: string | null; onSelect: (video: Video) => void }) {
  const seasons = useMemo(() => {
    const values = Array.from(new Set(videos.map((video) => video.season ?? 0)));
    // Specials (season 0) go last, as in the apps.
    return values.sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
  }, [videos]);
  const initialSeason = videos.find((video) => video.id === selectedVideoId)?.season ?? seasons[0] ?? 0;
  const [season, setSeason] = useState(initialSeason);
  const episodes = videos.filter((video) => (video.season ?? 0) === season).sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0));
  return (
    <section aria-label="Episódios">
      <h2 className="section-label">Episódios</h2>
      {seasons.length > 1 && (
        <div className="chips" style={{ padding: '0.2rem 0 0.6rem' }} role="toolbar" aria-label="Temporadas">
          {seasons.map((value) => (
            <button key={value} type="button" className="chip focusable" aria-pressed={value === season} onClick={() => setSeason(value)}>
              {value === 0 ? 'Especiais' : `Temporada ${value}`}
            </button>
          ))}
        </div>
      )}
      <div className="list">
        {episodes.map((video) => (
          <button key={video.id} type="button" className="row-card focusable" aria-current={video.id === selectedVideoId ? 'true' : undefined} onClick={() => onSelect(video)}>
            <span className="row-card__thumb">{video.thumbnail ? <img src={video.thumbnail} alt="" loading="lazy" /> : `E${video.episode ?? ''}`}</span>
            <span className="row-card__text">
              <span className="row-card__title">
                {video.episode !== undefined ? `E${video.episode}. ` : ''}
                {video.title || 'Episódio'}
              </span>
              {video.released && <span className="row-card__detail">{new Date(video.released).toLocaleDateString('pt-BR')}</span>}
            </span>
            {video.watched && <CheckIcon width={18} height={18} aria-label="Assistido" />}
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * Every source, best first, shown as "MW Server N" with its labels (resolution, Portuguese,
 * Multiaudio, Instantâneo…); addon names, file names and release details stay hidden.
 */
function Streams({
  groups,
  ranked,
  torrentsAvailable,
  onPlay,
  episode,
}: {
  groups: StreamsGroup[];
  ranked: PlaybackCandidate[];
  torrentsAvailable: boolean;
  onPlay: (stream: Stream, group: StreamsGroup) => void;
  episode: Video | null;
}) {
  const loading = groups.some((group) => group.content.type === 'Loading');
  const groupOf = (stream: Stream) => groups.find((group) => group.content.type === 'Ready' && group.content.content.includes(stream));
  return (
    <>
      <h2 className="section-label">{episode ? `Fontes · ${episodeLabel(episode.season, episode.episode) ?? episode.title}` : 'Fontes'}</h2>
      {loading && (
        <div className="settings__hint" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', margin: '0.5rem 0' }}>
          <Spinner /> Buscando fontes…
        </div>
      )}
      {!loading && ranked.length === 0 && <EmptyState>Nenhuma fonte encontrada para este título.</EmptyState>}
      <div className="list">
        {ranked.map((candidate) => {
          const { stream } = candidate;
          const kind = streamKind(stream);
          const blocked = kind === 'unsupported' || ((kind === 'torrent' || kind === 'youtube') && !torrentsAvailable);
          const note =
            kind === 'torrent' || kind === 'youtube'
              ? torrentsAvailable
                ? null
                : 'Disponível apenas no app MW Play'
              : kind === 'external'
                ? 'Abre fora do MW Play'
                : kind === 'unsupported'
                  ? 'Formato não suportado no navegador'
                  : null;
          return (
            <button
              key={candidate.key}
              type="button"
              className="row-card focusable"
              disabled={blocked}
              style={blocked ? { opacity: 0.55 } : undefined}
              onClick={() => {
                if (kind === 'external') {
                  const href = stream.externalUrl ?? stream.playerFrameUrl;
                  if (href) window.open(href, '_blank', 'noopener,noreferrer');
                  return;
                }
                const group = groupOf(stream);
                if (group) onPlay(stream, group);
              }}
            >
              <span className="play-dot" aria-hidden="true">
                <PlayIcon width={18} height={18} />
              </span>
              <span className="row-card__text">
                <span className="row-card__title">{candidate.label}</span>
                <StreamBadges stream={stream} />
                {note && <span className="row-card__detail" style={{ color: 'var(--warning)' }}>{note}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

type ResumeState = { kind: 'play'; stream: Stream; group: StreamsGroup } | { kind: 'list' };

/**
 * Watches the streams of the title being resumed and decides once: the remembered source (or, for
 * a new episode, the same server) when it appears; otherwise ('list') the best source is searched.
 */
function useResume(active: boolean, type: string, id: string, videoId: string, groups: StreamsGroup[]): ResumeState | null {
  return useMemo(() => {
    if (!active || groups.length === 0) return null;
    const memory = recallStream(type, id, videoId);
    if (!memory) return { kind: 'list' };
    const candidates = groups.flatMap((group) =>
      group.content.type === 'Ready' && group.addon.transportUrl
        ? group.content.content.map((stream) => ({ stream, group, server: group.addon.transportUrl! }))
        : [],
    );
    const match = pickRemembered(candidates, memory);
    if (match) return { kind: 'play', stream: match.stream, group: match.group };
    const settled = groups.every((group) => group.content.type !== 'Loading');
    return settled ? { kind: 'list' } : null;
  }, [active, groups, id, type, videoId]);
}
