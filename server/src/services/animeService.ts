import axios from 'axios';
import type { ExternalId, Work, WorkFormat, WorkRelation, WorkSearchQuery, WorkSearchResult, WorkType } from '../types/work';

export type AnimeListItem = {
    id: number;
    title: string;
    image: string;
};

export type AnimeDetail = {
    id: number;
    title: string;
    titleEnglish: string | null;
    image: string;
    synopsis: string;
    episodes: number | null;
    duration?: number | null;
    score: number | null;
    genres: string[];
    status: string | null;
    rating: string | null;
    season: string | null;
    year: number | null;
    studios: string[];
};

export type AnimeRelation = AnimeListItem & {
    relationType: string;
    format: string | null;
};

type CacheEntry<T> = {
    expiresAt: number;
    value: T;
};

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const REQUEST_TIMEOUT_MS = 5000;
const LIST_CACHE_TTL_MS = 5 * 60 * 1000;
const DETAIL_CACHE_TTL_MS = 10 * 60 * 1000;
const STALE_CACHE_TTL_MS = 60 * 60 * 1000;

const cache = new Map<string, CacheEntry<unknown>>();

export class UpstreamApiError extends Error {
    public readonly statusCode: number;

    constructor(message: string, statusCode = 502) {
        super(message);
        this.name = 'UpstreamApiError';
        this.statusCode = statusCode;
    }
}

function getCachedValue<T>(key: string): T | null {
    const entry = cache.get(key);

    if (!entry) {
        return null;
    }

    if (entry.expiresAt < Date.now()) {
        cache.delete(key);
        return null;
    }

    return entry.value as T;
}

function getStaleCachedValue<T>(key: string): T | null {
    const entry = cache.get(key);

    if (!entry) {
        return null;
    }

    if (entry.expiresAt + STALE_CACHE_TTL_MS < Date.now()) {
        cache.delete(key);
        return null;
    }

    return entry.value as T;
}

function setCachedValue<T>(key: string, value: T, ttlMs: number) {
    cache.set(key, {
        value,
        expiresAt: Date.now() + ttlMs
    });
}

async function requestAniList<T>(query: string, variables: Record<string, unknown> = {}) {
    try {
        const response = await axios.post<{ data?: T; errors?: unknown[] }>(
            ANILIST_GRAPHQL_URL,
            { query, variables },
            {
                timeout: REQUEST_TIMEOUT_MS,
                headers: { Accept: 'application/json' }
            }
        );

        if (response.data.errors?.length) {
            const firstError = response.data.errors[0] as { message?: string } | undefined;
            throw new UpstreamApiError(
                `AniList GraphQL error: ${firstError?.message || 'unknown error'}`,
                502
            );
        }

        return response.data.data as T;
    } catch (error) {
        if (error instanceof UpstreamApiError) {
            throw error;
        }

        if (axios.isAxiosError(error)) {
            const statusCode = error.response?.status ?? (error.code === 'ECONNABORTED' ? 504 : 502);
            const message = error.code === 'ECONNABORTED'
                ? 'AniList timeout while requesting data.'
                : 'AniList request failed.';

            throw new UpstreamApiError(message, statusCode);
        }

        throw new UpstreamApiError('Unexpected AniList error.', 502);
    }
}

function stripHtml(value: unknown) {
    return typeof value === 'string' ? value.replace(/<[^>]*>/g, '').trim() : '';
}

function mapMediaListItem(anime: any): AnimeListItem {
    return {
        id: anime.id || anime.idMal,
        title: anime.title?.english || anime.title?.romaji || anime.title?.native || 'Untitled anime',
        image: anime.coverImage?.large || anime.coverImage?.medium || ''
    };
}

export function mapAniListListResponse(payload: any): AnimeListItem[] {
    const media = payload?.Page?.media || payload?.data?.Page?.media;

    if (!Array.isArray(media)) {
        throw new UpstreamApiError('Invalid AniList list response structure', 502);
    }

    return media.map(mapMediaListItem);
}

export function mapAniListDetailResponse(payload: any): AnimeDetail {
    const anime = payload?.Media || payload?.data?.Media;

    if (!anime) {
        throw new UpstreamApiError('Anime detail was not found in AniList', 404);
    }

    return {
        id: anime.id || anime.idMal,
        title: anime.title?.romaji || anime.title?.english || anime.title?.native || 'Untitled anime',
        titleEnglish: anime.title?.english || null,
        image: anime.coverImage?.large || anime.coverImage?.medium || '',
        synopsis: stripHtml(anime.description) || 'No synopsis available.',
        episodes: anime.episodes || null,
        ...(typeof anime.duration === 'number' ? { duration: anime.duration } : {}),
        score: typeof anime.averageScore === 'number' ? anime.averageScore / 10 : null,
        genres: Array.isArray(anime.genres) ? anime.genres : [],
        status: anime.status || null,
        rating: null,
        season: anime.season ? anime.season.toLowerCase() : null,
        year: anime.startDate?.year || null,
        studios: anime.studios?.nodes?.map((studio: any) => studio.name).filter(Boolean) || []
    };
}

export function mapAniListRecommendationsResponse(payload: any) {
    const recommendations = payload?.Media?.recommendations?.nodes
        || payload?.data?.Media?.recommendations?.nodes;

    if (!Array.isArray(recommendations)) {
        throw new UpstreamApiError('Invalid AniList recommendations response structure', 502);
    }

    return recommendations
        .filter((recommendation: any) => recommendation.mediaRecommendation)
        .map((recommendation: any) => ({
            id: recommendation.mediaRecommendation.id || recommendation.mediaRecommendation.idMal,
            title: recommendation.mediaRecommendation.title?.english
                || recommendation.mediaRecommendation.title?.romaji
                || recommendation.mediaRecommendation.title?.native
                || 'Untitled anime',
            image: recommendation.mediaRecommendation.coverImage?.large
                || recommendation.mediaRecommendation.coverImage?.medium
                || '',
            votes: recommendation.rating || null,
            fallback: false
        }));
}

export function mapAniListRelationsResponse(payload: any): AnimeRelation[] {
    const relations = payload?.Media?.relations?.edges
        || payload?.data?.Media?.relations?.edges;

    if (!Array.isArray(relations)) {
        throw new UpstreamApiError('Invalid AniList relations response structure', 502);
    }

    return relations
        .filter((relation: any) => relation.node?.type === 'ANIME')
        .map((relation: any) => ({
            id: relation.node.id,
            title: relation.node.title?.english
                || relation.node.title?.romaji
                || relation.node.title?.native
                || 'Untitled anime',
            image: relation.node.coverImage?.large
                || relation.node.coverImage?.medium
                || '',
            relationType: relation.relationType || 'RELATED',
            format: relation.node.format || null
        }));
}

export function mapAniListWorkRelationsResponse(payload: any): WorkRelation[] {
    const relations = payload?.Media?.relations?.edges
        || payload?.data?.Media?.relations?.edges;

    if (!Array.isArray(relations)) {
        throw new UpstreamApiError('Invalid AniList relations response structure', 502);
    }

    return relations
        .filter((relation: any) => relation.node?.type === 'ANIME' || relation.node?.type === 'MANGA')
        .map((relation: any) => ({
            relationType: relation.relationType || 'UNKNOWN',
            work: mapAniListWork(relation.node)
        } satisfies WorkRelation));
}

function fuzzyDate(value: any): string | null {
    if (!value || typeof value !== 'object') return null;
    const { year, month, day } = value;
    if (!year) return null;
    if (month == null) return String(year);
    const monthValue = String(month).padStart(2, '0');
    return day == null ? `${year}-${monthValue}` : `${year}-${monthValue}-${String(day).padStart(2, '0')}`;
}

/** AnimeRep presentation grouping is derived from AniList format + country; source values remain unchanged. */
export function aniListPresentationFormat(format: unknown, countryOfOrigin: unknown): WorkFormat {
    const sourceFormat = typeof format === 'string' ? format.toUpperCase() : 'UNKNOWN';
    const country = typeof countryOfOrigin === 'string' ? countryOfOrigin.toUpperCase() : '';
    if (sourceFormat === 'MANGA') {
        if (country === 'KR') return 'MANHWA';
        if (country === 'CN') return 'MANHUA';
        if (country === 'JP') return 'MANGA';
    }
    if (sourceFormat === 'NOVEL') return 'NOVEL';
    if (sourceFormat === 'ONE_SHOT') return 'ONE_SHOT';
    return sourceFormat;
}

export function mapAniListWork(media: any): Work {
    const type: WorkType = media?.type === 'ANIME' ? 'ANIME' : 'MANGA';
    const id = media?.id;
    const title = media?.title?.english || media?.title?.romaji || media?.title?.native || 'Untitled work';
    const countryCode = typeof media?.countryOfOrigin === 'string' ? media.countryOfOrigin : null;
    const staff = Array.isArray(media?.staff?.edges) ? media.staff.edges : [];
    const authors = new Set<string>();
    const illustrators = new Set<string>();
    for (const edge of staff) {
        const role = typeof edge?.role === 'string' ? edge.role.toLowerCase() : '';
        const name = edge?.node?.name?.full;
        if (typeof name !== 'string' || !name.trim()) continue;
        if (role.includes('story') || role.includes('原作') || role.includes('original')) authors.add(name.trim());
        if (role.includes('art') || role.includes('illustrat') || role.includes('作画')) illustrators.add(name.trim());
    }
    const work: Work = {
        externalIds: Number.isSafeInteger(id) ? [{ provider: 'anilist', contentType: type, value: String(id) }] : [],
        type,
        format: typeof media?.format === 'string' ? media.format : 'UNKNOWN',
        ...(countryCode ? { origin: { countryCode } } : {}),
        title,
        alternativeTitles: [...new Set([media?.title?.english, media?.title?.native, ...(Array.isArray(media?.synonyms) ? media.synonyms : [])]
            .filter((value): value is string => typeof value === 'string' && value.trim().length > 0 && value !== title))],
        coverImage: media?.coverImage?.extraLarge || media?.coverImage?.large || media?.coverImage?.medium || null,
        bannerImage: typeof media?.bannerImage === 'string' ? media.bannerImage : null,
        synopsis: stripHtml(media?.description) || null,
        genres: Array.isArray(media?.genres) ? media.genres.filter((value: unknown): value is string => typeof value === 'string') : [],
        tags: Array.isArray(media?.tags) ? media.tags.map((tag: any) => tag?.name).filter((value: unknown): value is string => typeof value === 'string') : [],
        status: typeof media?.status === 'string' ? media.status : null,
        score: typeof media?.averageScore === 'number' ? media.averageScore / 10 : null,
        popularity: typeof media?.popularity === 'number' ? media.popularity : null
    };
    if (type === 'ANIME') {
        work.anime = {
            ...(typeof media?.episodes === 'number' || media?.episodes === null ? { episodes: media.episodes } : {}),
            ...(typeof media?.duration === 'number' || media?.duration === null ? { durationMinutes: media.duration } : {}),
            ...(typeof media?.season === 'string' ? { season: media.season.toLowerCase() } : {}),
            ...(typeof media?.startDate?.year === 'number' ? { year: media.startDate.year } : {}),
            studios: Array.isArray(media?.studios?.nodes) ? media.studios.nodes.map((studio: any) => studio?.name).filter((value: unknown): value is string => typeof value === 'string') : [],
            airingStart: fuzzyDate(media?.startDate),
            airingEnd: fuzzyDate(media?.endDate)
        };
    } else {
        work.manga = {
            ...(typeof media?.chapters === 'number' || media?.chapters === null ? { chapters: media.chapters } : {}),
            ...(typeof media?.volumes === 'number' || media?.volumes === null ? { volumes: media.volumes } : {}),
            authors: [...authors],
            illustrators: [...illustrators],
            publishingStart: fuzzyDate(media?.startDate),
            publishingEnd: fuzzyDate(media?.endDate)
        };
    }
    return work;
}

const WORK_FIELDS = `
    id idMal type format countryOfOrigin
    title { romaji english native }
    synonyms
    coverImage { extraLarge large medium }
    bannerImage
    description(asHtml: false)
    status startDate { year month day } endDate { year month day }
    averageScore popularity trending genres
    tags { name }
    episodes duration season
    chapters volumes
    studios { nodes { name } }
    staff { edges { role node { name { full } } } }
`;

export interface AniListWorkOperations {
    search(query: WorkSearchQuery): Promise<WorkSearchResult>;
    details(id: ExternalId): Promise<Work | null>;
    relations(id: ExternalId): Promise<WorkRelation[]>;
    recommendations(id: ExternalId): Promise<Work[]>;
    popular(type: WorkType, page?: number, format?: WorkFormat): Promise<WorkSearchResult>;
    trending(type: WorkType, page?: number): Promise<WorkSearchResult>;
}

function readingFormatFilter(format: WorkFormat | undefined) {
    if (format === 'MANHWA') return { format: 'MANGA', countryOfOrigin: 'KR' };
    if (format === 'MANHUA') return { format: 'MANGA', countryOfOrigin: 'CN' };
    if (format === 'MANGA') return { format: 'MANGA', countryOfOrigin: 'JP' };
    if (format === 'NOVEL') return { format: 'NOVEL' };
    if (format === 'ONE_SHOT') return { format: 'ONE_SHOT' };
    return format ? { format } : {};
}

function mapWorkPage(payload: any, page: number): WorkSearchResult {
    const media = payload?.Page?.media;
    if (!Array.isArray(media)) throw new UpstreamApiError('Invalid AniList works response structure.', 502);
    return {
        works: media.map(mapAniListWork),
        page,
        hasNextPage: Boolean(payload?.Page?.pageInfo?.hasNextPage),
        total: typeof payload?.Page?.pageInfo?.total === 'number' ? payload.Page.pageInfo.total : null
    };
}

export async function searchAniListWorks(query: WorkSearchQuery): Promise<WorkSearchResult> {
    const type = query.type === 'MANGA' ? 'MANGA' : 'ANIME';
    const page = Math.max(1, Math.floor(query.page || 1));
    const perPage = Math.min(50, Math.max(1, Math.floor(query.perPage || 24)));
    const request = buildAniListSearchRequest({ ...query, type, page, perPage });
    const cacheKey = `works-search:${JSON.stringify({ ...query, page, perPage })}`;
    return getCachedOrFetch(cacheKey, LIST_CACHE_TTL_MS, async () => {
        const payload = await requestAniList<any>(request.query, request.variables);
        return mapWorkPage(payload, page);
    });
}

export function buildAniListSearchRequest(query: WorkSearchQuery & { type: WorkType }): { query: string; variables: Record<string, unknown> } {
    const formatFilters = query.type === 'MANGA' ? readingFormatFilter(query.format) : (query.format ? { format: query.format } : {});
    return {
        query: `
            query ($page: Int!, $perPage: Int!, $type: MediaType!, $search: String, $genres: [String], $status: MediaStatus, $format: MediaFormat, $country: CountryCode, $sort: [MediaSort]!) {
                Page(page: $page, perPage: $perPage) {
                    pageInfo { total currentPage hasNextPage }
                    media(type: $type, search: $search, genre_in: $genres, status: $status, format: $format, countryOfOrigin: $country, sort: $sort) {
                        ${WORK_FIELDS}
                    }
                }
            }
        `,
        variables: {
            page: query.page || 1, perPage: query.perPage || 24, type: query.type,
            ...(query.query?.trim() ? { search: query.query.trim() } : {}),
            ...(query.genres?.length ? { genres: query.genres } : {}),
            ...(query.status ? { status: query.status } : {}),
            ...(formatFilters.format ? { format: formatFilters.format } : {}),
            ...(formatFilters.countryOfOrigin ? { country: formatFilters.countryOfOrigin } : {}),
            sort: ['POPULARITY_DESC']
        }
    };
}

export async function fetchAniListWork(id: ExternalId): Promise<Work | null> {
    if (id.provider !== 'anilist' || (id.contentType !== 'ANIME' && id.contentType !== 'MANGA') || !/^\d+$/.test(id.value) || !Number.isSafeInteger(Number(id.value))) return null;
    const cacheKey = `work:${id.contentType}:${id.value}`;
    return getCachedOrFetch(cacheKey, DETAIL_CACHE_TTL_MS, async () => {
        const payload = await requestAniList<any>(`query ($id: Int!, $type: MediaType!) { Media(id: $id, type: $type) { ${WORK_FIELDS} } }`, {
            id: Number(id.value), type: id.contentType
        });
        if (!payload?.Media) throw new UpstreamApiError('Work detail was not found in AniList.', 404);
        return mapAniListWork(payload.Media);
    });
}

export async function fetchAniListWorkRelations(id: ExternalId): Promise<WorkRelation[]> {
    const source = await fetchAniListWorkWithEdges(id, 'relations');
    const edges = source?.relations?.edges;
    if (!Array.isArray(edges)) return [];
    return edges.filter((edge: any) => edge?.node?.type === 'ANIME' || edge?.node?.type === 'MANGA')
        .map((edge: any) => ({ relationType: edge.relationType || 'UNKNOWN', work: mapAniListWork(edge.node) }));
}

export async function fetchAniListWorkRecommendations(id: ExternalId): Promise<Work[]> {
    const source = await fetchAniListWorkWithEdges(id, 'recommendations');
    const nodes = source?.recommendations?.nodes;
    if (!Array.isArray(nodes)) return [];
    return nodes.map((item: any) => item?.mediaRecommendation)
        .filter((media: any) => media?.type === 'ANIME' || media?.type === 'MANGA')
        .map(mapAniListWork);
}

async function fetchAniListWorkWithEdges(id: ExternalId, kind: 'relations' | 'recommendations'): Promise<any | null> {
    if (id.provider !== 'anilist' || !/^\d+$/.test(id.value) || !Number.isSafeInteger(Number(id.value))) return null;
    return getCachedOrFetch(`work:${id.contentType}:${id.value}:${kind}`, DETAIL_CACHE_TTL_MS, async () => {
        const selection = kind === 'relations'
            ? `relations { edges { relationType node { ${WORK_FIELDS} } } }`
            : `recommendations(sort: RATING_DESC, perPage: 20) { nodes { rating mediaRecommendation { ${WORK_FIELDS} } } }`;
        const payload = await requestAniList<any>(`query ($id: Int!, $type: MediaType!) { Media(id: $id, type: $type) { ${selection} } }`, {
            id: Number(id.value), type: id.contentType
        });
        return payload?.Media ?? null;
    });
}

async function fetchAniListRanked(type: WorkType, page: number, sort: 'POPULARITY_DESC' | 'TRENDING_DESC', format?: WorkFormat): Promise<WorkSearchResult> {
    const requestedType = type === 'MANGA' ? 'MANGA' : 'ANIME';
    const pageNumber = Math.max(1, Math.floor(page || 1));
    const perPage = 24;
    const formatFilters = requestedType === 'MANGA' ? readingFormatFilter(format) : (format ? { format } : {});
    const cacheKey = `works-rank:${requestedType}:${pageNumber}:${sort}:${format || ''}`;
    return getCachedOrFetch(cacheKey, LIST_CACHE_TTL_MS, async () => {
    const payload = await requestAniList<any>(`
        query ($page: Int!, $perPage: Int!, $type: MediaType!, $format: MediaFormat, $country: CountryCode, $sort: [MediaSort]!) {
            Page(page: $page, perPage: $perPage) {
                pageInfo { total currentPage hasNextPage }
                media(type: $type, format: $format, countryOfOrigin: $country, sort: $sort) { ${WORK_FIELDS} }
            }
        }
    `, {
        page: pageNumber, perPage, type: requestedType,
        ...(formatFilters.format ? { format: formatFilters.format } : {}),
        ...(formatFilters.countryOfOrigin ? { country: formatFilters.countryOfOrigin } : {}),
        sort: [sort]
    });
    return mapWorkPage(payload, pageNumber);
    });
}

export const fetchPopularWorks = (type: WorkType, page = 1, format?: WorkFormat) => fetchAniListRanked(type, page, 'POPULARITY_DESC', format);
export const fetchTrendingWorks = (type: WorkType, page = 1) => fetchAniListRanked(type, page, 'TRENDING_DESC');

function getCurrentSeason() {
    const month = new Date().getMonth() + 1;

    if (month <= 3) return 'WINTER';
    if (month <= 6) return 'SPRING';
    if (month <= 9) return 'SUMMER';
    return 'FALL';
}

function getTodayAsAniListDate() {
    const today = new Date();
    return today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
}

async function getCachedOrFetch<T>(
    cacheKey: string,
    ttlMs: number,
    fetcher: () => Promise<T>
) {
    const cachedValue = getCachedValue<T>(cacheKey);

    if (cachedValue) {
        return cachedValue;
    }

    try {
        const value = await fetcher();
        setCachedValue(cacheKey, value, ttlMs);
        return value;
    } catch (error) {
        const staleValue = getStaleCachedValue<T>(cacheKey);

        if (staleValue) {
            return staleValue;
        }

        throw error;
    }
}

async function fetchList(kind: 'popular' | 'season' | 'upcoming') {
    const commonFields = `
        id
        idMal
        title { romaji english native }
        coverImage { large medium }
    `;

    if (kind === 'season') {
        const payload = await requestAniList<any>(`
            query ($page: Int!, $season: MediaSeason!, $seasonYear: Int!, $sort: [MediaSort]!) {
                Page(page: $page, perPage: 12) {
                    media(type: ANIME, season: $season, seasonYear: $seasonYear, sort: $sort) {
                        ${commonFields}
                    }
                }
            }
        `, {
            page: 1,
            season: getCurrentSeason(),
            seasonYear: new Date().getFullYear(),
            sort: ['POPULARITY_DESC']
        });

        return mapAniListListResponse(payload);
    }

    if (kind === 'upcoming') {
        const payload = await requestAniList<any>(`
            query ($page: Int!, $status: MediaStatus!, $startDate: FuzzyDateInt!, $sort: [MediaSort]!) {
                Page(page: $page, perPage: 12) {
                    media(type: ANIME, status: $status, startDate_greater: $startDate, sort: $sort) {
                        ${commonFields}
                    }
                }
            }
        `, {
            page: 1,
            status: 'NOT_YET_RELEASED',
            startDate: getTodayAsAniListDate(),
            sort: ['START_DATE']
        });

        return mapAniListListResponse(payload);
    }

    const payload = await requestAniList<any>(`
        query ($page: Int!, $sort: [MediaSort]!) {
            Page(page: $page, perPage: 12) {
                media(type: ANIME, sort: $sort) {
                    ${commonFields}
                }
            }
        }
    `, {
        page: 1,
        sort: ['POPULARITY_DESC']
    });

    return mapAniListListResponse(payload);
}

export async function fetchPopularAnime() {
    return getCachedOrFetch('popular', LIST_CACHE_TTL_MS, () => fetchList('popular'));
}

export async function fetchSeasonAnime() {
    return getCachedOrFetch('season-now', LIST_CACHE_TTL_MS, () => fetchList('season'));
}

export async function fetchUpcomingAnime() {
    return getCachedOrFetch('season-upcoming', LIST_CACHE_TTL_MS, () => fetchList('upcoming'));
}

const DETAIL_QUERY = `
    fragment AnimeDetailFields on Media {
        id
        idMal
        title { romaji english native }
        coverImage { large medium }
        description(asHtml: false)
        episodes
        duration
        averageScore
        genres
        status
        season
        startDate { year }
        studios { nodes { name } }
    }

    query ($id: Int!) {
        Media(id: $id, type: ANIME) { ...AnimeDetailFields }
    }
`;

async function fetchDetailPayload(id: string) {
    return requestAniList<any>(DETAIL_QUERY, {
        id: Number(id)
    });
}

export async function fetchAnimeById(id: string) {
    return getCachedOrFetch(`anime-${id}`, DETAIL_CACHE_TTL_MS, async () => {
        const payload = await fetchDetailPayload(id);
        const selectedAnime = payload?.Media;

        if (!selectedAnime) {
            throw new UpstreamApiError('Anime detail was not found in AniList', 404);
        }

        return mapAniListDetailResponse({ Media: selectedAnime });
    });
}

const RELATIONS_QUERY = `
    query ($id: Int!) {
        Media(id: $id, type: ANIME) {
            relations {
                edges {
                    relationType
                    node {
                        id
                        type
                        format
                        title { romaji english native }
                        coverImage { large medium }
                    }
                }
            }
        }
    }
`;

async function fetchAnimeRelationsPayload(id: string) {
    return getCachedOrFetch(`anime-${id}-relations`, DETAIL_CACHE_TTL_MS, async () => {
        const payload = await requestAniList<any>(RELATIONS_QUERY, { id: Number(id) });
        if (!payload?.Media) throw new UpstreamApiError('Anime relations were not found in AniList', 404);
        return payload;
    });
}

export async function fetchAnimeRelations(id: string) {
    const payload = await fetchAnimeRelationsPayload(id);
    return mapAniListRelationsResponse(payload);
}

export async function fetchWorkRelations(id: string): Promise<WorkRelation[]> {
    const payload = await fetchAnimeRelationsPayload(id);
    return mapAniListWorkRelationsResponse(payload);
}

const RECOMMENDATIONS_QUERY = `
    fragment RecommendationFields on Media {
        id
        idMal
        title { romaji english native }
        coverImage { large medium }
    }

    query ($id: Int!) {
        Media(id: $id, type: ANIME) {
            recommendations(sort: RATING_DESC, perPage: 20) {
                nodes { rating mediaRecommendation { ...RecommendationFields } }
            }
        }
    }
`;

export async function fetchAnimeRecommendations(id: string) {
    return getCachedOrFetch(`anime-${id}-recommendations`, LIST_CACHE_TTL_MS, async () => {
        const payload = await requestAniList<any>(RECOMMENDATIONS_QUERY, {
            id: Number(id)
        });
        const selectedRecommendations = payload?.Media;

        if (!selectedRecommendations) {
            throw new UpstreamApiError('Anime recommendations were not found in AniList', 404);
        }

        return mapAniListRecommendationsResponse({ Media: selectedRecommendations });
    });
}

export async function searchAnime(query: string, genre = '', page = 1) {
    const normalizedQuery = query.trim();
    const normalizedGenre = genre.trim();
    const normalizedPage = Math.max(1, Math.floor(page));

    if (!normalizedQuery && !normalizedGenre) {
        return [];
    }

    const cacheKey = `search-${normalizedQuery.toLowerCase()}-${normalizedGenre.toLowerCase()}-${normalizedPage}`;
    return getCachedOrFetch(cacheKey, LIST_CACHE_TTL_MS, async () => {
        const mediaFields = `
            id
            idMal
            title { romaji english native }
            coverImage { large medium }
        `;
        let queryText: string;
        let variables: Record<string, unknown>;

        if (normalizedQuery && normalizedGenre) {
            queryText = `
                query ($search: String!, $genre: String!, $page: Int!) {
                    Page(page: $page, perPage: 24) {
                        media(search: $search, genre: $genre, type: ANIME, sort: POPULARITY_DESC) {
                            ${mediaFields}
                        }
                    }
                }
            `;
            variables = { search: normalizedQuery, genre: normalizedGenre, page: normalizedPage };
        } else if (normalizedGenre) {
            queryText = `
                query ($genre: String!, $page: Int!) {
                    Page(page: $page, perPage: 24) {
                        media(genre: $genre, type: ANIME, sort: POPULARITY_DESC) {
                            ${mediaFields}
                        }
                    }
                }
            `;
            variables = { genre: normalizedGenre, page: normalizedPage };
        } else {
            queryText = `
                query ($search: String!, $page: Int!) {
                    Page(page: $page, perPage: 24) {
                        media(search: $search, type: ANIME, sort: POPULARITY_DESC) {
                            ${mediaFields}
                        }
                    }
                }
            `;
            variables = { search: normalizedQuery, page: normalizedPage };
        }

        const payload = await requestAniList<any>(queryText, variables);

        return mapAniListListResponse(payload);
    });
}
