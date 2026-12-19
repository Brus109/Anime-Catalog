import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ExternalId, Work } from '../types/work';
import { LIBRARY_STATUSES, LibraryStatus } from '../types/library';
import { useLibrary } from '../hooks/useLibrary';
import { isLibraryProviderAllowed } from '../services/libraryProviderPolicy';
import { libraryStatusContext, libraryStatusLabel } from '../utils/libraryStatusLabels';
import LibraryProgressControls from './library/LibraryProgressControls';
import PersonalRatingControl from './library/PersonalRatingControl';
import '../styles/WorkLibraryActions.css';

const INITIAL_STATUS: LibraryStatus = 'want_to_watch';

function identityLabel(id?: ExternalId) {
    if (!id) return 'No se proporcionó una identidad verificable para esta obra.';
    return 'La fuente de esta obra no está habilitada para gestionar la biblioteca actual.';
}

function WorkLibraryActions({ work, externalId }: { work: Work; externalId?: ExternalId }) {
    const navigate = useNavigate();
    const location = useLocation();
    const {
        isLoading, error, actionError, actionErrorKey, busyEntryIds, apiMode, previewMode, isAuthenticated,
        findEntry, isWorkBusy, addWork, updateStatus, setFavorite, updateProgress, updateRating, removeEntry, retry
    } = useLibrary();
    const [confirmRemove, setConfirmRemove] = useState(false);
    const typeLabel = work.type === 'MANGA' ? 'lectura' : 'visualización';
    const statusContext = libraryStatusContext(work.type);
    const item = externalId ? findEntry(externalId) : undefined;
    const availableProvider = previewMode !== null || isLibraryProviderAllowed(externalId?.provider, apiMode);
    const legacySupported = work.type === 'ANIME' && externalId?.provider === 'anilist'
        && Boolean(externalId.value.match(/^\d+$/)) && Number.isSafeInteger(Number(externalId.value))
        && Number(externalId.value) <= 4294967295;
    const modeSupportsWork = previewMode !== null || (availableProvider && (apiMode === 'unified' || legacySupported));
    const canSave = modeSupportsWork && Boolean(externalId) && (previewMode !== null || Boolean(work.coverImage));
    const operationBusy = Boolean(externalId && isWorkBusy(externalId)) || Boolean(item && busyEntryIds.has(item.id));
    const progressSupported = Boolean(item && (item.source === 'preview'
        ? item.resolutionStatus === 'resolved'
        : apiMode === 'unified' && item.source === 'unified' && item.resolutionStatus === 'resolved' && item.workId));
    const currentActionKey = item?.id ?? (externalId
        ? `work:${externalId.provider}:${externalId.contentType}:${externalId.value}`
        : null);
    const currentActionError = actionError && actionErrorKey === currentActionKey ? actionError : null;
    const userFacingError = currentActionError?.kind === 'unauthenticated'
        ? 'Tu sesión terminó. Vuelve a iniciar sesión para continuar.'
        : currentActionError?.message;
    const unavailableMessage = !externalId
        ? identityLabel(externalId)
        : !availableProvider
            ? 'La biblioteca activa todavía no admite guardar obras de esta fuente.'
            : apiMode === 'legacy' && !legacySupported && !previewMode
                ? 'La biblioteca clásica solo admite anime de la fuente activa; no se creó una asociación para esta obra.'
                : !work.coverImage && !previewMode
                    ? 'Esta ficha no tiene una portada disponible para guardarla.'
                    : null;

    const signIn = () => {
        const returnPath = `${location.pathname}${location.search}${location.hash}`;
        navigate(`/auth/signin?redirect=${encodeURIComponent(returnPath)}`);
    };

    const add = () => {
        if (!externalId) return;
        if (!isAuthenticated && !previewMode) {
            signIn();
            return;
        }
        void addWork(work, externalId, INITIAL_STATUS).catch(() => undefined);
    };

    const runStatus = (status: LibraryStatus) => {
        if (item) void updateStatus(item, status).catch(() => undefined);
    };

    const toggleFavorite = () => {
        if (item) void setFavorite(item, !item.favorite).catch(() => undefined);
    };

    const confirmDelete = async () => {
        if (!item) return;
        try {
            await removeEntry(item);
            setConfirmRemove(false);
        } catch {
            // The shared library state exposes a safe, recoverable message.
        }
    };

    return (
        <section className="work-library-actions" aria-label="Tu biblioteca">
            {previewMode ? <span className="work-library-demo-label" role="status">Cambios locales de demostración</span> : null}
            {!isAuthenticated && !previewMode ? (
                <button className="work-library-primary" type="button" onClick={signIn}>Iniciar sesión para guardar</button>
            ) : isLoading ? (
                <button className="work-library-primary" type="button" disabled aria-busy="true">Consultando tu biblioteca…</button>
            ) : error ? (
                <span className="work-library-unavailable" role="status">
                    {error.kind === 'disabled' ? 'La biblioteca unificada no está habilitada en este servidor.'
                        : error.kind === 'schema' ? 'La biblioteca necesita una actualización del servidor.'
                            : error.kind === 'unauthenticated' ? 'Tu sesión ya no está activa. Inicia sesión para continuar.'
                                : 'No pudimos consultar tu biblioteca. Vuelve a intentarlo.'}
                    {error.kind === 'network' || error.kind === 'unexpected'
                        ? <button className="work-library-retry" type="button" onClick={retry}>Reintentar</button>
                        : null}
                </span>
            ) : item ? (
                <section className="work-tracking" aria-label="Mi seguimiento">
                    <div className="work-tracking-heading">
                        <span>Mi seguimiento</span>
                        <span className="work-library-saved-indicator" role="status">En tu biblioteca</span>
                    </div>
                    <div className="work-library-saved-row">
                        <label className="work-library-status-label">
                            <span className="sr-only">Estado de {work.title}</span>
                            <select value={item.status} disabled={operationBusy} onChange={(event) => runStatus(event.target.value as LibraryStatus)}>
                                {LIBRARY_STATUSES.map((status) => <option key={status} value={status}>{libraryStatusLabel(status, statusContext)}</option>)}
                            </select>
                        </label>
                        {apiMode === 'unified' || previewMode ? (
                            <button className={`work-library-favorite${item.favorite ? ' is-active' : ''}`} type="button" disabled={operationBusy}
                                aria-pressed={item.favorite} aria-label={item.favorite ? 'Quitar de favoritos' : 'Marcar como favorito'} onClick={toggleFavorite}>
                                <span aria-hidden="true">{item.favorite ? '★' : '☆'}</span>
                            </button>
                        ) : null}
                        <button className="work-library-remove" type="button" disabled={operationBusy} onClick={() => setConfirmRemove(true)}>Quitar</button>
                    </div>
                    {progressSupported ? (
                        <LibraryProgressControls
                            title={work.title}
                            type={work.type}
                            progressCount={item.progressCount ?? 0}
                            volumesRead={item.volumesRead ?? null}
                            total={work.type === 'ANIME' ? work.anime?.episodes : work.manga?.chapters}
                            totalVolumes={work.type === 'MANGA' ? work.manga?.volumes : null}
                            disabled={operationBusy}
                            onSave={(progressCount, volumesRead) => updateProgress(item, progressCount, volumesRead)}
                        />
                    ) : null}
                    {progressSupported ? <div className="work-personal-rating">
                        <PersonalRatingControl detail title={work.title} value={item.personalScore}
                            disabled={operationBusy} onChange={(score) => updateRating(item, score)} />
                        {item.personalScore != null ? <span>{personalScoreDescription(item.personalScore)}</span> : null}
                    </div> : null}
                    {item.source === 'legacy' && item.resolutionStatus === 'pending_resolution' ? <span className="work-library-note">La entrada clásica no conserva una identidad externa; esta asociación solo se conoce durante esta sesión. El progreso no está disponible para esta entrada.</span> : null}
                </section>
            ) : canSave ? (
                <button className="work-library-primary" type="button" disabled={operationBusy} onClick={add}>
                    {operationBusy ? 'Agregando…' : work.type === 'MANGA' ? 'Añadir a mi biblioteca de lectura' : 'Añadir a mi biblioteca'}
                </button>
            ) : (
                <span className="work-library-unavailable" role="status">{unavailableMessage}</span>
            )}

            {error && error.kind === 'unauthenticated' ? <p className="work-library-error" role="alert">Inicia sesión para consultar tu biblioteca.</p> : null}
            {userFacingError ? <p className="work-library-error" role="alert">{userFacingError}{currentActionError?.kind === 'unauthenticated' ? <Link to={`/auth/signin?redirect=${encodeURIComponent(`${location.pathname}${location.search}${location.hash}`)}`}> Iniciar sesión</Link> : null}</p> : null}

            {confirmRemove && item ? (
                <div className="work-library-confirm" role="alertdialog" aria-modal="false" aria-labelledby="work-library-remove-title" aria-describedby="work-library-remove-description">
                    <strong id="work-library-remove-title">¿Quitar de tu biblioteca?</strong>
                    <p id="work-library-remove-description">Se eliminará <span>{work.title}</span> de tu colección personal, no la obra del catálogo.</p>
                    <div>
                        <button type="button" disabled={operationBusy} onClick={() => setConfirmRemove(false)}>Cancelar</button>
                        <button type="button" disabled={operationBusy} onClick={() => void confirmDelete()}>{operationBusy ? 'Quitando…' : 'Sí, quitar'}</button>
                    </div>
                </div>
            ) : null}
            {item && apiMode === 'legacy' && !previewMode ? <span className="work-library-legacy-note">Los favoritos no están disponibles en la biblioteca clásica.</span> : null}
            <span className="work-library-sr-only" aria-live="polite">{item ? `Estado: ${libraryStatusLabel(item.status, statusContext)}` : `Sin guardar para ${typeLabel}`}</span>
        </section>
    );
}

function personalScoreDescription(score: number): string {
    return ({ 10: 'Obra maestra', 9: 'Excelente', 8: 'Muy buena', 7: 'Buena', 6: 'Decente', 5: 'Regular', 4: 'Deficiente', 3: 'Mala', 2: 'Muy mala', 1: 'Terrible' } as Record<number, string>)[score] || '';
}

export default WorkLibraryActions;
