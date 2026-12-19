import {
    fetchAniListWork,
    fetchAniListWorkRecommendations,
    fetchAniListWorkRelations,
    fetchAnimeById,
    fetchAnimeRecommendations,
    fetchWorkRelations,
    fetchPopularAnime,
    fetchSeasonAnime,
    fetchUpcomingAnime,
    searchAniListWorks,
    searchAnime,
    fetchPopularWorks,
    fetchTrendingWorks
} from '../services/animeService';
import { AnimeDetail, AnimeListItem } from '../services/animeService';
import { CatalogCapability, CatalogProvider, CatalogRecommendation } from './catalogProvider';
import { ExternalId, Work, WorkFormat, WorkRelation, WorkSearchQuery, WorkSearchResult, WorkType } from '../types/work';

const READING_FORMATS: readonly WorkFormat[] = ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'];
const BASE_CAPABILITIES: ReadonlySet<CatalogCapability> = new Set([
    'search', 'details', 'relations', 'recommendations', 'popular', 'seasonal', 'upcoming',
    'anime-details', 'anime-search'
]);

export interface AniListAnimeOperations {
    search: typeof searchAnime;
    details: typeof fetchAnimeById;
    relations: typeof fetchWorkRelations;
    recommendations: typeof fetchAnimeRecommendations;
    popular: typeof fetchPopularAnime;
    seasonal: typeof fetchSeasonAnime;
    upcoming: typeof fetchUpcomingAnime;
    workSearch?: typeof searchAniListWorks;
    workDetails?: typeof fetchAniListWork;
    workRelations?: typeof fetchAniListWorkRelations;
    workRecommendations?: typeof fetchAniListWorkRecommendations;
    workPopular?: typeof fetchPopularWorks;
    trending?: typeof fetchTrendingWorks;
}

function externalId(id: number | string, type: WorkType = 'ANIME'): ExternalId {
    return { provider: 'anilist', contentType: type, value: String(id) };
}

function listItemToWork(item: AnimeListItem): Work {
    return {
        externalIds: [externalId(item.id)], type: 'ANIME', format: 'UNKNOWN',
        title: item.title, coverImage: item.image || null
    };
}

function detailToWork(detail: AnimeDetail): Work {
    return {
        ...listItemToWork({ id: detail.id, title: detail.title, image: detail.image }),
        alternativeTitles: detail.titleEnglish ? [detail.titleEnglish] : [],
        synopsis: detail.synopsis || null, genres: detail.genres, status: detail.status, score: detail.score,
        anime: {
            episodes: detail.episodes,
            ...(detail.duration !== undefined ? { durationMinutes: detail.duration } : {}),
            season: detail.season, year: detail.year, studios: detail.studios
        }
    };
}

function fromLegacyRecommendation(item: { id: number; title: string; image: string; votes?: number | null; fallback?: boolean }): CatalogRecommendation {
    return {
        ...listItemToWork(item),
        ...(item.votes !== undefined ? { votes: item.votes } : {}),
        ...(item.fallback !== undefined ? { fallback: item.fallback } : {})
    };
}

function legacyResult(items: AnimeListItem[], page = 1): WorkSearchResult {
    return { works: items.map(listItemToWork), page, hasNextPage: false };
}

/** The public adapter can expose reading support without enabling real reading queries by default. */
export function createAniListProvider(
    operations: AniListAnimeOperations,
    readingEnabled = false
): CatalogProvider {
    const capabilities = new Set(BASE_CAPABILITIES);
    if (readingEnabled) {
        capabilities.add('manga-details');
        capabilities.add('manga-search');
        if (operations.trending) capabilities.add('trending');
    }

    return {
        id: 'anilist',
        capabilities,
        supportedTypes: new Set<WorkType>(readingEnabled ? ['ANIME', 'MANGA'] : ['ANIME']),
        searchFilters: new Set(readingEnabled ? ['genre', 'format', 'status'] : ['genre']),
        ...(readingEnabled ? {
            searchFormats: { ANIME: ['TV', 'TV_SHORT', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC'], MANGA: READING_FORMATS }
        } : {}),

        async search(query: WorkSearchQuery) {
            if (query.type === 'MANGA' && !readingEnabled) return { works: [], page: query.page || 1, hasNextPage: false };
            if (readingEnabled && operations.workSearch) return operations.workSearch(query);
            if (query.type === 'MANGA') return { works: [], page: query.page || 1, hasNextPage: false };
            const items = await operations.search(query.query || '', query.genres?.[0] || '', query.page || 1);
            return legacyResult(items, query.page || 1);
        },

        async getDetails(id: ExternalId) {
            if (id.provider !== 'anilist') return null;
            if (id.contentType === 'MANGA' && !readingEnabled) return null;
            if (readingEnabled && operations.workDetails) return operations.workDetails(id);
            if (id.contentType !== 'ANIME') return null;
            return detailToWork(await operations.details(id.value));
        },

        async getRelations(id: ExternalId): Promise<WorkRelation[]> {
            if (id.provider !== 'anilist') return [];
            if (id.contentType === 'MANGA' && !readingEnabled) return [];
            if (readingEnabled && operations.workRelations) return operations.workRelations(id);
            return id.contentType === 'ANIME' ? operations.relations(id.value) : [];
        },

        async getRecommendations(id: ExternalId): Promise<CatalogRecommendation[]> {
            if (id.provider !== 'anilist') return [];
            if (id.contentType === 'MANGA' && !readingEnabled) return [];
            if (readingEnabled && operations.workRecommendations) return operations.workRecommendations(id);
            return id.contentType === 'ANIME'
                ? (await operations.recommendations(id.value)).map(fromLegacyRecommendation)
                : [];
        },

        async getPopular(type: WorkType, page = 1, format?: WorkFormat) {
            if (type === 'MANGA' && !readingEnabled) return { works: [], page, hasNextPage: false };
            if (readingEnabled && operations.workPopular) return operations.workPopular(type, page, format);
            if (type !== 'ANIME' || page !== 1 || format) return { works: [], page, hasNextPage: false };
            return legacyResult(await operations.popular(), page);
        },

        async getTrending(type: WorkType, page = 1) {
            if (type === 'MANGA' && !readingEnabled) return { works: [], page, hasNextPage: false };
            if (readingEnabled && operations.trending) return operations.trending(type, page);
            return { works: [], page, hasNextPage: false };
        },

        async getSeasonal(type: WorkType) {
            return type === 'ANIME' ? legacyResult(await operations.seasonal()) : { works: [], page: 1, hasNextPage: false };
        },

        async getUpcoming(type: WorkType) {
            return type === 'ANIME' ? legacyResult(await operations.upcoming()) : { works: [], page: 1, hasNextPage: false };
        }
    };
}

export const anilistProvider = createAniListProvider({
    search: searchAnime,
    details: fetchAnimeById,
    relations: fetchWorkRelations,
    recommendations: fetchAnimeRecommendations,
    popular: fetchPopularAnime,
    seasonal: fetchSeasonAnime,
    upcoming: fetchUpcomingAnime,
    workSearch: searchAniListWorks,
    workDetails: fetchAniListWork,
    workRelations: fetchAniListWorkRelations,
    workRecommendations: fetchAniListWorkRecommendations,
    workPopular: fetchPopularWorks,
    trending: fetchTrendingWorks
}, process.env.ANILIST_READING_ENABLED === 'true');
