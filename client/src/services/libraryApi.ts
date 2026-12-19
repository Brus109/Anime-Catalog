import { getStoredAuthUser } from '../utils/authStorage';
import { ExternalId } from '../types/work';
import { LibraryEntry, LibraryStatus, LegacyLibraryEntry } from '../types/library';

export type LibraryApiMode = 'legacy' | 'unified';
export type LibraryErrorKind = 'unauthenticated' | 'forbidden' | 'disabled' | 'schema' | 'conflict' | 'notFound' | 'network' | 'unexpected';

export class LibraryApiError extends Error {
    constructor(message: string, readonly kind: LibraryErrorKind, readonly status?: number) {
        super(message);
        this.name = 'LibraryApiError';
    }
}

const API_BASE_URL = process.env.REACT_APP_API_URL?.replace(/\/$/, '') || 'http://localhost:5000/api';

function mapLegacyEntry(entry: LegacyLibraryEntry): LibraryEntry {
    return {
        id: String(entry.id),
        workId: null,
        animeId: entry.animeId,
        type: 'ANIME',
        format: null,
        externalIds: [],
        resolutionStatus: 'pending_resolution',
        title: entry.title,
        image: entry.image || null,
        status: entry.status,
        favorite: false,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        source: 'legacy'
    };
}

function classifyError(status: number, mode: LibraryApiMode): LibraryApiError {
    if (status === 401) return new LibraryApiError('Tu sesión terminó. Inicia sesión otra vez para consultar tu biblioteca.', 'unauthenticated', status);
    if (status === 403) return new LibraryApiError('No tienes permiso para consultar esta biblioteca.', 'forbidden', status);
    if (status === 404 && mode === 'unified') return new LibraryApiError('La biblioteca unificada no está habilitada en este servidor.', 'disabled', status);
    if (status === 404) return new LibraryApiError('Esta entrada ya no está en tu biblioteca. Actualiza la página para sincronizarla.', 'notFound', status);
    if (status === 409) return new LibraryApiError('No se pudo cambiar esta entrada porque hubo un conflicto. Actualiza la biblioteca e inténtalo de nuevo.', 'conflict', status);
    if (status === 503) return new LibraryApiError('El servidor todavía no tiene listo el esquema de biblioteca requerido.', 'schema', status);
    return new LibraryApiError('No pudimos cargar tu biblioteca. Inténtalo de nuevo.', 'unexpected', status);
}

async function mutationError(response: Response, mode: LibraryApiMode): Promise<LibraryApiError> {
    let code = '';
    try {
        const body = await response.json() as { code?: unknown };
        if (typeof body.code === 'string') code = body.code;
    } catch {
        // Use the status-based message when an error response has no JSON body.
    }
    if (code === 'LEGACY_IDENTITY_UNRESOLVED' || code === 'LEGACY_IDENTITY_COLLISION') {
        return new LibraryApiError('Hay un registro histórico que podría coincidir con esta obra, pero no tiene identidad verificada. No se modificó.', 'conflict', response.status);
    }
    if (code === 'LEGACY_CONTENT_TYPE_CONFLICT') {
        return new LibraryApiError('El identificador está asociado a otro formato y no se modificó.', 'conflict', response.status);
    }
    if (code === 'PROVIDER_MISMATCH') {
        return new LibraryApiError('Esta obra pertenece a una fuente que la biblioteca activa no admite.', 'forbidden', response.status);
    }
    return classifyError(response.status, mode);
}

export async function getLibraryEntries(mode: LibraryApiMode, signal?: AbortSignal): Promise<LibraryEntry[]> {
    const authUser = getStoredAuthUser();
    if (!authUser?.accessToken) {
        throw new LibraryApiError('Inicia sesión para consultar tu biblioteca.', 'unauthenticated');
    }

    const endpoint = mode === 'unified' ? '/library/works' : '/library';
    let response: Response;
    try {
        response = await fetch(`${API_BASE_URL}${endpoint}`, {
            headers: { Authorization: `Bearer ${authUser.accessToken}` },
            signal
        });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new LibraryApiError('No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.', 'network');
    }

    if (!response.ok) throw classifyError(response.status, mode);
    const data: unknown = await response.json();
    if (!Array.isArray(data)) {
        throw new LibraryApiError('El servidor devolvió una respuesta que no pudimos interpretar.', 'unexpected', response.status);
    }
    return mode === 'unified'
        ? data.map((entry) => ({ ...entry, source: 'unified' as const }) as LibraryEntry)
        : (data as LegacyLibraryEntry[]).map(mapLegacyEntry);
}

async function legacyMutation<T>(animeId: number, method: 'PATCH' | 'DELETE', body?: unknown): Promise<T | null> {
    const authUser = getStoredAuthUser();
    if (!authUser?.accessToken) {
        throw new LibraryApiError('Tu sesión terminó. Inicia sesión otra vez para gestionar tu biblioteca.', 'unauthenticated');
    }
    let response: Response;
    try {
        response = await fetch(`${API_BASE_URL}/library/${animeId}`, {
            method,
            headers: {
                Authorization: `Bearer ${authUser.accessToken}`,
                ...(body ? { 'Content-Type': 'application/json' } : {})
            },
            ...(body ? { body: JSON.stringify(body) } : {})
        });
    } catch {
        throw new LibraryApiError('No pudimos conectar con el servidor. Inténtalo de nuevo.', 'network');
    }
    if (!response.ok) throw await mutationError(response, 'legacy');
    if (response.status === 204 || method === 'DELETE') return null;
    return mapLegacyEntry(await response.json() as LegacyLibraryEntry) as T;
}

async function unifiedMutation(entryId: string, method: 'PATCH' | 'PUT' | 'DELETE', suffix = '', body?: unknown): Promise<LibraryEntry | null> {
    const authUser = getStoredAuthUser();
    if (!authUser?.accessToken) {
        throw new LibraryApiError('Tu sesión terminó. Inicia sesión otra vez para gestionar tu biblioteca.', 'unauthenticated');
    }
    let response: Response;
    try {
        response = await fetch(`${API_BASE_URL}/library/works/${encodeURIComponent(entryId)}${suffix}`, {
            method,
            headers: {
                Authorization: `Bearer ${authUser.accessToken}`,
                ...(body ? { 'Content-Type': 'application/json' } : {})
            },
            ...(body ? { body: JSON.stringify(body) } : {})
        });
    } catch {
        throw new LibraryApiError('No pudimos conectar con el servidor. Inténtalo de nuevo.', 'network');
    }
    if (!response.ok) {
        if (response.status === 404) {
            throw new LibraryApiError('Esta entrada ya no está en tu biblioteca. Actualiza la página para sincronizarla.', 'notFound', 404);
        }
        throw await mutationError(response, 'unified');
    }
    if (response.status === 204 || (method === 'DELETE' && !suffix)) return null;
    const data = await response.json() as Omit<LibraryEntry, 'source'>;
    return { ...data, source: 'unified' };
}

export function updateLegacyLibraryStatus(animeId: number, status: LibraryStatus): Promise<LibraryEntry | null> {
    return legacyMutation<LibraryEntry>(animeId, 'PATCH', { status });
}

export function removeLegacyLibraryEntry(animeId: number): Promise<null> {
    return legacyMutation<null>(animeId, 'DELETE');
}

export async function addLegacyLibraryEntry(input: { animeId: number; title: string; image: string; status: LibraryStatus }): Promise<LegacyLibraryEntry> {
    const authUser = getStoredAuthUser();
    if (!authUser?.accessToken) throw new LibraryApiError('Tu sesión terminó. Inicia sesión otra vez para gestionar tu biblioteca.', 'unauthenticated');
    let response: Response;
    try {
        response = await fetch(`${API_BASE_URL}/library`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${authUser.accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(input)
        });
    } catch {
        throw new LibraryApiError('No pudimos conectar con el servidor. Inténtalo de nuevo.', 'network');
    }
    if (!response.ok) throw await mutationError(response, 'legacy');
    return response.json() as Promise<LegacyLibraryEntry>;
}

export type AddUnifiedLibraryEntryInput = {
    externalId: ExternalId;
    title: string;
    image: string;
    status: LibraryStatus;
    format?: string | null;
};

export async function addUnifiedLibraryEntry(input: AddUnifiedLibraryEntryInput): Promise<LibraryEntry> {
    const authUser = getStoredAuthUser();
    if (!authUser?.accessToken) throw new LibraryApiError('Tu sesión terminó. Inicia sesión otra vez para gestionar tu biblioteca.', 'unauthenticated');
    let response: Response;
    try {
        response = await fetch(`${API_BASE_URL}/library/works`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${authUser.accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(input)
        });
    } catch {
        throw new LibraryApiError('No pudimos conectar con el servidor. Inténtalo de nuevo.', 'network');
    }
    if (!response.ok) throw await mutationError(response, 'unified');
    return { ...await response.json() as Omit<LibraryEntry, 'source'>, source: 'unified' };
}

export function updateUnifiedLibraryStatus(entryId: string, status: LibraryStatus): Promise<LibraryEntry> {
    return unifiedMutation(entryId, 'PATCH', '', { status }) as Promise<LibraryEntry>;
}

export function updateUnifiedLibraryProgress(
    entryId: string,
    progressCount?: number,
    volumesRead?: number | null
): Promise<LibraryEntry> {
    return unifiedMutation(entryId, 'PATCH', '/progress', {
        ...(progressCount === undefined ? {} : { progressCount }),
        ...(volumesRead === undefined ? {} : { volumesRead })
    }) as Promise<LibraryEntry>;
}

export function updateUnifiedLibraryRating(entryId: string, personalScore: number | null): Promise<LibraryEntry> {
    return unifiedMutation(entryId, 'PATCH', '/rating', { personalScore }) as Promise<LibraryEntry>;
}

export function setUnifiedLibraryFavorite(entryId: string, favorite: boolean): Promise<LibraryEntry> {
    return unifiedMutation(entryId, favorite ? 'PUT' : 'DELETE', '/favorite') as Promise<LibraryEntry>;
}

export function removeUnifiedLibraryEntry(entryId: string): Promise<null> {
    return unifiedMutation(entryId, 'DELETE').then(() => null);
}

export function getLibraryApiMode(setting = process.env.REACT_APP_LIBRARY_API_MODE): LibraryApiMode {
    return setting === 'unified' ? 'unified' : 'legacy';
}

export function getLibraryPreviewMode(
    nodeEnv = process.env.NODE_ENV,
    setting = process.env.REACT_APP_LIBRARY_PREVIEW
): 'fixture' | 'empty' | null {
    if (nodeEnv !== 'development') return null;
    return setting === 'fixture' || setting === 'empty' ? setting : null;
}

export function isResolvedLibraryEntry(entry: LibraryEntry): boolean {
    return entry.resolutionStatus === 'resolved' && Boolean(entry.workId)
        && entry.externalIds.some((external) => external.contentType === entry.type && external.value.length > 0);
}

export function libraryDetailPath(entry: LibraryEntry): string | null {
    if (!isResolvedLibraryEntry(entry)) return null;
    const external = entry.externalIds.find((candidate) => candidate.contentType === entry.type);
    if (!external || (entry.type !== 'ANIME' && entry.type !== 'MANGA')) return null;
    if (entry.type === 'ANIME' && external.provider === 'anilist') {
        return `/anime/${encodeURIComponent(external.value)}`;
    }
    return `/works/${encodeURIComponent(external.provider)}/${external.contentType.toLowerCase()}/${encodeURIComponent(external.value)}`;
}

export function entryWithStatus(entry: LibraryEntry, status: LibraryStatus): LibraryEntry {
    return { ...entry, status };
}
