import { CatalogCapability, CatalogProvider } from '../providers/catalogProvider';
import { ExternalId, Work, WorkFormat, WorkRelation, WorkSearchQuery, WorkSearchResult, WorkType } from '../types/work';

export type WorkQueryType = 'ALL' | 'ANIME' | 'MANGA';

function formatMatches(work: Work, format: string | undefined): boolean {
    if (!format) return true;
    const normalized = format.toUpperCase();
    const sourceFormat = work.format?.toUpperCase();
    const country = work.origin?.countryCode?.toUpperCase();
    if (normalized === 'MANHWA') return work.type === 'MANGA' && sourceFormat === 'MANGA' && country === 'KR';
    if (normalized === 'MANHUA') return work.type === 'MANGA' && sourceFormat === 'MANGA' && country === 'CN';
    if (normalized === 'MANGA') return work.type === 'MANGA' && sourceFormat === 'MANGA' && country === 'JP';
    if (normalized === 'NOVEL') return work.type === 'MANGA' && sourceFormat === 'NOVEL';
    if (normalized === 'ONE_SHOT') return work.type === 'MANGA' && sourceFormat === 'ONE_SHOT';
    return sourceFormat === normalized;
}

export class WorksServiceError extends Error {
    readonly statusCode: number;
    readonly code: string;

    constructor(message: string, statusCode: number, code: string) {
        super(message);
        this.name = 'WorksServiceError';
        this.statusCode = statusCode;
        this.code = code;
    }
}

function requireCapability(provider: CatalogProvider, capability: CatalogCapability, operation: unknown, label: string) {
    if (!provider.capabilities.has(capability) || typeof operation !== 'function') {
        throw new WorksServiceError(`Provider does not support ${label}.`, 501, 'CAPABILITY_NOT_SUPPORTED');
    }
}

function supportsType(provider: CatalogProvider, type: WorkType): boolean {
    if (type === 'UNKNOWN') return false;
    if (provider.supportedTypes) return provider.supportedTypes.has(type);
    const declaresTypeSearch = provider.capabilities.has('anime-search') || provider.capabilities.has('manga-search');
    return !declaresTypeSearch || provider.capabilities.has(type === 'ANIME' ? 'anime-search' : 'manga-search');
}

function validateExternalId(provider: CatalogProvider, externalId: ExternalId) {
    if (!externalId.provider || externalId.provider !== provider.id) {
        throw new WorksServiceError('The requested provider is not available.', 404, 'PROVIDER_NOT_AVAILABLE');
    }
    if (externalId.contentType !== 'ANIME' && externalId.contentType !== 'MANGA') {
        throw new WorksServiceError('The content type must be ANIME or MANGA.', 400, 'INVALID_CONTENT_TYPE');
    }
    if (!externalId.value || externalId.value.length > 128) {
        throw new WorksServiceError('The external ID is invalid.', 400, 'INVALID_EXTERNAL_ID');
    }
}

function identityKey(work: Work, providerId: string): string {
    const id = work.externalIds.find((item) => item.provider === providerId && item.contentType === work.type);
    if (!id?.value) {
        throw new WorksServiceError('Provider returned a work without a scoped external ID.', 502, 'INCOMPLETE_PROVIDER_RESPONSE');
    }
    return `${id.provider}:${id.contentType}:${id.value}`;
}

function interleave(anime: Work[], manga: Work[]): Work[] {
    const merged: Work[] = [];
    for (let index = 0; index < Math.max(anime.length, manga.length); index += 1) {
        const animeWork = anime[index];
        const mangaWork = manga[index];
        if (animeWork) merged.push(animeWork);
        if (mangaWork) merged.push(mangaWork);
    }
    return merged;
}

function uniqueWorks(works: Work[], providerId: string): Work[] {
    const seen = new Set<string>();
    return works.filter((work) => {
        const key = identityKey(work, providerId);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function filteredResult(result: WorkSearchResult, type: WorkType, providerId: string, format?: string): WorkSearchResult {
    for (const work of result.works) {
        if (work.type !== type) {
            throw new WorksServiceError('Provider returned a work of the wrong content type.', 502, 'INCOMPLETE_PROVIDER_RESPONSE');
        }
        identityKey(work, providerId);
    }
    const works = result.works.filter((work) => formatMatches(work, format));
    return {
        ...result,
        works,
        ...(format ? { total: null } : {})
    };
}

function resultHasNext(result: WorkSearchResult): boolean {
    return result.hasNextPage ?? false;
}

export function createWorksService(provider: CatalogProvider) {
    async function searchType(query: WorkSearchQuery, type: WorkType, limit: number): Promise<WorkSearchResult> {
        requireCapability(provider, 'search', provider.search, 'work search');
        if (!supportsType(provider, type)) {
            throw new WorksServiceError(`Provider does not support ${type.toLowerCase()} search.`, 501, 'TYPE_NOT_SUPPORTED');
        }
        const result = await provider.search({ ...query, type, perPage: limit });
        return filteredResult(result, type, provider.id, query.format);
    }

    async function combine(type: WorkQueryType, page: number, perPage: number, fetchType: (type: WorkType, page: number, limit: number) => Promise<WorkSearchResult>) {
        const supported = (['ANIME', 'MANGA'] as const).filter((item) => supportsType(provider, item));
        if (type !== 'ALL') {
            const result = await fetchType(type, page, perPage);
            return { ...result, unsupportedTypes: [] as WorkType[] };
        }
        if (!supported.length) {
            throw new WorksServiceError('Provider does not support anime or manga catalog queries.', 501, 'TYPE_NOT_SUPPORTED');
        }

        const unsupportedTypes = (['ANIME', 'MANGA'] as const).filter((item) => !supported.includes(item));
        if (supported.length === 1) {
            const result = await fetchType(supported[0]!, page, perPage);
            return { ...result, total: null, unsupportedTypes };
        }

        // A one-item global page alternates source type so neither stream loses its first item.
        if (perPage === 1) {
            const selectedType: WorkType = page % 2 === 1 ? 'ANIME' : 'MANGA';
            const sourcePage = Math.ceil(page / 2);
            const result = await fetchType(selectedType, sourcePage, 1);
            return { ...result, page, hasNextPage: resultHasNext(result), total: null, unsupportedTypes };
        }

        const perType = Math.floor(perPage / 2);
        const [anime, manga] = await Promise.all([
            fetchType('ANIME', page, perType),
            fetchType('MANGA', page, perType)
        ]);
        const works = uniqueWorks(interleave(anime.works, manga.works), provider.id);
        return {
            works,
            page,
            hasNextPage: resultHasNext(anime) || resultHasNext(manga),
            total: null,
            unsupportedTypes
        };
    }

    return {
        async search(type: WorkQueryType, query: WorkSearchQuery, perPage: number) {
            return combine(type, query.page ?? 1, perPage, (mediaType, page, limit) =>
                searchType({ ...query, page }, mediaType, limit));
        },

        async popular(type: WorkQueryType, page: number, format?: WorkFormat) {
            requireCapability(provider, 'popular', provider.getPopular, 'popular works');
            return combine(type, page, 48, async (mediaType, requestedPage) => {
                if (!supportsType(provider, mediaType)) {
                    throw new WorksServiceError(`Provider does not support ${mediaType.toLowerCase()} popularity.`, 501, 'TYPE_NOT_SUPPORTED');
                }
                const result = await provider.getPopular!.call(provider, mediaType, requestedPage, format);
                return filteredResult(result, mediaType, provider.id, format);
            });
        },

        async trending(type: WorkQueryType, page: number) {
            requireCapability(provider, 'trending', provider.getTrending, 'trending works');
            return combine(type, page, 48, async (mediaType, requestedPage) => {
                if (!supportsType(provider, mediaType)) {
                    throw new WorksServiceError(`Provider does not support ${mediaType.toLowerCase()} trends.`, 501, 'TYPE_NOT_SUPPORTED');
                }
                const result = await provider.getTrending!.call(provider, mediaType, requestedPage);
                return filteredResult(result, mediaType, provider.id);
            });
        },

        async details(externalId: ExternalId) {
            validateExternalId(provider, externalId);
            requireCapability(provider, 'details', provider.getDetails, 'work details');
            const type = externalId.contentType;
            if (!supportsType(provider, type)) {
                throw new WorksServiceError(`Provider does not support ${type.toLowerCase()} details.`, 501, 'TYPE_NOT_SUPPORTED');
            }
            const work = await provider.getDetails(externalId);
            if (!work) throw new WorksServiceError('Work was not found.', 404, 'WORK_NOT_FOUND');
            if (work.type !== type || !work.externalIds.some((id) => id.provider === externalId.provider
                && id.contentType === externalId.contentType && id.value === externalId.value)) {
                throw new WorksServiceError('Provider returned a mismatched work identity.', 502, 'INCOMPLETE_PROVIDER_RESPONSE');
            }
            return work;
        },

        async relations(externalId: ExternalId) {
            validateExternalId(provider, externalId);
            requireCapability(provider, 'relations', provider.getRelations, 'work relations');
            if (!supportsType(provider, externalId.contentType)) {
                throw new WorksServiceError(`Provider does not support ${externalId.contentType.toLowerCase()} relations.`, 501, 'TYPE_NOT_SUPPORTED');
            }
            const relations: WorkRelation[] = await provider.getRelations!.call(provider, externalId);
            for (const relation of relations) identityKey(relation.work, provider.id);
            return { provider: provider.id, source: externalId, relations };
        },

        async recommendations(externalId: ExternalId) {
            validateExternalId(provider, externalId);
            requireCapability(provider, 'recommendations', provider.getRecommendations, 'work recommendations');
            if (!supportsType(provider, externalId.contentType)) {
                throw new WorksServiceError(`Provider does not support ${externalId.contentType.toLowerCase()} recommendations.`, 501, 'TYPE_NOT_SUPPORTED');
            }
            const recommendations = await provider.getRecommendations!.call(provider, externalId);
            for (const work of recommendations) identityKey(work, provider.id);
            return { provider: provider.id, source: externalId, recommendations };
        }
    };
}
