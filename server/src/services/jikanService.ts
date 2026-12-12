import axios, { AxiosError } from 'axios';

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

type CacheEntry<T> = {
    expiresAt: number;
    value: T;
};

const JIKAN_BASE_URL = 'https://api.jikan.moe/v4';
const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const REQUEST_TIMEOUT_MS = 8000;
const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 700;
const DETAIL_TIMEOUT_MS = 5000;
const RECOMMENDATIONS_TIMEOUT_MS = 5000;
const SEARCH_TIMEOUT_MS = 5000;
const LIST_CACHE_TTL_MS = 5 * 60 * 1000;
const DETAIL_CACHE_TTL_MS = 10 * 60 * 1000;
const STALE_CACHE_TTL_MS = 60 * 60 * 1000;

const cache = new Map<string, CacheEntry<unknown>>();

const jikanApi = axios.create({
    baseURL: JIKAN_BASE_URL,
    timeout: REQUEST_TIMEOUT_MS,
    headers: {
        Accept: 'application/json',
        'User-Agent': 'catalog-app/1.0'
    }
});

export class UpstreamApiError extends Error {
    public readonly statusCode: number;

    constructor(message: string, statusCode = 502) {
        super(message);
        this.name = 'UpstreamApiError';
        this.statusCode = statusCode;
    }
}

function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCachedValue<T>(key: string): T | null {
    const cachedEntry = cache.get(key);

    if (!cachedEntry) {
        return null;
    }

    if (cachedEntry.expiresAt < Date.now()) {
        cache.delete(key);
        return null;
    }

    return cachedEntry.value as T;
}

function setCachedValue<T>(key: string, value: T, ttlMs: number) {
    cache.set(key, {
        value,
        expiresAt: Date.now() + ttlMs
    });
}

function getStaleCachedValue<T>(key: string): T | null {
    const cachedEntry = cache.get(key);

    if (!cachedEntry) {
        return null;
    }

    if (cachedEntry.expiresAt + STALE_CACHE_TTL_MS < Date.now()) {
        cache.delete(key);
        return null;
    }

    return cachedEntry.value as T;
}

function shouldRetry(error: AxiosError) {
    if (error.code === 'ECONNABORTED') {
        return true;
    }

    const status = error.response?.status;
    return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function buildUpstreamError(error: unknown, endpoint: string) {
    if (axios.isAxiosError(error)) {
        const statusCode = error.response?.status ?? (error.code === 'ECONNABORTED' ? 504 : 502);
        const message = error.code === 'ECONNABORTED'
            ? `Jikan timeout while requesting ${endpoint}`
            : `Jikan request failed for ${endpoint}`;

        return new UpstreamApiError(message, statusCode);
    }

    return new UpstreamApiError(`Unexpected upstream error while requesting ${endpoint}`, 502);
}

async function requestWithRetry<T>(
    endpoint: string,
    options: { timeoutMs?: number; maxRetries?: number } = {}
): Promise<T> {
    let lastError: unknown;
    const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
    const maxRetries = options.maxRetries ?? MAX_RETRIES;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
            const response = await jikanApi.get<T>(endpoint, { timeout: timeoutMs });
            return response.data;
        } catch (error) {
            lastError = error;

            if (!axios.isAxiosError(error) || attempt === maxRetries || !shouldRetry(error)) {
                break;
            }

            await delay(RETRY_DELAY_MS * (attempt + 1));
        }
    }

    throw buildUpstreamError(lastError, endpoint);
}

export function mapAnimeListResponse(payload: any): AnimeListItem[] {
    if (!payload || !Array.isArray(payload.data)) {
        throw new UpstreamApiError('Invalid Jikan list response structure', 502);
    }

    return payload.data.map((anime: any) => ({
        id: anime.mal_id,
        title: anime.title,
        image: anime.images?.jpg?.large_image_url
            || anime.images?.jpg?.image_url
            || anime.images?.webp?.large_image_url
            || anime.images?.webp?.image_url
            || ''
    }));
}

export function mapAnimeDetailResponse(payload: any): AnimeDetail {
    const anime = payload?.data;

    if (!anime) {
        throw new UpstreamApiError('Invalid Jikan detail response structure', 502);
    }

    return {
        id: anime.mal_id,
        title: anime.title,
        titleEnglish: anime.title_english || null,
        image: anime.images?.jpg?.large_image_url
            || anime.images?.jpg?.image_url
            || anime.images?.webp?.large_image_url
            || anime.images?.webp?.image_url
            || '',
        synopsis: anime.synopsis || 'No synopsis available.',
        episodes: anime.episodes || null,
        score: anime.score || null,
        genres: anime.genres?.map((genre: any) => genre.name) || [],
        status: anime.status || null,
        rating: anime.rating || null,
        season: anime.season || null,
        year: anime.year || null,
        studios: anime.studios?.map((studio: any) => studio.name) || []
    };
}

export function mapAnimeRecommendationsResponse(payload: any) {
    if (!payload || !Array.isArray(payload.data)) {
        throw new UpstreamApiError('Invalid Jikan recommendations response structure', 502);
    }

    return payload.data
        .filter((recommendation: any) => recommendation.entry?.mal_id)
        .map((recommendation: any) => ({
            id: recommendation.entry.mal_id,
            title: recommendation.entry.title,
            image: recommendation.entry.images?.jpg?.image_url || '',
            votes: recommendation.votes || null,
            fallback: false
        }));
}

export function mapAniListListResponse(payload: any): AnimeListItem[] {
    const media = payload?.data?.Page?.media;

    if (!Array.isArray(media)) {
        throw new UpstreamApiError('Invalid AniList list response structure', 502);
    }

    return media
        .filter((anime: any) => anime.idMal)
        .map((anime: any) => ({
            id: anime.idMal,
            title: anime.title?.english || anime.title?.romaji || anime.title?.native || 'Untitled anime',
            image: anime.coverImage?.large || anime.coverImage?.medium || ''
        }));
}

export function mapAniListDetailResponse(payload: any): AnimeDetail {
    const anime = payload?.data?.Media;

    if (!anime) {
        throw new UpstreamApiError('Anime detail was not found in AniList', 404);
    }

    const synopsis = typeof anime.description === 'string'
        ? anime.description.replace(/<[^>]*>/g, '').trim()
        : '';
    const score = typeof anime.averageScore === 'number' ? anime.averageScore / 10 : null;

    return {
        id: anime.idMal,
        title: anime.title?.romaji || anime.title?.english || anime.title?.native || 'Untitled anime',
        titleEnglish: anime.title?.english || null,
        image: anime.coverImage?.large || anime.coverImage?.medium || '',
        synopsis: synopsis || 'No synopsis available.',
        episodes: anime.episodes || null,
        score,
        genres: Array.isArray(anime.genres) ? anime.genres : [],
        status: anime.status || null,
        rating: null,
        season: anime.season ? anime.season.toLowerCase() : null,
        year: anime.startDate?.year || null,
        studios: anime.studios?.nodes?.map((studio: any) => studio.name).filter(Boolean) || []
    };
}

async function getCachedOrFetch<T>(
    cacheKey: string,
    ttlMs: number,
    endpoint: string,
    mapper: (payload: any) => T,
    fallbackValue?: T
): Promise<T> {
    const cachedValue = getCachedValue<T>(cacheKey);

    if (cachedValue) {
        return cachedValue;
    }

    try {
        const payload = await requestWithRetry(endpoint);
        const mappedValue = mapper(payload);

        setCachedValue(cacheKey, mappedValue, ttlMs);
        return mappedValue;
    } catch (error) {
        const staleValue = getStaleCachedValue<T>(cacheKey);

        if (staleValue) {
            return staleValue;
        }

        if (fallbackValue) {
            setCachedValue(cacheKey, fallbackValue, ttlMs);
            return fallbackValue;
        }

        throw error;
    }
}

export const POPULAR_FALLBACK: AnimeListItem[] = [
    { id: 5114, title: 'Fullmetal Alchemist: Brotherhood', image: 'https://cdn.myanimelist.net/images/anime/1208/94745.jpg' },
    { id: 9253, title: 'Steins;Gate', image: 'https://cdn.myanimelist.net/images/anime/1935/127974.jpg' },
    { id: 11061, title: 'Hunter x Hunter (2011)', image: 'https://cdn.myanimelist.net/images/anime/1337/99013.jpg' },
    { id: 16498, title: 'Shingeki no Kyojin', image: 'https://cdn.myanimelist.net/images/anime/10/47347.jpg' },
    { id: 28977, title: 'Gintama°', image: 'https://cdn.myanimelist.net/images/anime/3/72078.jpg' }
];

export const SEASON_FALLBACK: AnimeListItem[] = [
    { id: 52991, title: 'Sousou no Frieren', image: 'https://cdn.myanimelist.net/images/anime/1015/138006.jpg' },
    { id: 57334, title: 'DAN DA DAN', image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx171018-60q1B6GK2Ghb.jpg' },
    { id: 58059, title: 'Kaijuu 8-gou', image: 'https://cdn.myanimelist.net/images/anime/1370/140362.jpg' },
    { id: 52299, title: 'Kusuriya no Hitorigoto', image: 'https://cdn.myanimelist.net/images/anime/1708/138033.jpg' },
    { id: 57181, title: 'Blue Box', image: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx170942-KKcLfQzV57nG.jpg' }
];

// Upcoming titles are time-sensitive, so do not keep a static list that can become stale.
export const UPCOMING_FALLBACK: AnimeListItem[] = [];

const LEGACY_ANIME_ID_REDIRECTS: Record<string, string> = {
    '54744': '57334',
    '54898': '57181',
    '58514': '57555',
    '57616': '52807',
    '59479': '55825',
    '58390': '60543',
    '55255': '58567'
};

export function getCanonicalAnimeId(id: string) {
    return LEGACY_ANIME_ID_REDIRECTS[id] || id;
}

function getRecommendationFallback(id: string) {
    const cachedCandidates = [
        ...(getStaleCachedValue<AnimeListItem[]>('popular') || []),
        ...(getStaleCachedValue<AnimeListItem[]>('season-now') || []),
        ...(getStaleCachedValue<AnimeListItem[]>('season-upcoming') || []),
        ...POPULAR_FALLBACK,
        ...SEASON_FALLBACK,
        ...UPCOMING_FALLBACK
    ];

    return Array.from(
        new Map(cachedCandidates.map((anime) => [anime.id, anime])).values()
    )
        .filter((anime) => String(anime.id) !== id)
        .slice(0, 8)
        .map((anime) => ({
            ...anime,
            votes: null,
            fallback: true
        }));
}

async function enrichMissingAnimeImages(animeList: AnimeListItem[]) {
    const missingImages = animeList.filter((anime) => !anime.image);

    if (missingImages.length === 0) {
        return animeList;
    }

    const mediaFields = missingImages
        .map((anime, index) => `
            anime${index}: Media(idMal: ${anime.id}, type: ANIME) {
                coverImage {
                    large
                    medium
                }
            }
        `)
        .join('\n');

    try {
        const response = await axios.post(
            ANILIST_GRAPHQL_URL,
            { query: `query { ${mediaFields} }` },
            {
                timeout: SEARCH_TIMEOUT_MS,
                headers: { Accept: 'application/json' }
            }
        );

        const media = response.data?.data || {};

        return animeList.map((anime) => {
            if (anime.image) {
                return anime;
            }

            const missingImageIndex = missingImages.findIndex((missingAnime) => missingAnime.id === anime.id);
            const coverImage = media[`anime${missingImageIndex}`]?.coverImage;
            return {
                ...anime,
                image: coverImage?.large || coverImage?.medium || ''
            };
        });
    } catch {
        return animeList;
    }
}

function getCurrentAniListSeason() {
    const month = new Date().getMonth() + 1;

    if (month <= 3) return { name: 'WINTER', year: new Date().getFullYear() };
    if (month <= 6) return { name: 'SPRING', year: new Date().getFullYear() };
    if (month <= 9) return { name: 'SUMMER', year: new Date().getFullYear() };
    return { name: 'FALL', year: new Date().getFullYear() };
}

function getTodayAsAniListDate() {
    const today = new Date();
    return today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
}

async function fetchAnimeListWithAniList(cacheKey: string) {
    const season = getCurrentAniListSeason();
    const filter = cacheKey === 'popular'
        ? 'sort: POPULARITY_DESC'
        : cacheKey === 'season-now'
            ? `season: ${season.name}, seasonYear: ${season.year}, sort: POPULARITY_DESC`
            : `status: NOT_YET_RELEASED, startDate_greater: ${getTodayAsAniListDate()}, sort: START_DATE`;

    const response = await axios.post(
        ANILIST_GRAPHQL_URL,
        {
            query: `
                query {
                    Page(page: 1, perPage: 12) {
                        media(type: ANIME, ${filter}) {
                            idMal
                            title {
                                romaji
                                english
                                native
                            }
                            coverImage {
                                large
                                medium
                            }
                        }
                    }
                }
            `
        },
        {
            timeout: SEARCH_TIMEOUT_MS,
            headers: { Accept: 'application/json' }
        }
    );

    return mapAniListListResponse(response.data);
}

async function fetchAnimeListWithImageFallback(
    cacheKey: string,
    endpoint: string,
    fallbackValue: AnimeListItem[]
) {
    const animeList = await getCachedOrFetch<AnimeListItem[]>(
        cacheKey,
        LIST_CACHE_TTL_MS,
        endpoint,
        mapAnimeListResponse,
        fallbackValue
    );
    const isStaticFallback = animeList.length <= fallbackValue.length
        && animeList.every((anime) => fallbackValue.some((fallbackAnime) => fallbackAnime.id === anime.id));
    const sourceList = isStaticFallback
        ? await fetchAnimeListWithAniList(cacheKey).catch(() => animeList)
        : animeList;
    const enrichedList = await enrichMissingAnimeImages(sourceList);

    if (sourceList !== animeList || enrichedList.some((anime, index) => anime.image !== sourceList[index]?.image)) {
        setCachedValue(cacheKey, enrichedList, LIST_CACHE_TTL_MS);
    }

    return enrichedList;
}

async function searchAnimeWithAniList(query: string, genre?: string, page = 1) {
    const response = await axios.post(
        ANILIST_GRAPHQL_URL,
        {
            query: `
                query ($search: String, $genre: String, $page: Int!) {
                    Page(page: $page, perPage: 24) {
                        media(search: $search, genre: $genre, type: ANIME, sort: POPULARITY_DESC) {
                            idMal
                            title {
                                romaji
                                english
                                native
                            }
                            coverImage {
                                medium
                                large
                            }
                        }
                    }
                }
            `,
            variables: {
                search: query || null,
                genre: genre || null,
                page
            }
        },
        {
            timeout: SEARCH_TIMEOUT_MS,
            headers: { Accept: 'application/json' }
        }
    );

    const media = response.data?.data?.Page?.media;

    if (!Array.isArray(media)) {
        throw new UpstreamApiError('Invalid AniList search response structure', 502);
    }

    return media
        .filter((anime: any) => anime.idMal)
        .map((anime: any) => ({
            id: anime.idMal,
            title: anime.title?.english || anime.title?.romaji || anime.title?.native || 'Untitled anime',
            image: anime.coverImage?.large || anime.coverImage?.medium || ''
        }));
}

async function fetchRecommendationsWithAniList(id: string) {
    const response = await axios.post(
        ANILIST_GRAPHQL_URL,
        {
            query: `
                query ($malId: Int!) {
                    Media(idMal: $malId, type: ANIME) {
                        recommendations(sort: RATING_DESC, perPage: 20) {
                            nodes {
                                rating
                                mediaRecommendation {
                                    idMal
                                    title {
                                        romaji
                                        english
                                        native
                                    }
                                    coverImage {
                                        medium
                                        large
                                    }
                                }
                            }
                        }
                    }
                }
            `,
            variables: { malId: Number(getCanonicalAnimeId(id)) }
        },
        {
            timeout: RECOMMENDATIONS_TIMEOUT_MS,
            headers: { Accept: 'application/json' }
        }
    );

    const nodes = response.data?.data?.Media?.recommendations?.nodes;

    if (!Array.isArray(nodes)) {
        throw new UpstreamApiError('Invalid AniList recommendations response structure', 502);
    }

    return nodes
        .filter((recommendation: any) => recommendation.mediaRecommendation?.idMal)
        .map((recommendation: any) => ({
            id: recommendation.mediaRecommendation.idMal,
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

async function fetchDetailWithAniList(id: string) {
    const response = await axios.post(
        ANILIST_GRAPHQL_URL,
        {
            query: `
                query ($malId: Int!) {
                    Media(idMal: $malId, type: ANIME) {
                        idMal
                        title {
                            romaji
                            english
                            native
                        }
                        coverImage {
                            large
                            medium
                        }
                        description(asHtml: false)
                        episodes
                        averageScore
                        genres
                        status
                        season
                        startDate {
                            year
                        }
                        studios {
                            nodes {
                                name
                            }
                        }
                    }
                }
            `,
            variables: { malId: Number(getCanonicalAnimeId(id)) }
        },
        {
            timeout: DETAIL_TIMEOUT_MS,
            headers: { Accept: 'application/json' }
        }
    );

    return mapAniListDetailResponse(response.data);
}

export async function fetchPopularAnime() {
    return fetchAnimeListWithImageFallback(
        'popular',
        '/top/anime?limit=12',
        POPULAR_FALLBACK
    );
}

export async function fetchSeasonAnime() {
    return fetchAnimeListWithImageFallback(
        'season-now',
        '/seasons/now?limit=12',
        SEASON_FALLBACK
    );
}

export async function fetchUpcomingAnime() {
    return fetchAnimeListWithImageFallback(
        'season-upcoming',
        '/seasons/upcoming?limit=12',
        UPCOMING_FALLBACK
    );
}

export async function fetchAnimeById(id: string) {
    const cacheKey = `anime-${id}`;
    const endpoint = `/anime/${id}`;
    const cachedValue = getCachedValue<AnimeDetail>(cacheKey);

    if (cachedValue) {
        return cachedValue;
    }

    try {
        const payload = await requestWithRetry<any>(endpoint, {
            timeoutMs: DETAIL_TIMEOUT_MS,
            maxRetries: 0
        });
        const anime = mapAnimeDetailResponse(payload);

        if (!anime.image) {
            try {
                const fallbackAnime = await fetchDetailWithAniList(id);
                anime.image = fallbackAnime.image;
            } catch {
                // Keep the Jikan detail when only the image fallback fails.
            }
        }

        setCachedValue(cacheKey, anime, DETAIL_CACHE_TTL_MS);
        return anime;
    } catch (error) {
        const staleValue = getStaleCachedValue<AnimeDetail>(cacheKey);

        if (staleValue) {
            return staleValue;
        }

        if (error instanceof UpstreamApiError && [502, 504].includes(error.statusCode)) {
            try {
                const fallbackAnime = await fetchDetailWithAniList(id);
                setCachedValue(cacheKey, fallbackAnime, DETAIL_CACHE_TTL_MS);
                return fallbackAnime;
            } catch {
                // Preserve the original Jikan error for the controller response.
            }
        }

        throw error;
    }
}

export async function fetchAnimeRecommendations(id: string) {
    const cacheKey = `anime-${id}-recommendations`;
    const endpoint = `/anime/${id}/recommendations`;
    const cachedValue = getCachedValue<AnimeListItem[]>(cacheKey);

    if (cachedValue) {
        return cachedValue;
    }

    try {
        const payload = await requestWithRetry<any>(endpoint, {
            timeoutMs: RECOMMENDATIONS_TIMEOUT_MS,
            maxRetries: 0
        });

        const recommendations = mapAnimeRecommendationsResponse(payload);

        setCachedValue(cacheKey, recommendations, LIST_CACHE_TTL_MS);
        return recommendations;
    } catch (error) {
        const staleValue = getStaleCachedValue<AnimeListItem[]>(cacheKey);

        if (staleValue) {
            return staleValue;
        }

        if (error instanceof UpstreamApiError && error.statusCode === 504) {
            try {
                const anilistRecommendations = await fetchRecommendationsWithAniList(id);

                if (anilistRecommendations.length > 0) {
                    setCachedValue(cacheKey, anilistRecommendations, LIST_CACHE_TTL_MS);
                    return anilistRecommendations;
                }
            } catch {
                // Use the local catalog only if both recommendation providers fail.
            }

            return getRecommendationFallback(id);
        }

        throw error;
    }
}

export async function searchAnime(query: string, genre = '', page = 1) {
    const normalizedQuery = query.trim();
    const normalizedGenre = genre.trim();
    const normalizedPage = Math.max(1, Math.floor(page));
    const cacheKey = `search-${normalizedQuery.toLowerCase()}-${normalizedGenre.toLowerCase()}-${normalizedPage}`;

    if (!normalizedQuery && !normalizedGenre) {
        return [];
    }

    const cachedValue = getCachedValue<AnimeListItem[]>(cacheKey);

    if (cachedValue) {
        return cachedValue;
    }

    if (normalizedGenre) {
        const results = await searchAnimeWithAniList(normalizedQuery, normalizedGenre, normalizedPage);
        setCachedValue(cacheKey, results, LIST_CACHE_TTL_MS);
        return results;
    }

    const endpoint = `/anime?q=${encodeURIComponent(normalizedQuery)}&limit=24&page=${normalizedPage}&order_by=popularity&sort=asc`;

    try {
        const payload = await requestWithRetry<any>(endpoint, {
            timeoutMs: SEARCH_TIMEOUT_MS,
            maxRetries: 0
        });
        const results = mapAnimeListResponse(payload);

        setCachedValue(cacheKey, results, LIST_CACHE_TTL_MS);
        return results;
    } catch (jikanError) {
        const staleValue = getStaleCachedValue<AnimeListItem[]>(cacheKey);

        if (staleValue) {
            return staleValue;
        }

        try {
            const results = await searchAnimeWithAniList(normalizedQuery, '', normalizedPage);
            setCachedValue(cacheKey, results, LIST_CACHE_TTL_MS);
            return results;
        } catch {
            throw buildUpstreamError(jikanError, endpoint);
        }
    }
}
