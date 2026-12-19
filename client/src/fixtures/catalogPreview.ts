import { Work, WorkCapabilities, WorkQueryType, WorkRelation, WorkRelationsResponse, WorkSearchResponse, WorkType } from "../types/work";
import { mangaPreviewWorks, MANGA_PREVIEW_PROVIDER } from "./mangaCatalog";

export { MANGA_PREVIEW_PROVIDER };

export const catalogPreviewCapabilities: WorkCapabilities = {
    provider: MANGA_PREVIEW_PROVIDER,
    supportedTypes: ["ANIME", "MANGA"],
    operations: { search: true, popular: true, details: true, relations: true, recommendations: false },
    searchFilters: ["genre", "format"],
    searchFormats: {
        ANIME: ["TV", "MOVIE"],
        MANGA: ["MANGA", "MANHWA", "MANHUA", "NOVEL", "ONE_SHOT"]
    }
};

export const animePreviewWorks: Work[] = [
    {
        externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "ANIME", value: "demo-anime-001" }],
        type: "ANIME", format: "TV", title: "Muestra: Las luces de Aster", coverImage: null,
        synopsis: "Una estudiante descubre una ciudad que solo aparece bajo la lluvia.", genres: ["Fantasy", "Mystery"],
        status: "FINISHED", score: 8.2, anime: { episodes: 12, year: 2024, studios: ["Estudio de muestra"] }
    },
    {
        externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "ANIME", value: "demo-anime-002" }],
        type: "ANIME", format: "MOVIE", title: "Muestra: El verano de cristal", coverImage: null,
        synopsis: null, genres: ["Drama", "Romance"], status: "NOT_YET_RELEASED", score: null,
        anime: { episodes: null, year: 2027, studios: [] }
    }
];

export const catalogPreviewWorks = [...animePreviewWorks, ...mangaPreviewWorks];

const previewRelations: Record<string, WorkRelation[]> = {
    "ANIME:demo-anime-001": [
        { relationType: "SOURCE", work: mangaPreviewWorks[1] },
        { relationType: "SEQUEL", work: animePreviewWorks[1] }
    ],
    "MANGA:demo-002": [
        { relationType: "ADAPTATION", work: animePreviewWorks[0] },
        { relationType: "SEQUEL", work: mangaPreviewWorks[6] }
    ],
    "MANGA:demo-003": [
        { relationType: "PREQUEL", work: mangaPreviewWorks[0] }
    ]
};

export function getCatalogPreviewHomeSections() {
    const originals = Object.entries(previewRelations)
        .filter(([key]) => key.startsWith("ANIME:"))
        .flatMap(([, relations]) => relations
            .filter((relation) => relation.relationType === "SOURCE" && relation.work.type === "MANGA")
            .map((relation) => relation.work));
    const mangaWithAnimeAdaptation = mangaPreviewWorks.filter((work) =>
        (previewRelations[`MANGA:${work.externalIds[0]?.value}`] || [])
            .some((relation) => relation.relationType === "ADAPTATION" && relation.work.type === "ANIME")
    );

    return {
        manga: mangaPreviewWorks.filter((work) => work.format === "MANGA"),
        manhwa: mangaPreviewWorks.filter((work) => work.format === "MANHWA"),
        manhua: mangaPreviewWorks.filter((work) => work.format === "MANHUA"),
        novels: mangaPreviewWorks.filter((work) => work.format === "NOVEL"),
        originals: Array.from(new Map(originals.map((work) => [work.externalIds[0]?.value, work])).values()),
        mangaWithAnimeAdaptation
    };
}

export function searchCatalogPreview(query: string, type: WorkQueryType, genre: string, format: string, page: number, perPage = 24): WorkSearchResponse {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const filtered = catalogPreviewWorks.filter((work) =>
        (type === "ALL" || work.type === type)
        && (!normalizedQuery || work.title.toLocaleLowerCase().includes(normalizedQuery))
        && (!genre || work.genres?.includes(genre))
        && (!format || work.format === format)
    );
    const start = (page - 1) * perPage;
    return {
        provider: MANGA_PREVIEW_PROVIDER,
        type,
        page,
        total: filtered.length,
        hasNextPage: start + perPage < filtered.length,
        unsupportedTypes: [],
        works: filtered.slice(start, start + perPage)
    };
}

export function getCatalogPreviewWork(type: WorkType, id: string): Work | null {
    return catalogPreviewWorks.find((work) => work.type === type && work.externalIds.some((external) =>
        external.provider === MANGA_PREVIEW_PROVIDER && external.contentType === type && external.value === id
    )) || null;
}

export function getCatalogPreviewRelations(type: WorkType, id: string): WorkRelationsResponse {
    const work = getCatalogPreviewWork(type, id);
    const relations = work ? previewRelations[`${type}:${id}`] || [] : [];
    return {
        provider: MANGA_PREVIEW_PROVIDER,
        source: { provider: MANGA_PREVIEW_PROVIDER, contentType: type, value: id },
        supportedTypes: ["ANIME", "MANGA"],
        relations
    };
}

export function isCatalogPreviewEnabled(nodeEnv = process.env.NODE_ENV, setting = process.env.REACT_APP_CATALOG_PREVIEW): boolean {
    return nodeEnv === "development" && setting === "fixture";
}
