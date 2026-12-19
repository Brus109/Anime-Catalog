import { Request, Response } from 'express';
import { CatalogProvider } from '../providers/catalogProvider';
import { ExternalId, WorkType } from '../types/work';
import { createWorksService, WorksServiceError, WorkQueryType } from '../services/worksService';

function queryString(value: unknown, name: string): string | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'string') throw new WorksServiceError(`${name} must be a single string value.`, 400, 'INVALID_QUERY');
    return value.trim();
}

function positiveInteger(value: unknown, name: string, fallback: number, max: number): number {
    const stringValue = queryString(value, name);
    if (!stringValue) return fallback;
    if (!/^\d+$/.test(stringValue)) throw new WorksServiceError(`${name} must be a positive integer.`, 400, 'INVALID_PAGINATION');
    const number = Number(stringValue);
    if (!Number.isSafeInteger(number) || number < 1 || number > max) {
        throw new WorksServiceError(`${name} must be between 1 and ${max}.`, 400, 'INVALID_PAGINATION');
    }
    return number;
}

function queryType(value: unknown, fallback: WorkQueryType = 'ALL'): WorkQueryType {
    const raw = queryString(value, 'type')?.toUpperCase();
    if (!raw) return fallback;
    if (raw === 'ALL' || raw === 'ANIME' || raw === 'MANGA') return raw;
    if (['MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'].includes(raw)) return 'MANGA';
    throw new WorksServiceError('type must be ALL, ANIME, or MANGA.', 400, 'INVALID_CONTENT_TYPE');
}

function pathContentType(value: string): WorkType {
    const type = value.toUpperCase();
    if (type !== 'ANIME' && type !== 'MANGA') {
        throw new WorksServiceError('Path type must be anime or manga.', 400, 'INVALID_CONTENT_TYPE');
    }
    return type;
}

function externalId(provider: string, type: string, value: string): ExternalId {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(provider)) {
        throw new WorksServiceError('Provider identifier is invalid.', 400, 'INVALID_PROVIDER');
    }
    if (!value || value.length > 128) {
        throw new WorksServiceError('External ID is invalid.', 400, 'INVALID_EXTERNAL_ID');
    }
    return { provider, contentType: pathContentType(type), value };
}

function sendError(res: Response, error: unknown) {
    if (error instanceof WorksServiceError) {
        return res.status(error.statusCode).json({ error: error.message, code: error.code });
    }
    if (error && typeof error === 'object' && 'statusCode' in error) {
        const statusCode = Number(error.statusCode);
        if (Number.isInteger(statusCode) && statusCode >= 400 && statusCode <= 599) {
            return res.status(statusCode).json({
                error: 'message' in error && typeof error.message === 'string' ? error.message : 'Catalog provider request failed.',
                code: statusCode === 429 ? 'RATE_LIMITED' : statusCode === 404 ? 'WORK_NOT_FOUND' : 'PROVIDER_ERROR'
            });
        }
    }
    return res.status(502).json({ error: 'Catalog provider returned an unexpected response.', code: 'PROVIDER_ERROR' });
}

export function createWorksController(provider: CatalogProvider) {
    const service = createWorksService(provider);

    return {
        capabilities(_req: Request, res: Response) {
            return res.json({
                provider: provider.id,
                supportedTypes: [...(provider.supportedTypes ?? [])].filter((type) => type !== 'UNKNOWN'),
                operations: {
                    search: provider.capabilities.has('search'),
                    popular: provider.capabilities.has('popular') && Boolean(provider.getPopular),
                    trending: provider.capabilities.has('trending') && Boolean(provider.getTrending),
                    details: provider.capabilities.has('details') && Boolean(provider.getDetails),
                    relations: provider.capabilities.has('relations') && Boolean(provider.getRelations),
                    recommendations: provider.capabilities.has('recommendations') && Boolean(provider.getRecommendations)
                },
                searchFilters: [...(provider.searchFilters ?? [])],
                ...(provider.searchFilters?.has('format') && provider.searchFormats
                    ? { searchFormats: Object.fromEntries(Object.entries(provider.searchFormats).filter(([type]) => type !== 'UNKNOWN')) }
                    : {})
            });
        },
        async search(req: Request, res: Response) {
            try {
                let type = queryType(req.query.type);
                const query = queryString(req.query.q, 'q') ?? '';
                const genreParam = queryString(req.query.genres ?? req.query.genre, 'genres');
                const genres = genreParam?.split(',').map((item) => item.trim()).filter(Boolean) ?? [];
                if (genres.length > 10 || genres.some((genre) => genre.length > 64)) {
                    throw new WorksServiceError('A maximum of 10 genres, each up to 64 characters, is allowed.', 400, 'INVALID_FILTER');
                }
                const format = queryString(req.query.format, 'format');
                const requestedType = queryString(req.query.type, 'type')?.toUpperCase();
                const effectiveFormat = format || (requestedType && ['MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'].includes(requestedType) ? requestedType : undefined);
                if (effectiveFormat && !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(effectiveFormat)) {
                    throw new WorksServiceError('format contains invalid characters.', 400, 'INVALID_FILTER');
                }
                const status = queryString(req.query.status, 'status')?.toUpperCase();
                if (status && !['FINISHED', 'RELEASING', 'NOT_YET_RELEASED', 'CANCELLED', 'HIATUS'].includes(status)) {
                    throw new WorksServiceError('status contains invalid characters.', 400, 'INVALID_FILTER');
                }
                if (query.length > 120) throw new WorksServiceError('q must be at most 120 characters.', 400, 'INVALID_QUERY');
                if (genres.length && !provider.searchFilters?.has('genre')) {
                    throw new WorksServiceError('The active provider does not support genre filtering.', 501, 'FILTER_NOT_SUPPORTED');
                }
                if (effectiveFormat && (!provider.searchFilters?.has('format') || !provider.searchFormats)) {
                    throw new WorksServiceError('The active provider does not support format filtering.', 501, 'FILTER_NOT_SUPPORTED');
                }
                if (effectiveFormat && type !== 'ALL' && type !== 'MANGA'
                    && ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'].includes(effectiveFormat.toUpperCase())) {
                    throw new WorksServiceError('Reading formats require type=MANGA or a reading category.', 400, 'INVALID_FILTER');
                }
                if (effectiveFormat && ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'].includes(effectiveFormat.toUpperCase())) {
                    if (requestedType === 'ANIME') throw new WorksServiceError('Reading formats cannot be used with type=ANIME.', 400, 'INVALID_FILTER');
                    type = 'MANGA';
                }
                if (effectiveFormat && !Object.values(provider.searchFormats || {}).flat().some((item) => item.toUpperCase() === effectiveFormat.toUpperCase())) {
                    throw new WorksServiceError('The requested format is not supported.', 400, 'INVALID_FILTER');
                }
                if (status && !provider.searchFilters?.has('status')) {
                    throw new WorksServiceError('The active provider does not support status filtering.', 501, 'FILTER_NOT_SUPPORTED');
                }
                if (!query && !genres.length && !effectiveFormat && !status) {
                    throw new WorksServiceError('Provide a title or a supported catalog filter.', 400, 'MISSING_SEARCH_INPUT');
                }
                const page = positiveInteger(req.query.page, 'page', 1, 1_000_000);
                const perPage = positiveInteger(req.query.perPage, 'perPage', 24, 50);
                const result = await service.search(type, {
                    query,
                    ...(genres.length ? { genres } : {}),
                    ...(effectiveFormat ? { format: effectiveFormat } : {}),
                    ...(status ? { status } : {}),
                    page
                }, perPage);
                return res.json({ provider: provider.id, type, ...result });
            } catch (error) {
                return sendError(res, error);
            }
        },

        async popular(req: Request, res: Response) {
            try {
                let type = queryType(req.query.type);
                const page = positiveInteger(req.query.page, 'page', 1, 1_000_000);
                const requestedType = queryString(req.query.type, 'type')?.toUpperCase();
                const format = queryString(req.query.format, 'format')?.toUpperCase()
                    || (requestedType && ['MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'].includes(requestedType) ? requestedType : undefined);
                if (format && ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'].includes(format)) {
                    if (requestedType === 'ANIME') throw new WorksServiceError('Reading formats cannot be used with type=ANIME.', 400, 'INVALID_FILTER');
                    type = 'MANGA';
                }
                if (format && (!provider.searchFilters?.has('format') || !provider.searchFormats)) {
                    throw new WorksServiceError('The active provider does not support format filtering.', 501, 'FILTER_NOT_SUPPORTED');
                }
                if (format && !Object.values(provider.searchFormats || {}).flat().some((item) => item.toUpperCase() === format.toUpperCase())) {
                    throw new WorksServiceError('The requested format is not supported.', 400, 'INVALID_FILTER');
                }
                const result = await service.popular(type, page, format);
                return res.json({ provider: provider.id, type, ...result });
            } catch (error) {
                return sendError(res, error);
            }
        },

        async trending(req: Request, res: Response) {
            try {
                const type = queryType(req.query.type);
                const page = positiveInteger(req.query.page, 'page', 1, 1_000_000);
                const result = await service.trending(type, page);
                return res.json({ provider: provider.id, type, ...result });
            } catch (error) {
                return sendError(res, error);
            }
        },

        async details(req: Request, res: Response) {
            try {
                const id = externalId(req.params.provider ?? '', req.params.type ?? '', req.params.id ?? '');
                return res.json(await service.details(id));
            } catch (error) {
                return sendError(res, error);
            }
        },

        async relations(req: Request, res: Response) {
            try {
                const id = externalId(req.params.provider ?? '', req.params.type ?? '', req.params.id ?? '');
                const result = await service.relations(id);
                const supportedTypes = provider.supportedTypes
                    ? [...provider.supportedTypes].filter((type) => type !== 'UNKNOWN')
                    : undefined;
                return res.json({ ...result, ...(supportedTypes ? { supportedTypes } : {}) });
            } catch (error) {
                return sendError(res, error);
            }
        },

        async recommendations(req: Request, res: Response) {
            try {
                const id = externalId(req.params.provider ?? '', req.params.type ?? '', req.params.id ?? '');
                return res.json(await service.recommendations(id));
            } catch (error) {
                return sendError(res, error);
            }
        }
    };
}
