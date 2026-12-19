import { Work, WorkCapabilities, WorkSearchResponse } from "../types/work";

export const MANGA_PREVIEW_PROVIDER = "catalog-preview";

export const mangaPreviewCapabilities: WorkCapabilities = {
    provider: MANGA_PREVIEW_PROVIDER,
    supportedTypes: ["MANGA"],
    operations: { search: true, popular: true, details: false, relations: false, recommendations: false },
    searchFilters: ["genre", "format"]
};

export const mangaPreviewWorks: Work[] = [
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-001" }], type: "MANGA", format: "MANGA", title: "Muestra: La ciudad de papel", status: "RELEASING", score: 8.4, genres: ["Fantasy", "Adventure"], manga: { chapters: 34, volumes: 4 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-002" }], type: "MANGA", format: "MANHWA", title: "Muestra: Bajo el cielo azul", status: "RELEASING", score: 8.7, genres: ["Romance", "Drama"], manga: { chapters: 71 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-003" }], type: "MANGA", format: "MANHUA", title: "Muestra: El jardín de jade", status: "FINISHED", score: 8.1, genres: ["Action", "Fantasy"], manga: { chapters: 96 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-004" }], type: "MANGA", format: "NOVEL", title: "Muestra: Crónicas del faro", status: "RELEASING", score: 8.9, genres: ["Mystery", "Drama"], manga: { volumes: 6 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-005" }], type: "MANGA", format: "ONE_SHOT", title: "Muestra: Un último verano", status: "FINISHED", score: 7.9, genres: ["Slice of Life", "Romance"], manga: { chapters: 1 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-006" }], type: "MANGA", format: "MANGA", title: "Muestra: Órbita cero", status: "FINISHED", score: 8.2, genres: ["Sci-Fi", "Adventure"], manga: { chapters: 52, volumes: 7 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-007" }], type: "MANGA", format: "MANHWA", title: "Muestra: La torre del alba", status: "RELEASING", score: 8.6, genres: ["Action", "Fantasy"], manga: { chapters: 108 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-008" }], type: "MANGA", format: "NOVEL", title: "Muestra: Cartas de invierno", status: "FINISHED", score: 8.3, genres: ["Drama", "Romance"], manga: { volumes: 3 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-009" }], type: "MANGA", format: "MANHUA", title: "Muestra: Reino de las mareas", status: "RELEASING", score: 7.8, genres: ["Adventure", "Fantasy"], manga: { chapters: 44 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-010" }], type: "MANGA", format: "MANGA", title: "Muestra: Estación de lluvia", status: "FINISHED", score: 8.5, genres: ["Slice of Life", "Drama"], manga: { chapters: 28, volumes: 4 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-011" }], type: "MANGA", format: "MANHWA", title: "Muestra: El mapa de las estrellas", status: "FINISHED", score: 8.0, genres: ["Mystery", "Fantasy"], manga: { chapters: 63 } },
    { externalIds: [{ provider: MANGA_PREVIEW_PROVIDER, contentType: "MANGA", value: "demo-012" }], type: "MANGA", format: "NOVEL", title: "Muestra: La biblioteca sumergida", status: "RELEASING", score: 8.8, genres: ["Mystery", "Adventure"], manga: { volumes: 5 } }
];

const PAGE_SIZE = 8;

export function searchMangaPreview(query: string, genre: string, format: string, page: number): WorkSearchResponse {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const filtered = mangaPreviewWorks.filter((work) =>
        (!normalizedQuery || work.title.toLocaleLowerCase().includes(normalizedQuery))
        && (!genre || work.genres?.includes(genre))
        && (!format || work.format === format)
    );
    const start = (page - 1) * PAGE_SIZE;
    return {
        provider: MANGA_PREVIEW_PROVIDER,
        type: "MANGA",
        page,
        total: filtered.length,
        hasNextPage: start + PAGE_SIZE < filtered.length,
        works: filtered.slice(start, start + PAGE_SIZE)
    };
}

export function getMangaPreviewSections() {
    return {
        popular: mangaPreviewWorks.slice(0, 8),
        publishing: mangaPreviewWorks.filter((work) => work.status === "RELEASING").slice(0, 6),
        completed: mangaPreviewWorks.filter((work) => work.status === "FINISHED_PUBLISHING" || work.status === "FINISHED").slice(0, 6),
        novels: mangaPreviewWorks.filter((work) => work.format === "NOVEL").slice(0, 6)
    };
}
