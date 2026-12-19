import { getCatalogPreviewRelations, getCatalogPreviewWork, isCatalogPreviewEnabled, searchCatalogPreview } from "./catalogPreview";

describe("local catalog preview fixtures", () => {
    it("enables fixtures only for the explicit development setting", () => {
        expect(isCatalogPreviewEnabled("development", "fixture")).toBe(true);
        expect(isCatalogPreviewEnabled("production", "fixture")).toBe(false);
        expect(isCatalogPreviewEnabled("development", undefined)).toBe(false);
    });

    it("searches anime and reading formats together without external calls", () => {
        const results = searchCatalogPreview("Muestra", "ALL", "", "", 1);

        expect(results.works.some((work) => work.type === "ANIME")).toBe(true);
        expect(results.works.some((work) => work.type === "MANGA" && work.format === "MANHWA")).toBe(true);
        expect(results.works.some((work) => work.type === "MANGA" && work.format === "MANHUA")).toBe(true);
    });

    it("filters by content format and supports missing cover fields", () => {
        const results = searchCatalogPreview("", "MANGA", "", "MANHWA", 1);

        expect(results.works.length).toBeGreaterThan(0);
        expect(results.works.every((work) => work.format === "MANHWA")).toBe(true);
        expect(results.works.some((work) => !work.coverImage)).toBe(true);
    });

    it("provides real-shaped cross-format relations in both directions", () => {
        const manhwa = getCatalogPreviewWork("MANGA", "demo-002");
        const anime = getCatalogPreviewWork("ANIME", "demo-anime-001");
        const toAnime = getCatalogPreviewRelations("MANGA", "demo-002");
        const toManga = getCatalogPreviewRelations("ANIME", "demo-anime-001");

        expect(manhwa?.format).toBe("MANHWA");
        expect(toAnime.relations.some((relation) => relation.relationType === "ADAPTATION" && relation.work.type === "ANIME")).toBe(true);
        expect(toManga.relations.some((relation) => relation.relationType === "SOURCE" && relation.work.type === "MANGA")).toBe(true);
        expect(anime?.coverImage).toBeNull();
    });
});
