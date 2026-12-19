import { Response, Router } from 'express';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth';
import { ExternalId, WorkType } from '../types/work';
import { createWorkReviewService, WorkReviewError, WorkReviewService, validateReviewIdentity, validateReviewInput } from '../services/workReviewService';
import { dbPool } from '../services/authService';
import { activeCatalogProvider } from '../providers/activeCatalogProvider';

export function createReviewsRouter(options: {
    providerId?: string;
    supportedTypes?: ReadonlySet<WorkType>;
    service?: WorkReviewService;
} = {}) {
    const router = Router();
    const providerId = options.providerId ?? activeCatalogProvider.id;
    const supportedTypes = options.supportedTypes ?? activeCatalogProvider.supportedTypes ?? new Set<WorkType>(['ANIME']);
    const service = options.service ?? createWorkReviewService(dbPool, { providerId, supportedTypes });

    router.use(requireAuth);
    const externalId = (req: AuthenticatedRequest): ExternalId => {
        const identity = {
            provider: req.params.provider || '',
            contentType: (req.params.type || '').toUpperCase() as WorkType,
            value: req.params.id || ''
        };
        validateReviewIdentity(identity, providerId, supportedTypes);
        return identity;
    };

    router.get('/:provider/:type/:id', async (req: AuthenticatedRequest, res: Response) => {
        try {
            const review = await service.get(req.userId as string, externalId(req));
            return res.json({ review });
        } catch (error) { return sendError(res, error); }
    });

    router.put('/:provider/:type/:id', async (req: AuthenticatedRequest, res: Response) => {
        try {
            const input = validateReviewInput(req.body);
            const review = await service.save(req.userId as string, externalId(req), input);
            return res.json({ review });
        } catch (error) { return sendError(res, error); }
    });

    router.delete('/:provider/:type/:id', async (req: AuthenticatedRequest, res: Response) => {
        try {
            const removed = await service.remove(req.userId as string, externalId(req));
            return removed ? res.status(204).send() : res.status(404).json({ error: 'No hay una reseña para eliminar.', code: 'REVIEW_NOT_FOUND' });
        } catch (error) { return sendError(res, error); }
    });
    return router;
}

function sendError(res: Response, error: unknown) {
    if (error instanceof WorkReviewError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    const code = (error as { code?: string })?.code;
    if (code === 'ER_NO_SUCH_TABLE' || code === 'ER_BAD_FIELD_ERROR') {
        return res.status(503).json({ error: 'El esquema de reseñas aún no está disponible.', code: 'REVIEW_SCHEMA_UNAVAILABLE' });
    }
    console.error('Work review request failed:', error);
    return res.status(500).json({ error: 'No pudimos completar la operación de reseña.' });
}
