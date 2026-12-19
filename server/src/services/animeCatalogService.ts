import { CatalogCapability, CatalogProvider } from '../providers/catalogProvider';
import { ExternalId, Work, WorkRelation } from '../types/work';

export interface AnimeListItem {
    id: number;
    title: string;
    image: string;
}

export interface AnimeDetail {
    id: number;
    title: string;
    titleEnglish: string | null;
    image: string;
    synopsis: string;
    episodes: number | null;
    score: number | null;
    genres: string[];
    status: string | null;
    rating: string | null;
    season: string | null;
    year: number | null;
    studios: string[];
}

export interface AnimeRelation extends AnimeListItem {
    relationType: string;
    format: string | null;
}

export class CatalogServiceError extends Error {
    readonly statusCode: number;

    constructor(message: string, statusCode: number) {
        super(message);
        this.name = 'CatalogServiceError';
        this.statusCode = statusCode;
    }
}

function getAnimeExternalId(work: Work): ExternalId | undefined {
    return work.externalIds.find((externalId) => externalId.contentType === 'ANIME');
}

function toLegacyListItem(work: Work): AnimeListItem {
    if (work.type !== 'ANIME') {
        throw new CatalogServiceError('Catalog provider returned non-anime content from an anime endpoint.', 502);
    }

    const externalId = getAnimeExternalId(work) || work.externalIds[0];
    const id = externalId ? Number(externalId.value) : NaN;

    if (!Number.isFinite(id)) {
        throw new CatalogServiceError('Catalog provider returned an anime without a numeric external ID.', 502);
    }

    return { id, title: work.title, image: work.coverImage || '' };
}

function toLegacyDetail(work: Work): AnimeDetail {
    const item = toLegacyListItem(work);
    return {
        ...item,
        titleEnglish: work.alternativeTitles?.[0] || null,
        synopsis: work.synopsis || 'No synopsis available.',
        episodes: work.anime?.episodes ?? null,
        ...(work.anime?.durationMinutes != null ? { duration: work.anime.durationMinutes } : {}),
        score: work.score ?? null,
        genres: work.genres || [],
        status: work.status || null,
        rating: null,
        season: work.anime?.season ?? null,
        year: work.anime?.year ?? null,
        studios: work.anime?.studios || []
    };
}

function toLegacyRelation(relation: WorkRelation): AnimeRelation {
    return {
        ...toLegacyListItem(relation.work),
        relationType: relation.relationType,
        format: relation.work.format && relation.work.format !== 'UNKNOWN' ? relation.work.format : null
    };
}

function animeId(provider: CatalogProvider, id: string): ExternalId {
    return { provider: provider.id, contentType: 'ANIME', value: id };
}

function requireOperation<T extends (...args: any[]) => any>(
    provider: CatalogProvider,
    capability: CatalogCapability,
    operation: T | undefined,
    label: string
): T {
    if (!provider.capabilities.has(capability) || !operation) {
        throw new CatalogServiceError(`Catalog provider does not support ${label}.`, 501);
    }
    return operation;
}

export function createAnimeCatalogService(provider: CatalogProvider) {
    return {
        async fetchPopularAnime() {
            const result = await requireOperation(provider, 'popular', provider.getPopular, 'popular anime')
                .call(provider, 'ANIME');
            return result.works.filter((work) => work.type === 'ANIME').map(toLegacyListItem);
        },

        async fetchSeasonAnime() {
            const result = await requireOperation(provider, 'seasonal', provider.getSeasonal, 'seasonal anime')
                .call(provider, 'ANIME');
            return result.works.filter((work) => work.type === 'ANIME').map(toLegacyListItem);
        },

        async fetchUpcomingAnime() {
            const result = await requireOperation(provider, 'upcoming', provider.getUpcoming, 'upcoming anime')
                .call(provider, 'ANIME');
            return result.works.filter((work) => work.type === 'ANIME').map(toLegacyListItem);
        },

        async fetchAnimeById(id: string) {
            const work = await provider.getDetails(animeId(provider, id));
            if (!work) throw new CatalogServiceError('Anime detail was not found in catalog provider.', 404);
            if (work.type !== 'ANIME') throw new CatalogServiceError('Catalog provider returned a non-anime work.', 502);
            return toLegacyDetail(work);
        },

        async fetchAnimeRelations(id: string) {
            const relations = await requireOperation(provider, 'relations', provider.getRelations, 'anime relations').call(
                provider,
                animeId(provider, id)
            );
            return relations
                .filter((relation) => relation.work.type === 'ANIME')
                .map(toLegacyRelation);
        },

        async fetchAnimeRecommendations(id: string) {
            const recommendations = await requireOperation(
                provider,
                'recommendations',
                provider.getRecommendations,
                'anime recommendations'
            ).call(
                provider, animeId(provider, id));
            return recommendations.map((work) => ({
                ...toLegacyListItem(work),
                votes: work.votes ?? null,
                fallback: work.fallback ?? false
            }));
        },

        async searchAnime(query: string, genre = '', page = 1) {
            const result = await provider.search({
                query,
                type: 'ANIME',
                ...(genre ? { genres: [genre] } : {}),
                page
            });
            return result.works.filter((work) => work.type === 'ANIME').map(toLegacyListItem);
        }
    };
}

