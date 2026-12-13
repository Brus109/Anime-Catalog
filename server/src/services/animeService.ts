import axios from 'axios';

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

export async function fetchAnimeRelations(id: string) {
    return getCachedOrFetch(`anime-${id}-relations`, DETAIL_CACHE_TTL_MS, async () => {
        const payload = await requestAniList<any>(RELATIONS_QUERY, { id: Number(id) });

        if (!payload?.Media) {
            throw new UpstreamApiError('Anime relations were not found in AniList', 404);
        }

        return mapAniListRelationsResponse({ Media: payload.Media });
    });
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
