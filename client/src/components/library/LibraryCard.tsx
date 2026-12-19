import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ScrollReveal from '../ScrollReveal';
import { LibraryEntry, LibraryStatus, LIBRARY_STATUSES } from '../../types/library';
import { libraryDetailPath } from '../../services/libraryApi';
import { prepareAnimeCoverTransition } from '../../utils/animeTransitions';
import { prepareWorkCoverTransition } from '../../utils/workTransitions';
import { libraryStatusContext, libraryStatusLabel } from '../../utils/libraryStatusLabels';
import { workFormatLabel } from '../../utils/workFormatLabels';
import LibraryProgressControls from './LibraryProgressControls';
import PersonalRatingControl from './PersonalRatingControl';

function LibraryCard({
    entry,
    index,
    view,
    onStatusChange,
    onFavoriteChange,
    onProgressChange,
    onRatingChange,
    onRemove,
    isBusy = false
}: {
    entry: LibraryEntry;
    index: number;
    view: 'grid' | 'list';
    onStatusChange?: (entry: LibraryEntry, status: LibraryStatus) => Promise<void>;
    onFavoriteChange?: (entry: LibraryEntry, favorite: boolean) => Promise<void>;
    onProgressChange?: (entry: LibraryEntry, progressCount?: number, volumesRead?: number | null) => Promise<void>;
    onRatingChange?: (entry: LibraryEntry, personalScore: number | null) => Promise<void>;
    onRemove?: (entry: LibraryEntry) => Promise<void>;
    isBusy?: boolean;
}) {
    const [imageFailed, setImageFailed] = useState(false);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const removeTriggerRef = useRef<HTMLButtonElement>(null);
    const cancelRemoveRef = useRef<HTMLButtonElement>(null);
    const href = libraryDetailPath(entry);
    const typeLabel = entry.type === 'ANIME' ? 'Anime' : entry.type === 'MANGA' ? 'Manga' : 'Obra';
    const formatLabel = workFormatLabel(entry.format);
    const fallbackMark = entry.type === 'ANIME' ? 'A' : entry.type === 'MANGA' ? 'M' : '?';
    const statusContext = libraryStatusContext(entry.type);

    useEffect(() => {
        if (confirmRemove) cancelRemoveRef.current?.focus();
    }, [confirmRemove]);

    return (
        <ScrollReveal
            as="div"
            className={`library-card-reveal library-card-reveal-${view}`}
            delay={Math.min(index, 8) * 35}
            style={{ '--library-index': index } as React.CSSProperties}
        >
            <article className={`library-card library-card-${view}`}>
                {href ? (
                    <Link
                        to={href}
                        className="library-card-cover-link"
                        viewTransition
                        aria-label={`Abrir detalles de ${entry.title}`}
                        onClick={(event) => {
                            const external = entry.externalIds.find((candidate) => candidate.contentType === entry.type);
                            const image = event.currentTarget.querySelector('img');
                            if (!external) return;
                            if (entry.type === 'ANIME' && external.provider === 'anilist') {
                                const id = Number(external.value);
                                if (Number.isSafeInteger(id)) prepareAnimeCoverTransition(image, id);
                            } else {
                                prepareWorkCoverTransition(image, external.provider, external.contentType, external.value);
                            }
                        }}
                    >
                        {entry.image && !imageFailed
                            ? <img className="library-card-cover" src={entry.image} alt={`Portada de ${entry.title}`} loading="lazy" onError={() => setImageFailed(true)} />
                            : <span className="library-card-cover-fallback" aria-label="Portada no disponible"><b>{fallbackMark}</b><small>Portada no disponible</small></span>}
                    </Link>
                ) : (
                    <div className="library-card-cover-link is-unlinked" aria-label="Detalles no disponibles hasta verificar la identidad">
                        {entry.image && !imageFailed
                            ? <img className="library-card-cover" src={entry.image} alt={`Portada de ${entry.title}`} loading="lazy" onError={() => setImageFailed(true)} />
                            : <span className="library-card-cover-fallback" aria-label="Portada no disponible"><b>{fallbackMark}</b><small>Portada no disponible</small></span>}
                    </div>
                )}

                <div className="library-card-body">
                    <div className="library-card-tags">
                        <span className="library-type-tag">{typeLabel}</span>
                        {formatLabel ? <span className="library-format-tag">{formatLabel}</span> : null}
                    </div>
                    <h2 title={entry.title}>
                        {href ? <Link to={href} viewTransition>{entry.title}</Link> : entry.title}
                    </h2>
                    {entry.resolutionStatus === 'pending_resolution' ? (
                        <p className="library-pending-note"><span aria-hidden="true">◌</span> Identidad pendiente de verificar</p>
                    ) : null}
                    {onStatusChange ? (
                        <label className="library-entry-status">
                            <span className="sr-only">Estado de {entry.title}</span>
                            <select
                                value={entry.status}
                                disabled={isBusy}
                                onChange={(event) => { void onStatusChange(entry, event.target.value as LibraryStatus).catch(() => undefined); }}
                            >
                                {LIBRARY_STATUSES.map((status) => <option key={status} value={status}>{libraryStatusLabel(status, statusContext)}</option>)}
                            </select>
                        </label>
                    ) : null}
                    {onProgressChange ? (
                        <LibraryProgressControls
                            title={entry.title}
                            type={entry.type}
                            progressCount={entry.progressCount ?? 0}
                            volumesRead={entry.volumesRead ?? null}
                            total={entry.totalCount}
                            totalVolumes={entry.totalVolumes}
                            disabled={isBusy}
                            onSave={(progressCount, volumesRead) => onProgressChange(entry, progressCount, volumesRead)}
                        />
                    ) : null}
                    {onFavoriteChange || onRatingChange || onRemove ? (
                        <div className="library-entry-actions">
                            {onFavoriteChange ? (
                                <button
                                    className={`library-favorite-button${entry.favorite ? ' is-favorite' : ''}`}
                                    type="button"
                                    disabled={isBusy}
                                    aria-pressed={entry.favorite}
                                    aria-label={entry.favorite ? `Quitar ${entry.title} de favoritos` : `Marcar ${entry.title} como favorito`}
                                    onClick={() => { void onFavoriteChange(entry, !entry.favorite).catch(() => undefined); }}
                                >
                                    <span aria-hidden="true">{entry.favorite ? '★' : '☆'}</span>
                                    <span className="sr-only">{entry.favorite ? 'En favoritos' : 'Añadir a favoritos'}</span>
                                </button>
                            ) : null}
                            {onRatingChange ? <PersonalRatingControl title={entry.title} value={entry.personalScore}
                                disabled={isBusy} onChange={(score) => onRatingChange(entry, score)} /> : null}
                            {onRemove ? <button ref={removeTriggerRef} className="library-remove-button" type="button" disabled={isBusy} onClick={() => setConfirmRemove(true)}>Quitar</button> : null}
                        </div>
                    ) : null}
                    {confirmRemove && onRemove ? (
                        <div className="library-remove-confirm" role="alertdialog" aria-modal="false" aria-labelledby={`remove-title-${entry.id}`} aria-describedby={`remove-description-${entry.id}`} onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                                setConfirmRemove(false);
                                removeTriggerRef.current?.focus();
                            }
                        }}>
                            <strong id={`remove-title-${entry.id}`}>¿Quitar esta obra?</strong>
                            <p id={`remove-description-${entry.id}`}>Se eliminará <span>{entry.title}</span> de tu biblioteca personal.</p>
                            <div>
                                <button ref={cancelRemoveRef} type="button" disabled={isBusy} onClick={() => {
                                    setConfirmRemove(false);
                                    removeTriggerRef.current?.focus();
                                }}>Cancelar</button>
                                <button type="button" disabled={isBusy} onClick={() => {
                                    void onRemove(entry).then(() => setConfirmRemove(false)).catch(() => undefined);
                                }}>{isBusy ? 'Quitando…' : 'Sí, quitar'}</button>
                            </div>
                        </div>
                    ) : null}
                </div>
            </article>
        </ScrollReveal>
    );
}

export default LibraryCard;
