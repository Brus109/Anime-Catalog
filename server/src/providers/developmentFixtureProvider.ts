import { CatalogProvider } from './catalogProvider';
import { ExternalId, Work, WorkFormat, WorkRelation, WorkSearchQuery, WorkSearchResult, WorkType } from '../types/work';

export const DEVELOPMENT_FIXTURE_PROVIDER_ID = 'animerep-dev-fixture';

function cover(label: string, color: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="540" viewBox="0 0 360 540"><rect width="360" height="540" fill="${color}"/><circle cx="280" cy="110" r="100" fill="#ffffff" fill-opacity=".12"/><path d="M0 390 160 250l200 220v70H0z" fill="#07111a" fill-opacity=".5"/><text x="24" y="485" fill="white" font-family="sans-serif" font-size="22">AnimeRep demo</text><text x="24" y="520" fill="white" font-family="sans-serif" font-size="16">${label}</text></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function work(type: WorkType, id: string, title: string, format: string, color: string, genres: string[]): Work {
    return {
        externalIds: [{ provider: DEVELOPMENT_FIXTURE_PROVIDER_ID, contentType: type, value: id }],
        type, format, title: `[DEMO] ${title}`, coverImage: cover(title, color),
        synopsis: 'Obra sintética para validar AnimeRep en una base local aislada. No corresponde a una ficha real.',
        genres, status: 'FINISHED', score: null,
        ...(type === 'ANIME' ? { anime: { episodes: 12, season: 'SPRING', year: 2025, studios: ['Estudio de demostración'] } }
            : { manga: { chapters: 24, volumes: 3, authors: ['Autor de demostración'], illustrators: ['Ilustrador de demostración'] } })
    };
}

const works: Work[] = [
    work('ANIME', '4200000001', 'Las luces de prueba', 'TV', '#0f766e', ['Fantasy', 'Mystery']),
    work('ANIME', '4200000002', 'El verano de prueba', 'MOVIE', '#9a3412', ['Drama']),
    work('MANGA', 'dev-manga-001', 'La brújula de prueba', 'MANGA', '#1d4ed8', ['Adventure']),
    work('MANGA', 'dev-manhwa-001', 'Jardín de prueba', 'MANHWA', '#7e22ce', ['Romance']),
    work('MANGA', 'dev-manhua-001', 'Río de prueba', 'MANHUA', '#be123c', ['Action']),
    work('MANGA', 'dev-novel-001', 'Crónicas de prueba', 'NOVEL', '#854d0e', ['Fantasy']),
    work('MANGA', 'dev-oneshot-001', 'Un día de prueba', 'ONE_SHOT', '#334155', ['Slice of Life'])
];

const searchFormats: Partial<Record<WorkType, readonly WorkFormat[]>> = {
    ANIME: ['TV', 'MOVIE'],
    MANGA: ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT']
};

const byIdentity = (id: ExternalId) => works.find((candidate) => candidate.type === id.contentType
    && candidate.externalIds.some((external) => external.provider === id.provider && external.value === id.value));

const relationRows: Array<{ from: string; to: string; relationType: string }> = [
    { from: '4200000001', to: 'dev-manga-001', relationType: 'SOURCE' },
    { from: 'dev-manga-001', to: '4200000001', relationType: 'ADAPTATION' },
    { from: '4200000001', to: '4200000002', relationType: 'SEQUEL' }
];

function paginate(items: Work[], page = 1, perPage = 20): WorkSearchResult {
    const start = (page - 1) * perPage;
    return { works: items.slice(start, start + perPage), page, hasNextPage: start + perPage < items.length, total: items.length };
}

export function createDevelopmentFixtureProvider(): CatalogProvider {
    return {
        id: DEVELOPMENT_FIXTURE_PROVIDER_ID,
        capabilities: new Set(['search', 'details', 'relations', 'recommendations', 'popular', 'trending', 'seasonal', 'upcoming', 'anime-details', 'manga-details', 'anime-search', 'manga-search']),
        supportedTypes: new Set<WorkType>(['ANIME', 'MANGA']),
        searchFilters: new Set(['genre', 'format']),
        searchFormats,
        async search(query: WorkSearchQuery) {
            const matched = works.filter((candidate) => {
                const text = query.query?.trim().toLocaleLowerCase();
                return (!query.type || candidate.type === query.type)
                    && (!text || candidate.title.toLocaleLowerCase().includes(text))
                    && (!query.format || candidate.format?.toLowerCase() === query.format.toLowerCase())
                    && (!query.genres?.length || query.genres.every((genre) => candidate.genres?.includes(genre)));
            });
            return paginate(matched, query.page, query.perPage);
        },
        async getDetails(externalId) { return byIdentity(externalId) || null; },
        async getRelations(externalId) {
            const owned = byIdentity(externalId);
            if (!owned) return [];
            return relationRows.filter((relation) => relation.from === externalId.value).flatMap((relation) => {
                const related = works.find((candidate) => candidate.externalIds[0]?.value === relation.to);
                return related ? [{ relationType: relation.relationType, work: related } satisfies WorkRelation] : [];
            });
        },
        async getRecommendations(externalId) {
            if (!byIdentity(externalId)) return [];
            return works.filter((candidate) => candidate.type === externalId.contentType && candidate.externalIds[0]?.value !== externalId.value).slice(0, 3);
        },
        async getPopular(type, page = 1) { return paginate(works.filter((candidate) => candidate.type === type), page); },
        async getTrending(type, page = 1) { return paginate(works.filter((candidate) => candidate.type === type), page); },
        async getSeasonal(type) { return paginate(works.filter((candidate) => candidate.type === type && candidate.type === 'ANIME')); },
        async getUpcoming(type) { return paginate(works.filter((candidate) => candidate.type === type && candidate.type === 'ANIME').slice(1)); }
    };
}

export const developmentFixtureProvider = createDevelopmentFixtureProvider();
