import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Poster, typeLabel } from '../../components/Poster';
import { EmptyState, LoadingState, Spinner } from '../../components/States';
import { useCore, useCoreState } from '../../services/stremio/CoreProvider';
import type { LibraryItem, LibrarySort } from '../../services/stremio/types';
import { clearWholeLibrary, previewOf, removedMessage } from '../../shared/libraryManagement';
import { openDetails } from '../home/HomePage';

const SORT_LABELS: Record<LibrarySort, string> = {
  lastwatched: 'Assistidos recentemente',
  name: 'Nome (A–Z)',
  namereverse: 'Nome (Z–A)',
  timeswatched: 'Mais assistidos',
  watched: 'Assistidos',
  notwatched: 'Não assistidos',
};

/** How long "Desfazer" stays offered. */
const UNDO_MS = 10_000;

/**
 * The user's Stremio library (synced by the core with the account), with type and sort filters.
 * "Gerenciar" turns a poster click into "remove this title"; "Limpar biblioteca" removes every
 * title. Both ask first and offer "Desfazer" for a few seconds. Only library entries are touched.
 */
export function LibraryPage() {
  const { core } = useCore();
  const library = useCoreState('library');
  const requested = useRef(false);
  const [managing, setManaging] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<LibraryItem | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [undo, setUndo] = useState<{ items: LibraryItem[]; message: string } | null>(null);
  const undoTimer = useRef<number>();

  useEffect(() => {
    if (!library || requested.current) return;
    requested.current = true;
    if (!library.selected) core.loadLibrary(null);
  }, [core, library]);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  const selectedType = library?.selected?.request.type ?? null;
  const selectedSort = library?.selected?.request.sort ?? 'lastwatched';
  const hasItems = (library?.catalog.length ?? 0) > 0;

  useEffect(() => {
    if (!hasItems && !clearing) setManaging(false);
  }, [hasItems, clearing]);

  const offerUndo = (items: LibraryItem[], message: string) => {
    window.clearTimeout(undoTimer.current);
    setUndo({ items, message });
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_MS);
  };

  const removeOne = (item: LibraryItem) => {
    setPendingRemoval(null);
    core.removeFromLibrary(item._id);
    offerUndo([item], removedMessage(1, item.name));
  };

  const clearAll = async () => {
    setConfirmClear(false);
    setManaging(false);
    setClearing(true);
    try {
      const removed = await clearWholeLibrary(core, { type: selectedType, sort: selectedSort });
      if (removed.length > 0) offerUndo(removed, removedMessage(removed.length));
    } finally {
      setClearing(false);
    }
  };

  const undoRemoval = () => {
    if (!undo) return;
    window.clearTimeout(undoTimer.current);
    undo.items.forEach((item) => core.addToLibrary(previewOf(item)));
    setUndo(null);
  };

  return (
    <main className="page">
      <h1 className="page-title">Biblioteca</h1>
      {library && (
        <div className="chips" role="toolbar" aria-label="Filtros da biblioteca">
          {library.selectable.types.map((type) => (
            <button
              key={type.type ?? 'all'}
              type="button"
              className="chip focusable"
              aria-pressed={type.selected}
              onClick={() => core.loadLibrary(type.type, selectedSort)}
            >
              {type.type ? typeLabel(type.type) : 'Todos'}
            </button>
          ))}
          <select
            className="select focusable"
            aria-label="Ordenar"
            value={selectedSort}
            onChange={(event) => core.loadLibrary(selectedType, event.target.value as LibrarySort)}
          >
            {library.selectable.sorts.map(({ sort }) => (
              <option key={sort} value={sort}>
                {SORT_LABELS[sort] ?? sort}
              </option>
            ))}
          </select>
        </div>
      )}
      {library && (hasItems || undo || clearing) && (
        <div className="library-actions">
          <div className="chips" role="toolbar" aria-label="Gerenciar biblioteca">
            {hasItems && (
              <>
                <button type="button" className="chip focusable" aria-pressed={managing} disabled={clearing} onClick={() => setManaging((value) => !value)}>
                  {managing ? 'Concluir' : 'Gerenciar'}
                </button>
                <button type="button" className="chip focusable" disabled={clearing} onClick={() => setConfirmClear(true)}>
                  Limpar biblioteca
                </button>
              </>
            )}
            {clearing && (
              <span className="library-actions__busy">
                <Spinner label="Limpando" /> Limpando…
              </span>
            )}
            {undo && (
              <button type="button" className="chip focusable" aria-pressed="true" onClick={undoRemoval}>
                Desfazer
              </button>
            )}
          </div>
          {undo ? (
            <p className="library-actions__note" role="status">
              {undo.message}
            </p>
          ) : managing ? (
            <p className="library-actions__note library-actions__note--warning">Escolha um título para removê-lo da biblioteca.</p>
          ) : null}
        </div>
      )}
      {!library && <LoadingState />}
      {library && library.catalog.length === 0 && !clearing && <EmptyState>Adicione filmes e séries pela tela de detalhes para montar sua biblioteca.</EmptyState>}
      <div className={managing ? 'poster-grid poster-grid--managing' : 'poster-grid'}>
        {library?.catalog.map((item) => (
          <Poster
            key={item._id}
            name={item.name}
            poster={item.poster}
            progress={item.progress}
            onSelect={() => (managing ? setPendingRemoval(item) : openDetails({ type: item.type, id: item._id }))}
          />
        ))}
      </div>
      {library?.selectable.nextPage && (
        <div style={{ padding: '0 var(--gutter)' }}>
          <button type="button" className="button focusable" onClick={() => core.loadLibraryNextPage()}>
            Carregar mais
          </button>
        </div>
      )}

      {pendingRemoval && (
        <ConfirmDialog
          title="Remover da biblioteca?"
          message={`"${pendingRemoval.name}" sai da sua biblioteca. Nada mais é apagado.`}
          confirmLabel="Remover"
          onConfirm={() => removeOne(pendingRemoval)}
          onCancel={() => setPendingRemoval(null)}
        />
      )}
      {confirmClear && (
        <ConfirmDialog
          title="Limpar biblioteca?"
          message="Todos os títulos salvos na biblioteca serão removidos. Addons, configurações, conta e cache não são afetados. Você poderá desfazer por alguns segundos."
          confirmLabel="Limpar tudo"
          onConfirm={clearAll}
          onCancel={() => setConfirmClear(false)}
        />
      )}
    </main>
  );
}

/** "Cancelar" comes first: a click by accident removes nothing. */
function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }: { title: string; message: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="library-actions__note">{message}</p>
      <div className="library-actions__buttons">
        <button type="button" className="button focusable" onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className="button button--danger focusable" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
