import { Router, Response } from 'express';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';
import { activeCatalogProvider } from '../providers/activeCatalogProvider';
import { LIBRARY_STATUSES, LibraryStatus } from '../services/libraryService';
import { createLibraryWorkService, LibraryWorkError, LibraryWorkService } from '../services/libraryWorkService';
import { dbPool } from '../services/authService';
import { WorkType } from '../types/work';

export interface LibraryWorksRouterOptions {
    enabled: boolean;
    providerId?: string;
    supportedTypes?: ReadonlySet<WorkType>;
    service?: LibraryWorkService;
}

function isStatus(value: unknown): value is LibraryStatus {
    return typeof value === 'string' && LIBRARY_STATUSES.includes(value as LibraryStatus);
}

function isEntryId(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) return false;
    const id = BigInt(value);
    return id > 0n && id <= 18446744073709551615n;
}

const MAX_PROGRESS = 4_294_967_295;
function isProgressValue(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_PROGRESS;
}

function optionalQueryString(value: unknown, name: string): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string') throw new LibraryWorkError(`${name} debe ser un único valor de texto.`, 400, 'INVALID_FILTER');
    return value.trim();
}

function parseFilters(query: Record<string, unknown>) {
    const rawType = optionalQueryString(query.type, 'type')?.toUpperCase();
    if (rawType && !['ANIME', 'MANGA', 'UNKNOWN'].includes(rawType)) {
        throw new LibraryWorkError('type debe ser ANIME, MANGA o UNKNOWN.', 400, 'INVALID_FILTER');
    }
    const format = optionalQueryString(query.format, 'format');
    if (format !== undefined && (!format || format.length > 64)) {
        throw new LibraryWorkError('format debe contener entre 1 y 64 caracteres.', 400, 'INVALID_FILTER');
    }
    const status = optionalQueryString(query.status, 'status');
    if (status && !(LIBRARY_STATUSES as readonly string[]).includes(status)) {
        throw new LibraryWorkError('status no es válido.', 400, 'INVALID_FILTER');
    }
    const rawFavorite = optionalQueryString(query.favorite, 'favorite');
    if (rawFavorite !== undefined && rawFavorite !== 'true' && rawFavorite !== 'false') {
        throw new LibraryWorkError('favorite debe ser true o false.', 400, 'INVALID_FILTER');
    }
    const rawSort = optionalQueryString(query.sort, 'sort');
    if (rawSort && rawSort !== 'createdAt' && rawSort !== 'updatedAt') {
        throw new LibraryWorkError('sort debe ser createdAt o updatedAt.', 400, 'INVALID_FILTER');
    }
    const rawOrder = optionalQueryString(query.order, 'order')?.toLowerCase();
    if (rawOrder && rawOrder !== 'asc' && rawOrder !== 'desc') {
        throw new LibraryWorkError('order debe ser asc o desc.', 400, 'INVALID_FILTER');
    }
    return {
        ...(rawType ? { type: rawType as WorkType } : {}),
        ...(format ? { format } : {}),
        ...(status ? { status: status as LibraryStatus } : {}),
        ...(rawFavorite !== undefined ? { favorite: rawFavorite === 'true' } : {}),
        ...(rawSort ? { sort: rawSort as 'createdAt' | 'updatedAt' } : {}),
        ...(rawOrder ? { order: rawOrder as 'asc' | 'desc' } : {})
    };
}

function sendError(res: Response, error: unknown, operation: string) {
    if (error instanceof LibraryWorkError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    console.error(`Library work ${operation} error:`, error);
    return res.status(500).json({ error: 'No pudimos completar la operación de biblioteca.' });
}

export function createLibraryWorksRouter(options: LibraryWorksRouterOptions) {
    const router = Router();
    const providerId = options.providerId ?? activeCatalogProvider.id;
    const service = options.service ?? createLibraryWorkService(dbPool, {
        providerId,
        supportedTypes: options.supportedTypes ?? activeCatalogProvider.supportedTypes ?? new Set(['ANIME']),
        legacyAnimeProviderId: providerId
    });

    router.use(requireAuth);
    if (!options.enabled) {
        router.use((_req, res) => res.status(404).json({ error: 'La biblioteca por identidad aún no está activada.' }));
        return router;
    }

    router.get('/', async (req: AuthenticatedRequest, res: Response) => {
        try {
            return res.json(await service.list(req.userId as string, parseFilters(req.query as Record<string, unknown>)));
        } catch (error) {
            return sendError(res, error, 'list');
        }
    });

    router.get('/favorites', async (req: AuthenticatedRequest, res: Response) => {
        try {
            return res.json(await service.list(req.userId as string, { ...parseFilters(req.query as Record<string, unknown>), favorite: true }));
        } catch (error) {
            return sendError(res, error, 'favorites');
        }
    });

    router.post('/', async (req: AuthenticatedRequest, res: Response) => {
        const { externalId, title, image, status, format } = req.body ?? {};
        if (!externalId || typeof externalId !== 'object'
            || typeof externalId.provider !== 'string'
            || typeof externalId.contentType !== 'string'
            || typeof externalId.value !== 'string'
            || typeof title !== 'string' || typeof image !== 'string'
            || !isStatus(status) || (format !== undefined && format !== null && typeof format !== 'string')) {
            return res.status(400).json({ error: 'La identidad, los datos de la obra o el estado no son válidos.' });
        }
        if (externalId.provider !== providerId) {
            return res.status(400).json({ error: 'El proveedor de la identidad no coincide con el proveedor activo.', code: 'PROVIDER_MISMATCH' });
        }

        try {
            const entry = await service.add(req.userId as string, {
                externalId,
                title,
                image,
                status,
                ...(format === undefined ? {} : { format })
            });
            return res.status(201).json(entry);
        } catch (error) {
            return sendError(res, error, 'create');
        }
    });

    router.get('/:entryId', async (req: AuthenticatedRequest, res: Response) => {
        const { entryId } = req.params;
        if (!isEntryId(entryId)) return res.status(400).json({ error: 'La entrada solicitada no es válida.' });
        try {
            const entry = await service.get(req.userId as string, entryId);
            return entry ? res.json(entry) : res.status(404).json({ error: 'La entrada no existe en tu biblioteca.' });
        } catch (error) {
            return sendError(res, error, 'get');
        }
    });

    router.patch('/:entryId', async (req: AuthenticatedRequest, res: Response) => {
        const { entryId } = req.params;
        const { status } = req.body ?? {};
        if (!isEntryId(entryId) || !isStatus(status)) {
            return res.status(400).json({ error: 'La entrada o el estado solicitado no son válidos.' });
        }
        try {
            const entry = await service.updateStatus(req.userId as string, entryId, status);
            return entry ? res.json(entry) : res.status(404).json({ error: 'La entrada no existe en tu biblioteca.' });
        } catch (error) {
            return sendError(res, error, 'update');
        }
    });

    router.patch('/:entryId/progress', async (req: AuthenticatedRequest, res: Response) => {
        const { entryId } = req.params;
        const body = req.body ?? {};
        const hasProgress = Object.prototype.hasOwnProperty.call(body, 'progressCount');
        const hasVolumes = Object.prototype.hasOwnProperty.call(body, 'volumesRead');
        if (!isEntryId(entryId) || (!hasProgress && !hasVolumes)
            || (hasProgress && !isProgressValue(body.progressCount))
            || (hasVolumes && body.volumesRead !== null && !isProgressValue(body.volumesRead))) {
            return res.status(400).json({ error: 'El progreso debe contener cantidades enteras no negativas dentro del rango admitido.', code: 'INVALID_PROGRESS' });
        }
        try {
            const entry = await service.updateProgress(
                req.userId as string,
                entryId,
                hasProgress ? body.progressCount as number : undefined,
                hasVolumes ? body.volumesRead as number | null : undefined
            );
            return entry ? res.json(entry) : res.status(404).json({ error: 'La entrada no existe en tu biblioteca.' });
        } catch (error) {
            return sendError(res, error, 'progress update');
        }
    });

    router.patch('/:entryId/rating', async (req: AuthenticatedRequest, res: Response) => {
        const { entryId } = req.params;
        const body = req.body ?? {};
        const hasScore = Object.prototype.hasOwnProperty.call(body, 'personalScore');
        const score = body.personalScore;
        if (!isEntryId(entryId) || !hasScore
            || !(score === null || (typeof score === 'number' && Number.isInteger(score) && score >= 1 && score <= 10))) {
            return res.status(400).json({ error: 'La puntuación debe ser un entero entre 1 y 10, o null para quitarla.', code: 'INVALID_PERSONAL_SCORE' });
        }
        try {
            const entry = await service.updateRating(req.userId as string, entryId, score as number | null);
            return entry ? res.json(entry) : res.status(404).json({ error: 'La entrada no existe en tu biblioteca.' });
        } catch (error) {
            return sendError(res, error, 'rating update');
        }
    });

    router.put('/:entryId/favorite', async (req: AuthenticatedRequest, res: Response) => {
        const { entryId } = req.params;
        if (!isEntryId(entryId)) return res.status(400).json({ error: 'La entrada solicitada no es válida.' });
        try {
            const entry = await service.setFavorite(req.userId as string, entryId, true);
            return entry ? res.json(entry) : res.status(404).json({ error: 'La entrada no existe en tu biblioteca.' });
        } catch (error) {
            return sendError(res, error, 'favorite');
        }
    });

    router.delete('/:entryId/favorite', async (req: AuthenticatedRequest, res: Response) => {
        const { entryId } = req.params;
        if (!isEntryId(entryId)) return res.status(400).json({ error: 'La entrada solicitada no es válida.' });
        try {
            const entry = await service.setFavorite(req.userId as string, entryId, false);
            return entry ? res.json(entry) : res.status(404).json({ error: 'La entrada no existe en tu biblioteca.' });
        } catch (error) {
            return sendError(res, error, 'unfavorite');
        }
    });

    router.delete('/:entryId', async (req: AuthenticatedRequest, res: Response) => {
        const { entryId } = req.params;
        if (!isEntryId(entryId)) return res.status(400).json({ error: 'La entrada solicitada no es válida.' });
        try {
            return await service.remove(req.userId as string, entryId)
                ? res.status(204).send()
                : res.status(404).json({ error: 'La entrada no existe en tu biblioteca.' });
        } catch (error) {
            return sendError(res, error, 'delete');
        }
    });

    return router;
}
