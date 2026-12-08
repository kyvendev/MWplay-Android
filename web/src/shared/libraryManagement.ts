import type { StremioCore } from '../services/stremio/core';
import type { LibraryItem, LibrarySort, MetaItemPreview } from '../services/stremio/types';

/**
 * Library management, as in the apps: remove one title, or every title ("Limpar biblioteca"),
 * with a short "Desfazer". Only library entries are touched: addons, settings, account and
 * caches stay as they are.
 */

/** What "Desfazer" adds back (the core keeps the removed entry's progress and restores it). */
export function previewOf(item: LibraryItem): MetaItemPreview {
  return { id: item._id, type: item.type, name: item.name, poster: item.poster ?? null, posterShape: item.posterShape ?? 'poster' };
}

/** Resolves on the next library update from the core, or after `timeoutMs`. */
function nextLibraryUpdate(core: StremioCore, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(done, timeoutMs);
    const unsubscribe = core.onEvent((event) => {
      if (event.name === 'NewState' && event.args.includes('library')) done();
    });
    function done() {
      window.clearTimeout(timer);
      unsubscribe();
      resolve();
    }
  });
}

/**
 * Removes every title of the library, whatever filter is shown: the unfiltered list is loaded
 * and emptied page by page (removed titles leave it, so the next page follows). Returns what was
 * removed, for "Desfazer"; the filter that was shown is loaded again at the end.
 */
export async function clearWholeLibrary(core: StremioCore, restore: { type: string | null; sort: LibrarySort } | null): Promise<LibraryItem[]> {
  const removed = new Map<string, LibraryItem>();
  try {
    const loaded = nextLibraryUpdate(core, 4_000);
    await core.loadLibrary(null, 'lastwatched');
    await loaded;
    for (let pass = 0; pass < 200; pass++) {
      const library = await core.getState('library');
      if (library.selected?.request.type !== null && library.selected?.request.type !== undefined) break;
      const page = library.catalog.filter((item) => !removed.has(item._id));
      if (page.length === 0) break;
      const updated = nextLibraryUpdate(core, 4_000);
      for (const item of page) {
        removed.set(item._id, item);
        await core.removeFromLibrary(item._id);
      }
      await updated;
    }
  } finally {
    if (restore) await core.loadLibrary(restore.type, restore.sort);
  }
  return [...removed.values()];
}

export function removedMessage(count: number, single?: string): string {
  if (single) return `"${single}" removido da biblioteca`;
  return `Biblioteca limpa: ${count} ${count === 1 ? 'título removido' : 'títulos removidos'}`;
}
