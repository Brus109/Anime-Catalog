import axios, { AxiosError } from 'axios';

type AnimeListItem = {
    id: number;
    title: string;
    image: string;
};

type AnimeDetail = {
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
const REQUEST_TIMEOUT_MS = 8000;
const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 700;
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

async function requestWithRetry<T>(endpoint: string): Promise<T> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
        try {
            const response = await jikanApi.get<T>(endpoint);
            return response.data;
        } catch (error) {
            lastError = error;

            if (!axios.isAxiosError(error) || attempt === MAX_RETRIES || !shouldRetry(error)) {
                break;
            }

            await delay(RETRY_DELAY_MS * (attempt + 1));
        }
    }

    throw buildUpstreamError(lastError, endpoint);
}

function mapAnimeListResponse(payload: any): AnimeListItem[] {
    if (!payload || !Array.isArray(payload.data)) {
        throw new UpstreamApiError('Invalid Jikan list response structure', 502);
    }

    return payload.data.map((anime: any) => ({
        id: anime.mal_id,
        title: anime.title,
        image: anime.images?.jpg?.image_url || ''
    }));
}

function mapAnimeDetailResponse(payload: any): AnimeDetail {
    const anime = payload?.data;

    if (!anime) {
        throw new UpstreamApiError('Invalid Jikan detail response structure', 502);
    }

    return {
        id: anime.mal_id,
        title: anime.title,
        titleEnglish: anime.title_english || null,
        image: anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || '',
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

const POPULAR_FALLBACK: AnimeListItem[] = [
    { id: 5114, title: 'Fullmetal Alchemist: Brotherhood', image: 'https://cdn.myanimelist.net/images/anime/1208/94745.jpg' },
    { id: 9253, title: 'Steins;Gate', image: 'https://cdn.myanimelist.net/images/anime/1935/127974.jpg' },
    { id: 11061, title: 'Hunter x Hunter (2011)', image: 'https://cdn.myanimelist.net/images/anime/1337/99013.jpg' },
    { id: 16498, title: 'Shingeki no Kyojin', image: 'https://cdn.myanimelist.net/images/anime/10/47347.jpg' },
    { id: 28977, title: 'Gintama°', image: 'https://cdn.myanimelist.net/images/anime/3/72078.jpg' }
];

const SEASON_FALLBACK: AnimeListItem[] = [
    { id: 52991, title: 'Sousou no Frieren', image: 'https://cdn.myanimelist.net/images/anime/1015/138006.jpg' },
    { id: 54744, title: 'Dandadan', image: 'https://cdn.myanimelist.net/images/anime/1393/146222.jpg' },
    { id: 58059, title: 'Kaijuu 8-gou', image: 'https://cdn.myanimelist.net/images/anime/1370/140362.jpg' },
    { id: 52299, title: 'Kusuriya no Hitorigoto', image: 'https://cdn.myanimelist.net/images/anime/1708/138033.jpg' },
    { id: 54898, title: 'Blue Box', image: 'https://cdn.myanimelist.net/images/anime/1688/145134.jpg' }
];

const UPCOMING_FALLBACK: AnimeListItem[] = [
    { id: 58514, title: 'Chainsaw Man Movie: Reze-hen', image: 'https://cdn.myanimelist.net/images/anime/1806/145161.jpg' },
    { id: 57616, title: 'One Punch Man 3', image: 'https://cdn.myanimelist.net/images/anime/1078/145300.jpg' },
    { id: 59479, title: 'Jigokuraku 2nd Season', image: 'https://cdn.myanimelist.net/images/anime/1273/145358.jpg' },
    { id: 58390, title: 'Dandadan 2nd Season', image: 'https://cdn.myanimelist.net/images/anime/1393/146222.jpg' },
    { id: 55255, title: 'Solo Leveling Season 2', image: 'https://cdn.myanimelist.net/images/anime/1824/142680.jpg' }
];

export async function fetchPopularAnime() {
    return getCachedOrFetch<AnimeListItem[]>(
        'popular',
        LIST_CACHE_TTL_MS,
        '/top/anime?limit=12',
        mapAnimeListResponse,
        POPULAR_FALLBACK
    );
}

export async function fetchSeasonAnime() {
    return getCachedOrFetch<AnimeListItem[]>(
        'season-now',
        LIST_CACHE_TTL_MS,
        '/seasons/now?limit=12',
        mapAnimeListResponse,
        SEASON_FALLBACK
    );
}

export async function fetchUpcomingAnime() {
    return getCachedOrFetch<AnimeListItem[]>(
        'season-upcoming',
        LIST_CACHE_TTL_MS,
        '/seasons/upcoming?limit=12',
        mapAnimeListResponse,
        UPCOMING_FALLBACK
    );
}

export async function fetchAnimeById(id: string) {
    return getCachedOrFetch<AnimeDetail>(
        `anime-${id}`,
        DETAIL_CACHE_TTL_MS,
        `/anime/${id}`,
        mapAnimeDetailResponse
    );
}

export async function searchAnime(query: string) {
    const normalizedQuery = query.trim();

    if (!normalizedQuery) {
        return [];
    }

    return getCachedOrFetch<AnimeListItem[]>(
        `search-${normalizedQuery.toLowerCase()}`,
        LIST_CACHE_TTL_MS,
        `/anime?q=${encodeURIComponent(normalizedQuery)}&limit=8&order_by=popularity&sort=asc`,
        mapAnimeListResponse
    );
}
