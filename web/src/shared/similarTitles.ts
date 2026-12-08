import type { MetaItemPreview } from '../services/stremio/types';

/**
 * "Semelhantes": titles of the same type sharing the genres of the one opened, taken from an
 * installed addon catalog that can filter by genre (Cinemeta's "Popular" when installed), through
 * the standard addon route `/catalog/{type}/{id}/genre={genre}.json` (SimilarTitles.kt). No other
 * service is used.
 */

export interface CatalogSource {
  transportUrl: string;
  addonId: string;
  catalogId: string;
  type: string;
  /** Genres the catalog accepts; empty means any. */
  genreOptions: string[];
  supportsGenre: boolean;
  /** Another extra (search…) is mandatory, so a genre alone is not enough. */
  needsOtherExtra: boolean;
}

const CINEMETA = 'com.linvo.cinemeta';

interface ManifestCatalog {
  id?: string;
  type?: string;
  extra?: { name?: string; isRequired?: boolean; options?: string[] }[];
  extraSupported?: string[];
  extraRequired?: string[];
}

/** Genre-filterable catalogs of the installed addons (the manifests the core keeps in ctx). */
export function catalogSources(addons: { manifest: unknown; transportUrl: string }[]): CatalogSource[] {
  return addons.flatMap((addon) => {
    const manifest = addon.manifest as { id?: string; catalogs?: ManifestCatalog[] };
    return (manifest.catalogs ?? []).flatMap((catalog) => {
      if (!catalog.id || !catalog.type) return [];
      const extra = catalog.extra ?? [];
      const genre = extra.find((item) => item.name === 'genre');
      const supportsGenre = Boolean(genre) || (catalog.extraSupported ?? []).includes('genre');
      const required = [...extra.filter((item) => item.isRequired).map((item) => item.name ?? ''), ...(catalog.extraRequired ?? [])];
      return [
        {
          transportUrl: addon.transportUrl,
          addonId: manifest.id ?? '',
          catalogId: catalog.id,
          type: catalog.type,
          genreOptions: genre?.options ?? [],
          supportsGenre,
          needsOtherExtra: required.some((name) => name !== 'genre'),
        },
      ];
    });
  });
}

/** The catalog to ask: Cinemeta's "top" first, then any other one filtering by genre. */
export function pickCatalog(sources: CatalogSource[], type: string): CatalogSource | null {
  const usable = sources.filter((source) => source.type === type && source.supportsGenre && !source.needsOtherExtra && source.transportUrl.startsWith('http'));
  return (
    usable.find((source) => source.addonId === CINEMETA && source.catalogId === 'top') ??
    usable.find((source) => source.addonId === CINEMETA) ??
    usable[0] ??
    null
  );
}

/** Up to two genre pages: the title's main genres the catalog knows. */
export function similarEndpoints(source: CatalogSource, genres: string[]): string[] {
  const base = source.transportUrl.split('?')[0].replace(/\/manifest\.json$/, '');
  const known = (genre: string) => source.genreOptions.find((option) => option.toLowerCase() === genre.toLowerCase());
  const picked = genres
    .filter((genre) => source.genreOptions.length === 0 || known(genre) !== undefined)
    .map((genre) => known(genre) ?? genre);
  return Array.from(new Set(picked))
    .slice(0, 2)
    .map((genre) => `${base}/catalog/${source.type}/${source.catalogId}/genre=${encodeURIComponent(genre)}.json`);
}

/** Titles found in more genre pages first, then in the order met (main genre first); never the title itself. */
export function mergeSimilar(pages: MetaItemPreview[][], excludeId: string, limit = 20): MetaItemPreview[] {
  const seen = new Map<string, { item: MetaItemPreview; count: number; order: number }>();
  let order = 0;
  for (const page of pages) {
    for (const item of page) {
      if (!item.id || item.id === excludeId) continue;
      const previous = seen.get(item.id);
      if (previous) previous.count += 1;
      else seen.set(item.id, { item, count: 1, order: order++ });
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .map((entry) => entry.item)
    .slice(0, limit);
}

const cache = new Map<string, MetaItemPreview[]>();

/** Fetches "Semelhantes" for a title; empty when no installed catalog fits or the addon fails. */
export async function loadSimilar(
  addons: { manifest: unknown; transportUrl: string }[],
  type: string,
  id: string,
  genres: string[],
  fetcher: typeof fetch = fetch,
): Promise<MetaItemPreview[]> {
  const key = `${type}:${id}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const source = pickCatalog(catalogSources(addons), type);
  if (!source || genres.length === 0) return [];
  const pages = await Promise.all(
    similarEndpoints(source, genres).map(async (url) => {
      try {
        const response = await fetcher(url);
        if (!response.ok) return [];
        const body = (await response.json()) as { metas?: MetaItemPreview[] };
        return (body.metas ?? []).filter((item) => item && item.id && item.name).map((item) => ({ ...item, type: item.type ?? type }));
      } catch {
        return [];
      }
    }),
  );
  const titles = mergeSimilar(pages, id);
  cache.set(key, titles);
  return titles;
}
