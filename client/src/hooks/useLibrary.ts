import { createContext, createElement, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { addDemoWork, changeDemoFavorite, changeDemoProgress, changeDemoRating, changeDemoStatus, hasSameExternalIdentity, initialDemoLibrary, removeDemoEntry, resetDemoLibrary } from '../fixtures/libraryDemoAdapter';
import {
    addLegacyLibraryEntry, addUnifiedLibraryEntry, getLibraryEntries, getLibraryApiMode, getLibraryPreviewMode,
    LibraryApiError, removeLegacyLibraryEntry, removeUnifiedLibraryEntry, setUnifiedLibraryFavorite,
    updateLegacyLibraryStatus, updateUnifiedLibraryProgress, updateUnifiedLibraryRating, updateUnifiedLibraryStatus
} from '../services/libraryApi';
import { ExternalId, Work } from '../types/work';
import { LibraryEntry, LibraryStatus } from '../types/library';
import { getStoredAuthUser, subscribeToAuthChanges } from '../utils/authStorage';
import { isLibraryProviderAllowed } from '../services/libraryProviderPolicy';

type LibraryContextValue = {
    entries: LibraryEntry[];
    isLoading: boolean;
    error: LibraryApiError | null;
    actionError: LibraryApiError | null;
    actionErrorKey: string | null;
    busyEntryIds: Set<string>;
    apiMode: ReturnType<typeof getLibraryApiMode>;
    previewMode: ReturnType<typeof getLibraryPreviewMode>;
    isAuthenticated: boolean;
    findEntry: (externalId: ExternalId) => LibraryEntry | undefined;
    isWorkBusy: (externalId: ExternalId) => boolean;
    addWork: (work: Work, externalId: ExternalId, status: LibraryStatus) => Promise<LibraryEntry | undefined>;
    updateStatus: (entry: LibraryEntry, status: LibraryStatus) => Promise<LibraryEntry | undefined>;
    setFavorite: (entry: LibraryEntry, favorite: boolean) => Promise<LibraryEntry | undefined>;
    updateProgress: (entry: LibraryEntry, progressCount?: number, volumesRead?: number | null) => Promise<LibraryEntry | undefined>;
    updateRating: (entry: LibraryEntry, personalScore: number | null) => Promise<LibraryEntry | undefined>;
    removeEntry: (entry: LibraryEntry) => Promise<void | undefined>;
    resetDemo: () => void;
    retry: () => void;
    activate: () => () => void;
};

const LibraryContext = createContext<LibraryContextValue | null>(null);
function operationKey(externalId: ExternalId): string {
    return `work:${externalId.provider}:${externalId.contentType}:${externalId.value}`;
}

function localIdentityEntry(entry: Awaited<ReturnType<typeof addLegacyLibraryEntry>>, externalId: ExternalId): LibraryEntry {
    return {
        id: String(entry.id), workId: null, animeId: entry.animeId, type: 'ANIME', format: null,
        externalIds: [{ ...externalId }], resolutionStatus: 'pending_resolution', title: entry.title,
        image: entry.image || null, status: entry.status, favorite: false,
        createdAt: entry.createdAt, updatedAt: entry.updatedAt, source: 'legacy'
    };
}

export function LibraryProvider({ children }: { children: ReactNode }) {
    const previewMode = getLibraryPreviewMode();
    const apiMode = getLibraryApiMode();
    const [entries, setEntries] = useState<LibraryEntry[]>(() => previewMode ? initialDemoLibrary(previewMode) : []);
    const [isLoading, setIsLoading] = useState(previewMode === null);
    const [error, setError] = useState<LibraryApiError | null>(null);
    const [actionError, setActionError] = useState<LibraryApiError | null>(null);
    const [actionErrorKey, setActionErrorKey] = useState<string | null>(null);
    const [busyEntryIds, setBusyEntryIds] = useState<Set<string>>(() => new Set());
    const locks = useRef(new Map<string, symbol>());
    const authEpoch = useRef(0);
    const loadedKey = useRef<string | null>(null);
    const request = useRef<{ key: string; controller: AbortController; promise: Promise<void> } | null>(null);
    const activeConsumers = useRef(0);

    const loadLibrary = useCallback((force = false): Promise<void> => {
        if (previewMode) {
            const key = `preview:${previewMode}`;
            if (loadedKey.current !== key) {
                setEntries(initialDemoLibrary(previewMode));
                loadedKey.current = key;
            }
            setError(null);
            setIsLoading(false);
            return Promise.resolve();
        }

        const authUser = getStoredAuthUser();
        if (!authUser?.accessToken) {
            setEntries([]);
            setError(new LibraryApiError('Inicia sesión para consultar tu biblioteca.', 'unauthenticated'));
            setIsLoading(false);
            loadedKey.current = 'unauthenticated';
            return Promise.resolve();
        }

        const key = `${apiMode}:${authUser.id}`;
        if (!force && loadedKey.current === key) return Promise.resolve();
        if (!force && request.current?.key === key) return request.current.promise;
        if (force && request.current) {
            request.current.controller.abort();
            request.current = null;
        }

        const controller = new AbortController();
        const epoch = authEpoch.current;
        const isCurrent = () => authEpoch.current === epoch && getStoredAuthUser()?.id === authUser.id;
        setIsLoading(true);
        setError(null);
        const promise = getLibraryEntries(apiMode, controller.signal)
            .then((result) => {
                if (!isCurrent() || controller.signal.aborted) return;
                setEntries(result);
                setError(null);
                loadedKey.current = key;
            })
            .catch((reason: unknown) => {
                if (!isCurrent() || controller.signal.aborted) return;
                setEntries([]);
                setError(reason instanceof LibraryApiError
                    ? reason
                    : new LibraryApiError('No pudimos cargar tu biblioteca. Inténtalo de nuevo.', 'unexpected'));
                loadedKey.current = key;
            })
            .finally(() => {
                if (request.current?.controller === controller) request.current = null;
                if (isCurrent()) setIsLoading(false);
            });
        request.current = { key, controller, promise };
        return promise;
    }, [apiMode, previewMode]);

    useEffect(() => subscribeToAuthChanges(() => {
        if (previewMode) return;
        authEpoch.current += 1;
        request.current?.controller.abort();
        request.current = null;
        loadedKey.current = null;
        locks.current.clear();
        setBusyEntryIds(new Set());
        setEntries([]);
        setError(null);
        setActionError(null);
        setActionErrorKey(null);
        setIsLoading(Boolean(getStoredAuthUser()?.accessToken));
        if (activeConsumers.current > 0) void loadLibrary(true);
    }), [loadLibrary, previewMode]);

    const activate = useCallback(() => {
        activeConsumers.current += 1;
        void loadLibrary();
        return () => { activeConsumers.current = Math.max(0, activeConsumers.current - 1); };
    }, [loadLibrary]);

    const runMutation = async <T,>(key: string, operation: (isCurrent: () => boolean) => Promise<T>, optimistic?: () => void, rollback?: () => void): Promise<T | undefined> => {
        if (locks.current.has(key)) return undefined;
        const lockToken = Symbol(key);
        const epoch = authEpoch.current;
        const userId = getStoredAuthUser()?.id;
        const isCurrent = () => authEpoch.current === epoch && (previewMode !== null || getStoredAuthUser()?.id === userId);
        locks.current.set(key, lockToken);
        setBusyEntryIds((current) => new Set(current).add(key));
        setActionError(null);
        setActionErrorKey(key);
        optimistic?.();
        try {
            return await operation(isCurrent);
        } catch (reason) {
            if (isCurrent()) rollback?.();
            const safeError = reason instanceof LibraryApiError
                ? reason
                : new LibraryApiError('No se pudo guardar el cambio. Tu biblioteca conserva el estado anterior.', 'unexpected');
            if (isCurrent()) { setActionError(safeError); setActionErrorKey(key); }
            throw safeError;
        } finally {
            if (locks.current.get(key) === lockToken) {
                locks.current.delete(key);
                setBusyEntryIds((current) => {
                    const next = new Set(current);
                    next.delete(key);
                    return next;
                });
            }
        }
    };

    const findEntry = (externalId: ExternalId) => entries.find((entry) => hasSameExternalIdentity(entry, externalId));
    const isWorkBusy = (externalId: ExternalId) => busyEntryIds.has(operationKey(externalId));

    const addWork = async (work: Work, externalId: ExternalId, status: LibraryStatus) => {
        const existing = findEntry(externalId);
        if (existing) return existing;
        const key = operationKey(externalId);
        return runMutation(key, async (isCurrent) => {
            let saved: LibraryEntry;
            if (previewMode) {
                setEntries((current) => addDemoWork(current, work, externalId, status));
                saved = {
                    id: `demo-entry-work-${encodeURIComponent(`${externalId.provider}:${externalId.contentType}:${externalId.value}`)}`,
                    workId: `demo-work-${encodeURIComponent(`${externalId.provider}:${externalId.contentType}:${externalId.value}`)}`,
                    animeId: null, type: externalId.contentType, format: work.format || null,
                    externalIds: [{ ...externalId }], resolutionStatus: 'resolved', title: work.title,
                    image: work.coverImage || null, status, favorite: false,
                    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), source: 'preview'
                };
                return saved;
            }

            if (!getStoredAuthUser()?.accessToken) throw new LibraryApiError('Tu sesión terminó. Inicia sesión otra vez para guardar esta obra.', 'unauthenticated');
            if (!isLibraryProviderAllowed(externalId.provider, apiMode)
                || externalId.contentType !== work.type || !externalId.value.trim()) {
                throw new LibraryApiError('Esta obra no tiene una identidad compatible con la fuente activa.', 'forbidden');
            }
            if (!work.coverImage) throw new LibraryApiError('Esta ficha no tiene una portada disponible para guardarla.', 'unexpected');

            if (apiMode === 'unified') {
                saved = await addUnifiedLibraryEntry({ externalId, title: work.title, image: work.coverImage, status, format: work.format || null });
            } else {
                const numericId = Number(externalId.value);
                if (work.type !== 'ANIME' || !Number.isSafeInteger(numericId) || numericId < 1 || numericId > 4294967295) {
                    throw new LibraryApiError('La biblioteca clásica solo admite anime de la fuente activa.', 'forbidden');
                }
                const legacy = await addLegacyLibraryEntry({ animeId: numericId, title: work.title, image: work.coverImage, status });
                saved = localIdentityEntry(legacy, externalId);
            }
            if (isCurrent()) setEntries((current) => {
                const duplicate = current.find((entry) => hasSameExternalIdentity(entry, externalId));
                return duplicate ? current.map((entry) => entry.id === duplicate.id ? saved : entry) : [...current, saved];
            });
            return saved;
        });
    };

    const updateStatus = async (entry: LibraryEntry, status: LibraryStatus) => {
        if (entry.status === status) return entry;
        const previous = entry.status;
        const optimistic = () => setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, status } : item));
        const rollback = () => setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, status: previous } : item));
        if (previewMode && entry.source === 'preview') {
            setEntries((current) => changeDemoStatus(current, entry.id, status));
            return { ...entry, status };
        }
        if (apiMode === 'legacy' && entry.source === 'legacy' && entry.animeId !== null) {
            return runMutation(entry.id, async (isCurrent) => {
                const updated = await updateLegacyLibraryStatus(entry.animeId as number, status);
                if (updated && isCurrent()) setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, ...updated, externalIds: entry.externalIds } : item));
                return updated ? { ...updated, externalIds: entry.externalIds } : undefined;
            }, optimistic, rollback);
        }
        if (apiMode === 'unified' && entry.source === 'unified') {
            return runMutation(entry.id, async (isCurrent) => {
                const updated = await updateUnifiedLibraryStatus(entry.id, status);
                if (isCurrent()) setEntries((current) => current.map((item) => item.id === entry.id ? updated : item));
                return updated;
            }, optimistic, rollback);
        }
        return undefined;
    };

    const setFavorite = async (entry: LibraryEntry, favorite: boolean) => {
        if (entry.favorite === favorite) return entry;
        const previous = entry.favorite;
        const optimistic = () => setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, favorite } : item));
        const rollback = () => setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, favorite: previous } : item));
        if (previewMode && entry.source === 'preview') {
            setEntries((current) => changeDemoFavorite(current, entry.id, favorite));
            return { ...entry, favorite };
        }
        if (apiMode === 'unified' && entry.source === 'unified') {
            return runMutation(entry.id, async (isCurrent) => {
                const updated = await setUnifiedLibraryFavorite(entry.id, favorite);
                if (isCurrent()) setEntries((current) => current.map((item) => item.id === entry.id ? updated : item));
                return updated;
            }, optimistic, rollback);
        }
        return undefined;
    };

    const updateProgress = async (entry: LibraryEntry, progressCount?: number, volumesRead?: number | null) => {
        if (progressCount === undefined && volumesRead === undefined) return undefined;
        if (previewMode && entry.source === 'preview') {
            setEntries((current) => changeDemoProgress(current, entry.id, progressCount, volumesRead));
            return { ...entry, ...(progressCount === undefined ? {} : { progressCount }), ...(volumesRead === undefined ? {} : { volumesRead }) };
        }
        if (apiMode !== 'unified' || entry.source !== 'unified' || entry.resolutionStatus !== 'resolved' || !entry.workId) return undefined;

        const previousProgress = entry.progressCount ?? 0;
        const previousVolumes = entry.volumesRead ?? null;
        const optimistic = () => setEntries((current) => current.map((item) => item.id === entry.id
            ? { ...item, ...(progressCount === undefined ? {} : { progressCount }), ...(volumesRead === undefined ? {} : { volumesRead }) }
            : item));
        const rollback = () => setEntries((current) => current.map((item) => item.id === entry.id
            ? { ...item, ...(progressCount === undefined ? {} : { progressCount: previousProgress }), ...(volumesRead === undefined ? {} : { volumesRead: previousVolumes }) }
            : item));
        return runMutation(entry.id, async (isCurrent) => {
            const updated = await updateUnifiedLibraryProgress(entry.id, progressCount, volumesRead);
            if (isCurrent()) setEntries((current) => current.map((item) => item.id === entry.id
                ? { ...item, ...(progressCount === undefined ? {} : { progressCount: updated.progressCount }), ...(volumesRead === undefined ? {} : { volumesRead: updated.volumesRead }) }
                : item));
            return updated;
        }, optimistic, rollback);
    };

    const updateRating = async (entry: LibraryEntry, personalScore: number | null) => {
        if (personalScore !== null && (!Number.isInteger(personalScore) || personalScore < 1 || personalScore > 10)) return undefined;
        if ((entry.personalScore ?? null) === personalScore) return entry;
        const previous = entry.personalScore ?? null;
        if (previewMode && entry.source === 'preview') {
            setEntries((current) => changeDemoRating(current, entry.id, personalScore));
            return { ...entry, personalScore };
        }
        if (apiMode !== 'unified' || entry.source !== 'unified' || entry.resolutionStatus !== 'resolved' || !entry.workId) return undefined;
        const optimistic = () => setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, personalScore } : item));
        const rollback = () => setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, personalScore: previous } : item));
        return runMutation(entry.id, async (isCurrent) => {
            const updated = await updateUnifiedLibraryRating(entry.id, personalScore);
            if (isCurrent()) setEntries((current) => current.map((item) => item.id === entry.id ? { ...item, personalScore: updated.personalScore ?? null } : item));
            return updated;
        }, optimistic, rollback);
    };

    const removeEntry = async (entry: LibraryEntry) => {
        if (previewMode && entry.source === 'preview') {
            setEntries((current) => removeDemoEntry(current, entry.id));
            return;
        }
        if (apiMode === 'legacy' && entry.source === 'legacy' && entry.animeId !== null) {
            return runMutation(entry.id, async (isCurrent) => {
                await removeLegacyLibraryEntry(entry.animeId as number);
                if (isCurrent()) setEntries((current) => current.filter((item) => item.id !== entry.id));
            });
        }
        if (apiMode === 'unified' && entry.source === 'unified') {
            return runMutation(entry.id, async (isCurrent) => {
                await removeUnifiedLibraryEntry(entry.id);
                if (isCurrent()) setEntries((current) => current.filter((item) => item.id !== entry.id));
            });
        }
    };

    const resetDemo = () => {
        if (previewMode) {
            setEntries(resetDemoLibrary(previewMode));
            setActionError(null);
            setError(null);
            loadedKey.current = `preview:${previewMode}`;
        }
    };

    const retry = () => {
        loadedKey.current = null;
        void loadLibrary(true);
    };

    const value: LibraryContextValue = {
        entries, isLoading, error, actionError, actionErrorKey, busyEntryIds, apiMode, previewMode,
        isAuthenticated: Boolean(getStoredAuthUser()?.accessToken),
        findEntry, isWorkBusy, addWork, updateStatus, setFavorite, updateProgress, updateRating, removeEntry, resetDemo, retry, activate
    };

    return createElement(LibraryContext.Provider, { value }, children);
}

export function useLibrary(): LibraryContextValue {
    const value = useContext(LibraryContext);
    if (!value) throw new Error('useLibrary must be used inside LibraryProvider.');
    const activate = value.activate;
    useEffect(() => activate(), [activate]);
    return value;
}
