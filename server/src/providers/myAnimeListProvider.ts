import { ExternalId, Work, WorkFormat, WorkRelation, WorkRelationType, WorkSearchQuery, WorkSearchResult, WorkType } from '../types/work';
import { CatalogCapability, CatalogProvider, CatalogRecommendation } from './catalogProvider';
import { createMyAnimeListClient, MyAnimeListApiClient, MyAnimeListApiError } from './myAnimeListClient';

const MAL_ID = 'myanimelist';
const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 100;

const CAPABILITIES: ReadonlySet<CatalogCapability> = new Set([
    'search', 'details', 'relations', 'recommendations', 'popular', 'upcoming', 'seasonal',
    'anime-details', 'manga-details', 'anime-search', 'manga-search'
]);

const ANIME_FIELDS = [
    'id', 'title', 'main_picture', 'alternative_titles', 'start_date', 'end_date', 'synopsis', 'mean',
    'media_type', 'status', 'genres', 'num_episodes', 'start_season', 'studios',
    'related_anime', 'related_manga', 'recommendations'
].join(',');

const MANGA_FIELDS = [
    'id', 'title', 'main_picture', 'alternative_titles', 'start_date', 'end_date', 'synopsis', 'mean',
    'media_type', 'status', 'genres', 'num_chapters', 'num_volumes', 'authors', 'related_anime',
    'related_manga', 'recommendations'
].join(',');

type MediaType = 'anime' | 'manga';

function nonEmptyString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function numberOrNull(value: unknown): number | null | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : value === null ? null : undefined;
}

function dateYear(value: unknown): number | null | undefined {
    if (typeof value !== 'string') return value === null ? null : undefined;
    const year = Number(value.slice(0, 4));
    return Number.isInteger(year) && year > 0 ? year : null;
}

function toFormat(value: unknown): WorkFormat {
    const format = nonEmptyString(value)?.toLowerCase();
    if (!format) return 'UNKNOWN';
    const known: Record<string, WorkFormat> = {
        tv: 'TV',
        tv_special: 'SPECIAL',
        movie: 'MOVIE',
        special: 'SPECIAL',
        ova: 'OVA',
        ona: 'ONA',
        music: 'MUSIC',
        manga: 'MANGA',
        one_shot: 'ONE_SHOT',
        novel: 'NOVEL',
        light_novel: 'NOVEL',
        manhwa: 'MANHWA',
        manhua: 'MANHUA'
    };
    return known[format] ?? format.toUpperCase();
}

function mapRelationType(value: unknown): WorkRelationType {
    const normalized = nonEmptyString(value)?.toLowerCase();
    const known: Record<string, WorkRelationType> = {
        adaptation: 'ADAPTATION',
        prequel: 'PREQUEL',
        sequel: 'SEQUEL',
        'parent story': 'PARENT',
        'side story': 'SIDE_STORY',
        'spin-off': 'SPIN_OFF',
        'spin off': 'SPIN_OFF',
        'alternative version': 'ALTERNATIVE',
        'alternative setting': 'ALTERNATIVE',
        remake: 'REMAKE',
        summary: 'SUMMARY',
        character: 'CHARACTER',
        compilation: 'COMPILATION'
    };
    return normalized ? known[normalized] ?? 'OTHER' : 'UNKNOWN';
}

function mainPicture(item: any): string | null {
    return item?.main_picture?.large || item?.main_picture?.medium || null;
}

function alternativeTitles(item: any): string[] {
    const alternatives = item?.alternative_titles;
    const values = [alternatives?.en, alternatives?.ja, ...(Array.isArray(alternatives?.synonyms) ? alternatives.synonyms : [])];
    return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.trim().length > 0))];
}

function genresOf(item: any): string[] {
    if (!Array.isArray(item?.genres)) return [];
    return item.genres.map((genre: any) => nonEmptyString(genre?.name)).filter((name: string | undefined): name is string => Boolean(name));
}

function namesFromNodes(items: unknown): string[] {
    if (!Array.isArray(items)) return [];
    return items.map((entry: any) => {
        const first = nonEmptyString(entry?.node?.first_name);
        const last = nonEmptyString(entry?.node?.last_name);
        return [first, last].filter(Boolean).join(' ') || nonEmptyString(entry?.node?.name);
    }).filter((name: string | undefined): name is string => Boolean(name));
}

function workType(mediaType: MediaType): WorkType {
    return mediaType === 'anime' ? 'ANIME' : 'MANGA';
}

export function mapMyAnimeListWork(item: any, mediaType: MediaType): Work | null {
    const id = numberOrNull(item?.id);
    const title = nonEmptyString(item?.title);
    if (id === null || id === undefined || !title) return null;

    const type = workType(mediaType);
    const format = toFormat(item?.media_type);
    const startYear = dateYear(item?.start_date);
    const endYear = dateYear(item?.end_date);
    const common: Work = {
        externalIds: [{ provider: MAL_ID, contentType: type, value: String(id) }],
        type,
        format,
        title,
        alternativeTitles: alternativeTitles(item),
        coverImage: mainPicture(item),
        synopsis: nonEmptyString(item?.synopsis) ?? null,
        genres: genresOf(item),
        status: nonEmptyString(item?.status) ?? null,
        score: numberOrNull(item?.mean) ?? null
    };

    if (mediaType === 'anime') {
        const anime: NonNullable<Work['anime']> = {};
        const episodes = numberOrNull(item?.num_episodes);
        if (episodes !== undefined) anime.episodes = episodes;
        if (startYear !== undefined) anime.year = startYear;
        const season = nonEmptyString(item?.start_season?.season);
        if (season) anime.season = season;
        anime.studios = Array.isArray(item?.studios)
            ? item.studios.map((studio: any) => nonEmptyString(studio?.name)).filter((name: string | undefined): name is string => Boolean(name))
            : [];
        if (item?.start_date !== undefined) anime.airingStart = item.start_date;
        if (item?.end_date !== undefined) anime.airingEnd = item.end_date;
        common.anime = anime;
    } else {
        const manga: NonNullable<Work['manga']> = {};
        const chapters = numberOrNull(item?.num_chapters);
        const volumes = numberOrNull(item?.num_volumes);
        if (chapters !== undefined) manga.chapters = chapters;
        if (volumes !== undefined) manga.volumes = volumes;
        manga.authors = namesFromNodes(item?.authors);
        manga.illustrators = namesFromNodes(item?.authors?.filter?.((author: any) => author?.role?.toLowerCase?.().includes('art')));
        if (item?.start_date !== undefined) manga.publishingStart = item.start_date;
        if (item?.end_date !== undefined) manga.publishingEnd = item.end_date;
        common.manga = manga;
    }

    return common;
}

function responseItems(payload: any): any[] {
    if (!Array.isArray(payload?.data)) throw new MyAnimeListApiError('Invalid MyAnimeList list response.', 502);
    return payload.data.map((entry: any) => entry?.node ?? entry).filter((entry: any) => entry && typeof entry === 'object');
}

function relationEntries(item: any, key: 'related_anime' | 'related_manga'): any[] {
    return Array.isArray(item?.[key]) ? item[key] : [];
}

function mapRelations(item: any): WorkRelation[] {
    const results: WorkRelation[] = [];
    for (const [key, type] of [['related_anime', 'anime'], ['related_manga', 'manga']] as const) {
        for (const relation of relationEntries(item, key)) {
            const related = mapMyAnimeListWork(relation?.node, type);
            if (!related) continue;
            results.push({ relationType: mapRelationType(relation?.relation_type), work: related });
        }
    }
    return results;
}

function listResult(payload: any, mediaType: MediaType, page: number, limit: number, filter?: (work: Work) => boolean): WorkSearchResult {
    const works = responseItems(payload)
        .map((item) => mapMyAnimeListWork(item, mediaType))
        .filter((work): work is Work => Boolean(work))
        .filter((work) => !filter || filter(work));
    return {
        works,
        page,
        hasNextPage: Boolean(payload?.paging?.next) || responseItems(payload).length >= limit
    };
}

function normalizedPage(value: number | undefined): number {
    return Number.isFinite(value) && value! > 0 ? Math.floor(value!) : 1;
}

function normalizedLimit(value: number | undefined): number {
    return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(value || DEFAULT_PAGE_SIZE)));
}

function matchesLocalFilters(work: Work, query: WorkSearchQuery): boolean {
    if (query.format && query.format !== 'UNKNOWN' && work.format?.toLowerCase() !== query.format.toLowerCase()) return false;
    if (query.genres?.length) {
        const genres = new Set((work.genres ?? []).map((genre) => genre.toLowerCase()));
        if (!query.genres.some((genre) => genres.has(genre.toLowerCase()))) return false;
    }
    return true;
}

export function createMyAnimeListProvider(client: MyAnimeListApiClient = createMyAnimeListClient()): CatalogProvider {
    async function detail(externalId: ExternalId, mediaType: MediaType, fields: string) {
        if (externalId.provider !== MAL_ID || externalId.contentType !== workType(mediaType)) return null;
        const id = Number(externalId.value);
        if (!Number.isSafeInteger(id) || id <= 0) return null;
        const payload = await client.get(`${mediaType}/${id}`, { fields });
        return payload && typeof payload === 'object' ? payload as Record<string, any> : null;
    }

    return {
        id: MAL_ID,
        capabilities: CAPABILITIES,
        supportedTypes: new Set(['ANIME', 'MANGA']),
        searchFilters: new Set(['genre', 'format']),

        async search(query: WorkSearchQuery) {
            const mediaType: MediaType = query.type === 'MANGA' ? 'manga' : 'anime';
            if (query.type === 'UNKNOWN') return { works: [], page: normalizedPage(query.page), hasNextPage: false };
            const q = query.query?.trim();
            if (!q) return { works: [], page: normalizedPage(query.page), hasNextPage: false };

            const page = normalizedPage(query.page);
            const limit = normalizedLimit(query.perPage);
            const offset = (page - 1) * limit;
            const payload = await client.get(mediaType, {
                q,
                limit,
                offset,
                fields: mediaType === 'anime' ? 'alternative_titles,main_picture,media_type,genres' : 'alternative_titles,main_picture,media_type,genres'
            });
            return listResult(payload, mediaType, page, limit, (work) => matchesLocalFilters(work, query));
        },

        async getDetails(externalId) {
            const mediaType = externalId.contentType === 'MANGA' ? 'manga' : 'anime';
            const item = await detail(externalId, mediaType, mediaType === 'anime' ? ANIME_FIELDS : MANGA_FIELDS);
            return item ? mapMyAnimeListWork(item, mediaType) : null;
        },

        async getRelations(externalId) {
            const mediaType = externalId.contentType === 'MANGA' ? 'manga' : 'anime';
            const item = await detail(externalId, mediaType, 'related_anime,related_manga');
            return item ? mapRelations(item) : [];
        },

        async getRecommendations(externalId): Promise<CatalogRecommendation[]> {
            const mediaType = externalId.contentType === 'MANGA' ? 'manga' : 'anime';
            const item = await detail(externalId, mediaType, 'recommendations');
            if (!Array.isArray(item?.recommendations)) return [];
            const recommendations = item.recommendations.map((entry: any): CatalogRecommendation | null => {
                const recommendation = mapMyAnimeListWork(entry?.node, mediaType);
                return recommendation ? { ...recommendation, votes: numberOrNull(entry?.num_recommendations) ?? null } : null;
            });
            return recommendations.filter((work: CatalogRecommendation | null): work is CatalogRecommendation => work !== null);
        },

        async getPopular(type: WorkType, requestedPage = 1) {
            if (type !== 'ANIME' && type !== 'MANGA') return { works: [], page: requestedPage, hasNextPage: false };
            const mediaType: MediaType = type === 'MANGA' ? 'manga' : 'anime';
            const page = normalizedPage(requestedPage);
            const limit = DEFAULT_PAGE_SIZE;
            const payload = await client.get(`${mediaType}/ranking`, {
                ranking_type: 'bypopularity',
                limit,
                offset: (page - 1) * limit,
                fields: 'main_picture,media_type'
            });
            return listResult(payload, mediaType, page, limit);
        },

        async getUpcoming(type: WorkType) {
            if (type !== 'ANIME') return { works: [], page: 1, hasNextPage: false };
            const mediaType: MediaType = 'anime';
            const payload = await client.get(`${mediaType}/ranking`, {
                ranking_type: 'upcoming',
                limit: DEFAULT_PAGE_SIZE,
                offset: 0,
                fields: 'main_picture,media_type'
            });
            return listResult(payload, mediaType, 1, DEFAULT_PAGE_SIZE);
        },

        async getSeasonal(type: WorkType) {
            if (type !== 'ANIME') return { works: [], page: 1, hasNextPage: false };
            const now = new Date();
            const season = now.getMonth() < 3 ? 'winter'
                : now.getMonth() < 6 ? 'spring'
                    : now.getMonth() < 9 ? 'summer' : 'fall';
            const year = now.getFullYear();
            const payload = await client.get(`anime/season/${year}/${season}`, {
                limit: DEFAULT_PAGE_SIZE,
                offset: 0,
                fields: 'main_picture,media_type'
            });
            return listResult(payload, 'anime', 1, DEFAULT_PAGE_SIZE);
        }
    };
}

export const myAnimeListProvider = createMyAnimeListProvider();
