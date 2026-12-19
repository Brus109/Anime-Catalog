import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import LibraryCard from '../components/library/LibraryCard';
import LibraryHeader from '../components/library/LibraryHeader';
import LibrarySkeleton from '../components/library/LibrarySkeleton';
import LibraryStats from '../components/library/LibraryStats';
import LibraryTabs, { LibraryCategory } from '../components/library/LibraryTabs';
import ScrollReveal from '../components/ScrollReveal';
import { useLibrary } from '../hooks/useLibrary';
import { LibraryEntry, LibraryStatus } from '../types/library';
import { libraryStatusLabel } from '../utils/libraryStatusLabels';
import { filterAndSortLibraryEntries, LibraryFavoriteFilter, LibraryRatingFilter, LibrarySort, LibraryTypeFilter } from '../utils/libraryFiltering';
import '../styles/Library.css';

type LibraryView = 'grid' | 'list';
const VIEW_STORAGE_KEY = 'animerep.library.view';

function initialView(): LibraryView {
    try {
        return localStorage.getItem(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
        return 'grid';
    }
}

function emptyTitle(category: LibraryCategory) {
    if (category !== 'all') {
        const labels: Record<LibraryCategory, string> = {
            all: '', anime: 'anime', manga: 'manga', manhwa: 'manhwa', manhua: 'manhua', novel: 'novelas', pending: 'obras por verificar'
        };
        return `Todavía no hay ${labels[category]} en esta sección.`;
    }
    return 'Tu próxima historia empieza aquí.';
}

function EmptyLibrary({ category, isPreview }: { category: LibraryCategory; isPreview: boolean }) {
    return (
        <section className="library-empty-state" aria-live="polite">
            <span className="library-empty-orbit" aria-hidden="true">✳</span>
            <p className="library-empty-kicker">{category === 'all' ? 'Aún no hay títulos' : 'Sección vacía'}</p>
            <h2>{emptyTitle(category)}</h2>
            <p>{isPreview
                ? 'Esta vista de demostración está vacía. Inicia el modo fixture para ver ejemplos de formatos y estados.'
                    : category === 'all'
                    ? 'Guarda obras desde sus detalles y aparecerán aquí.'
                        : 'Esta categoría describe un formato de contenido; su disponibilidad depende de la fuente activa.'}</p>
            {isPreview ? <Link className="library-empty-link" to="/search">Explorar el catálogo <span aria-hidden="true">↗</span></Link> : null}
        </section>
    );
}

function LibraryFilters({
    entries, query, onQueryChange, type, onTypeChange, format, onFormatChange, status, onStatusChange,
    favorite, onFavoriteChange, rating, onRatingChange, sort, onSortChange, onReset, hasActiveFilters
}: {
    entries: LibraryEntry[];
    query: string;
    onQueryChange: (value: string) => void;
    type: LibraryTypeFilter;
    onTypeChange: (value: LibraryTypeFilter) => void;
    format: string;
    onFormatChange: (value: string) => void;
    status: LibraryStatus | 'all';
    onStatusChange: (value: LibraryStatus | 'all') => void;
    favorite: LibraryFavoriteFilter;
    onFavoriteChange: (value: LibraryFavoriteFilter) => void;
    rating: LibraryRatingFilter;
    onRatingChange: (value: LibraryRatingFilter) => void;
    sort: LibrarySort;
    onSortChange: (value: LibrarySort) => void;
    onReset: () => void;
    hasActiveFilters: boolean;
}) {
    const formats = Array.from(new Set(entries.map((entry) => entry.format).filter((value): value is string => Boolean(value))))
        .sort((a, b) => a.localeCompare(b, 'es'));
    return (
        <div className="library-filter-panel" aria-label="Buscar, filtrar y ordenar biblioteca">
            <label className="library-filter-field library-search-field">
                Buscar en tu biblioteca
                <input type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Título de una obra" />
                {query ? <button type="button" className="library-clear-search" aria-label="Limpiar búsqueda" onClick={() => onQueryChange('')}>×</button> : null}
            </label>
            <label className="library-filter-field">Tipo
                <select value={type} onChange={(event) => onTypeChange(event.target.value as LibraryTypeFilter)}>
                    <option value="all">Todos</option><option value="ANIME">Anime</option><option value="MANGA">Manga</option><option value="UNKNOWN">Por verificar</option>
                </select>
            </label>
            <label className="library-filter-field">Formato
                <select value={format} onChange={(event) => onFormatChange(event.target.value)}>
                    <option value="">Todos</option>{formats.map((item) => <option key={item} value={item}>{item.replace(/_/g, ' ')}</option>)}
                </select>
            </label>
            <label className="library-filter-field">Seguimiento
                <select value={status} onChange={(event) => onStatusChange(event.target.value as LibraryStatus | 'all')}>
                    <option value="all">Todos</option>{(['want_to_watch', 'watching', 'watched', 'dropped'] as LibraryStatus[]).map((value) => <option key={value} value={value}>{libraryStatusLabel(value)}</option>)}
                </select>
            </label>
            <label className="library-filter-field">Favoritos
                <select value={favorite} onChange={(event) => onFavoriteChange(event.target.value as LibraryFavoriteFilter)}>
                    <option value="all">Todos</option><option value="favorites">Solo favoritos</option><option value="not-favorites">Sin favorito</option>
                </select>
            </label>
            <label className="library-filter-field">Puntuación
                <select value={rating} onChange={(event) => onRatingChange(event.target.value as LibraryRatingFilter)}>
                    <option value="all">Todas</option><option value="rated">Obras valoradas</option><option value="unrated">Obras sin valorar</option>
                </select>
            </label>
            <label className="library-filter-field">Ordenar
                <select value={sort} onChange={(event) => onSortChange(event.target.value as LibrarySort)}>
                    <option value="recent">Añadidos recientemente</option><option value="oldest">Añadidos anteriormente</option>
                    <option value="updated">Última actualización</option><option value="title-asc">Título A–Z</option><option value="title-desc">Título Z–A</option>
                    <option value="score-asc">Puntuación ascendente</option><option value="score-desc">Puntuación descendente</option>
                </select>
            </label>
            <button className="library-reset-filters" type="button" disabled={!hasActiveFilters} onClick={onReset}>Restablecer</button>
        </div>
    );
}

function LibraryError({ kind, onRetry }: { kind: string; onRetry: () => void }) {
    const requiresSignIn = kind === 'unauthenticated';
    const heading = kind === 'disabled'
        ? 'La nueva biblioteca todavía no está habilitada.'
        : kind === 'schema'
            ? 'La biblioteca no está lista en este servidor.'
            : kind === 'forbidden'
                ? 'No tienes acceso a esta biblioteca.'
                : requiresSignIn
                    ? 'Inicia sesión para ver tu biblioteca.'
                    : 'No pudimos cargar tu biblioteca.';
    const description = kind === 'disabled'
        ? 'El backend aún no tiene activada la API unificada. No se cambió automáticamente al modo anterior.'
        : kind === 'schema'
            ? 'El servidor necesita completar las migraciones antes de ofrecer esta vista.'
            : requiresSignIn
                ? 'Tus títulos están vinculados a tu cuenta.'
                : 'Inténtalo de nuevo en unos momentos.';

    return (
        <section className="library-state-card" role="alert">
            <span className="library-state-symbol" aria-hidden="true">!</span>
            <p className="library-empty-kicker">Mi biblioteca</p>
            <h1>{heading}</h1>
            <p>{description}</p>
            <div className="library-state-actions">
                {requiresSignIn
                    ? <Link className="library-primary-link" to="/auth/signin">Iniciar sesión</Link>
                    : kind === 'network' || kind === 'unexpected'
                        ? <button className="library-primary-link" type="button" onClick={onRetry}>Reintentar</button>
                        : <Link className="library-primary-link" to="/">Ir al inicio</Link>}
                {requiresSignIn ? null : <Link className="library-secondary-link" to="/search">Explorar el catálogo</Link>}
            </div>
        </section>
    );
}

function Library() {
    const { entries, isLoading, error, actionError, busyEntryIds = new Set<string>(), apiMode, previewMode, updateStatus, setFavorite, updateProgress, updateRating, removeEntry, resetDemo, retry } = useLibrary();
    const [category, setCategory] = useState<LibraryCategory>('all');
    const [view, setView] = useState<LibraryView>(initialView);
    const [query, setQuery] = useState('');
    const [type, setType] = useState<LibraryTypeFilter>('all');
    const [format, setFormat] = useState('');
    const [status, setStatus] = useState<LibraryStatus | 'all'>('all');
    const [favorite, setFavoriteFilter] = useState<LibraryFavoriteFilter>('all');
    const [rating, setRatingFilter] = useState<LibraryRatingFilter>('all');
    const [sort, setSort] = useState<LibrarySort>('recent');
    const filteredEntries = useMemo(() => filterAndSortLibraryEntries(entries, { category, query, type, format, status, favorite, rating, sort }),
        [entries, category, query, type, format, status, favorite, rating, sort]);
    const legacyActionsEnabled = !previewMode && apiMode === 'legacy';
    const interactiveActionsEnabled = Boolean(previewMode) || apiMode === 'unified';
    const hasActiveFilters = category !== 'all' || Boolean(query.trim()) || type !== 'all' || Boolean(format) || status !== 'all' || favorite !== 'all' || rating !== 'all' || sort !== 'recent';
    const resetFilters = () => { setCategory('all'); setQuery(''); setType('all'); setFormat(''); setStatus('all'); setFavoriteFilter('all'); setRatingFilter('all'); setSort('recent'); };

    useEffect(() => {
        try {
            localStorage.setItem(VIEW_STORAGE_KEY, view);
        } catch {
            // The view remains usable when local storage is unavailable.
        }
    }, [view]);

    if (isLoading) return <LibrarySkeleton />;
    if (error) return <main className="library-page"><div className="library-shell"><LibraryError kind={error.kind} onRetry={retry} /></div></main>;

    const previewLabel = previewMode ? 'Muestra local · datos de demostración' : apiMode === 'unified' ? 'Biblioteca unificada' : 'Biblioteca anime clásica';
    const isDemo = Boolean(previewMode);

    return (
        <main className="library-page">
            <div className="library-shell">
                {isDemo ? (
                    <div className="library-preview-banner" role="status">
                        <span className="library-preview-dot" />
                        <div><strong>Vista de desarrollo</strong><span>Todos los títulos son datos de muestra; no se consultó ni modificó ninguna base de datos.</span></div>
                        <button type="button" onClick={resetDemo}>Restablecer muestra</button>
                    </div>
                ) : null}
                <ScrollReveal as="div" className="library-main-reveal">
                    <LibraryHeader entries={entries} sourceLabel={previewLabel} />
                    <LibraryStats entries={entries} />

                    <div className="library-controls-row">
                        <LibraryTabs value={category} entries={entries} onChange={setCategory} />
                        <div className="library-view-toggle" role="group" aria-label="Diseño de la biblioteca">
                            <button type="button" aria-label="Vista de cuadrícula" aria-pressed={view === 'grid'} onClick={() => setView('grid')}>
                                <span className="view-grid-icon" aria-hidden="true"><i /><i /><i /><i /></span>
                            </button>
                            <button type="button" aria-label="Vista de lista" aria-pressed={view === 'list'} onClick={() => setView('list')}>
                                <span className="view-list-icon" aria-hidden="true"><i /><i /><i /></span>
                            </button>
                        </div>
                    </div>

                    <LibraryFilters
                        entries={entries} query={query} onQueryChange={setQuery} type={type} onTypeChange={setType}
                        format={format} onFormatChange={setFormat} status={status} onStatusChange={setStatus}
                        favorite={favorite} onFavoriteChange={setFavoriteFilter} rating={rating} onRatingChange={setRatingFilter} sort={sort} onSortChange={setSort}
                        onReset={resetFilters} hasActiveFilters={hasActiveFilters}
                    />

                    <p className="library-capability-note">Manga, manhwa, manhua y novela son formatos de lectura; la disponibilidad depende de la fuente activa.</p>

                    {filteredEntries.length ? (
                        <>
                        {actionError ? <div className="library-action-error" role="alert"><span>{actionError.message}</span>{actionError.kind === 'unauthenticated'
                            ? <Link to="/auth/signin">Iniciar sesión de nuevo</Link>
                            : !previewMode && actionError.kind !== 'network' ? <button type="button" onClick={retry}>Actualizar biblioteca</button> : null}</div> : null}
                        <p className="library-result-count" aria-live="polite">{filteredEntries.length} {filteredEntries.length === 1 ? 'obra' : 'obras'} · {entries.length} en tu biblioteca</p>
                        <section
                            className={`library-collection library-collection-${view}`}
                            id="library-content"
                            role="tabpanel"
                            aria-labelledby={`library-tab-${category}`}
                            aria-live="polite"
                            key={`${category}-${view}`}
                        >
                            {filteredEntries.map((entry, index) => (
                                <LibraryCard
                                    key={entry.id}
                                    entry={entry}
                                    index={index}
                                    view={view}
                                    isBusy={busyEntryIds.has(entry.id)}
                                    onStatusChange={(legacyActionsEnabled && entry.source === 'legacy') || (interactiveActionsEnabled && entry.source !== 'legacy')
                                        ? (item, nextStatus) => updateStatus(item, nextStatus).then(() => undefined)
                                        : undefined}
                                    onFavoriteChange={interactiveActionsEnabled && entry.source !== 'legacy'
                                        ? (item, nextFavorite) => setFavorite(item, nextFavorite).then(() => undefined)
                                        : undefined}
                                    onProgressChange={interactiveActionsEnabled && entry.source !== 'legacy'
                                        && entry.resolutionStatus === 'resolved' && (entry.type === 'ANIME' || entry.type === 'MANGA')
                                        ? (item, progressCount, volumesRead) => updateProgress(item, progressCount, volumesRead).then(() => undefined)
                                        : undefined}
                                    onRatingChange={interactiveActionsEnabled && entry.source !== 'legacy'
                                        && entry.resolutionStatus === 'resolved' && Boolean(entry.workId)
                                        ? (item, score) => updateRating(item, score).then(() => undefined)
                                        : undefined}
                                    onRemove={(legacyActionsEnabled && entry.source === 'legacy') || (interactiveActionsEnabled && entry.source !== 'legacy')
                                        ? (item) => removeEntry(item).then(() => undefined)
                                        : undefined}
                                />
                            ))}
                        </section>
                        </>
                    ) : (
                        <>
                        {actionError ? <div className="library-action-error" role="alert"><span>{actionError.message}</span>{actionError.kind === 'unauthenticated' ? <Link to="/auth/signin">Iniciar sesión de nuevo</Link> : null}</div> : null}
                        {query.trim() || type !== 'all' || format || status !== 'all' || favorite !== 'all' || rating !== 'all' || sort !== 'recent' ? (
                            <section className="library-empty-state" aria-live="polite">
                                <p className="library-empty-kicker">Sin coincidencias</p>
                                <h2>No encontramos obras con esos filtros.</h2>
                                <p>Prueba con otro título o restablece los filtros de tu biblioteca.</p>
                                <button className="library-primary-link" type="button" onClick={resetFilters}>Restablecer filtros</button>
                            </section>
                        ) : <EmptyLibrary category={category} isPreview={isDemo && previewMode === 'empty'} />}
                        </>
                    )}
                </ScrollReveal>
            </div>
        </main>
    );
}

export default Library;
