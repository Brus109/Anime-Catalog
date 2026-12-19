import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import CatalogPage, { isMangaCatalogPreviewEnabled } from "./CatalogPage";

const capabilities = {
    provider: "anilist",
    supportedTypes: ["ANIME"],
    operations: { search: true, popular: true, trending: false, details: true, relations: true, recommendations: true },
    searchFilters: ["genre"]
};

const fixtureCapabilities = {
    provider: "animerep-dev-fixture",
    supportedTypes: ["ANIME", "MANGA"],
    operations: { search: true, popular: true, trending: false, details: true, relations: true, recommendations: true },
    searchFilters: ["genre", "format", "status"],
    searchFormats: { ANIME: ["TV", "MOVIE"], MANGA: ["MANGA", "MANHWA", "MANHUA", "NOVEL", "ONE_SHOT"] }
};

const anime = { id: 5114, title: "Fullmetal Alchemist: Brotherhood", image: "https://images.example/anime.jpg", genres: ["Action"], episodes: 64, season: "SPRING", year: 2009, studios: ["Bones"] };

function jsonResponse(data: unknown, ok = true) {
    return { ok, json: async () => data } as Response;
}

function renderAt(path: string, element: React.ReactNode) {
    return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={element} /></Routes></MemoryRouter>);
}

describe("CatalogPage", () => {
    beforeEach(() => {
        sessionStorage.clear();
    });

    it("loads anime lists from the existing endpoints and opens detail links", async () => {
        global.fetch = jest.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith("/works/capabilities")) return jsonResponse(capabilities);
            if (url.endsWith("/popular")) return jsonResponse([anime, { ...anime, id: 5100, title: "Popular de prueba" }]);
            if (url.endsWith("/season")) return jsonResponse([{ ...anime, id: 101, title: "Temporada actual" }]);
            if (url.endsWith("/upcoming")) return jsonResponse([{ ...anime, id: 102, title: "Próximo estreno" }]);
            throw new Error(`Unexpected request: ${url}`);
        }) as jest.Mock;

        renderAt("/anime", <CatalogPage type="ANIME" />);

        expect(await screen.findByText("Fullmetal Alchemist: Brotherhood")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Más populares" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Temporada en curso" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Próximamente" })).toBeInTheDocument();
        expect(screen.queryByText(/Tendencias/i)).not.toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Ver detalles" })).toHaveAttribute("href", "/anime/5114");
        expect(global.fetch).toHaveBeenCalledTimes(4);
    });

    it("does not request manga when the active provider does not support it", async () => {
        global.fetch = jest.fn(async () => jsonResponse(capabilities)) as jest.Mock;
        renderAt("/manga", <CatalogPage type="MANGA" />);

        expect(await screen.findByRole("heading", { name: "El catálogo de lectura aún no está disponible." })).toBeInTheDocument();
        expect(screen.getByText(/no ofrece obras de lectura/)).toBeInTheDocument();
        const requestedUrls = (global.fetch as jest.Mock).mock.calls.map(([url]) => String(url));
        expect(requestedUrls.every((url) => url.endsWith("/works/capabilities"))).toBe(true);
        expect(requestedUrls.some((url) => /\/works\/(search|popular)|\/manga/i.test(url))).toBe(false);
    });

    it("renders labeled local manga formats only when preview mode is explicitly enabled", async () => {
        const fetchSpy = jest.fn();
        global.fetch = fetchSpy as jest.Mock;
        renderAt("/manga", <CatalogPage type="MANGA" previewEnabled />);

        expect(await screen.findByText("Vista de desarrollo · proveedor simulado")).toBeInTheDocument();
        expect(screen.getAllByText("Muestra: La ciudad de papel").length).toBeGreaterThan(0);
        expect(screen.getAllByText("Manhwa").length).toBeGreaterThan(0);
        expect(screen.getAllByText("Manhua").length).toBeGreaterThan(0);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("loads reading catalogs from provider capabilities and groups every returned format", async () => {
        const works = [
            ["dev-manga-001", "MANGA", "JP", "Manga sample"], ["dev-manhwa-001", "MANGA", "KR", "Manhwa sample"],
            ["dev-manhua-001", "MANGA", "CN", "Manhua sample"], ["dev-novel-001", "NOVEL", "", "Novel sample"],
            ["dev-oneshot-001", "ONE_SHOT", "JP", "One shot sample"]
        ].map(([id, format, country, title]) => ({
            externalIds: [{ provider: "animerep-dev-fixture", contentType: "MANGA", value: id }],
            type: "MANGA", format, origin: country ? { countryCode: country } : undefined, title, coverImage: "data:image/svg+xml,fixture"
        }));
        global.fetch = jest.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith("/works/capabilities")) return jsonResponse(fixtureCapabilities);
            if (url.includes("/works/popular?type=MANGA")) {
                const format = new URL(url).searchParams.get("format");
                return jsonResponse({ provider: "animerep-dev-fixture", type: "MANGA", page: 1, hasNextPage: false, works: works.filter((work) => {
                    if (format === "MANGA") return work.format === "MANGA" && work.origin?.countryCode === "JP";
                    if (format === "MANHWA") return work.format === "MANGA" && work.origin?.countryCode === "KR";
                    if (format === "MANHUA") return work.format === "MANGA" && work.origin?.countryCode === "CN";
                    return work.format === format;
                }) });
            }
            if (url.includes("/works/search?type=MANGA&status=RELEASING")) return jsonResponse({ provider: "animerep-dev-fixture", type: "MANGA", page: 1, works: [] });
            throw new Error(`Unexpected request: ${url}`);
        }) as jest.Mock;

        renderAt("/manga", <CatalogPage type="MANGA" previewEnabled={false} />);
        for (const title of ["Manga sample", "Manhwa sample", "Manhua sample", "Novel sample", "One shot sample"]) {
            expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
        }
        expect(screen.getByRole("heading", { name: "Manga popular" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Manhwa popular" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Manhua popular" })).toBeInTheDocument();
        expect(screen.getAllByRole("link", { name: "Ver obra" })[0]).toHaveAttribute("href", "/works/animerep-dev-fixture/manga/dev-manga-001");
        expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining("/works/popular?type=MANGA&format=MANHWA"), expect.anything());
        expect((global.fetch as jest.Mock).mock.calls.every(([url]) => String(url).startsWith("http://localhost:5000/api/"))).toBe(true);
    });

    it("uses the provider search and pagination contract for genre exploration", async () => {
        const matchingWork = {
            externalIds: [{ provider: "anilist", contentType: "ANIME", value: "900" }],
            type: "ANIME", title: "Anime de acción", coverImage: null, format: "TV"
        };
        global.fetch = jest.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.endsWith("/works/capabilities")) return jsonResponse(capabilities);
            if (url.endsWith("/popular") || url.endsWith("/season") || url.endsWith("/upcoming")) return jsonResponse([]);
            if (url.includes("/works/search")) return jsonResponse({ provider: "anilist", type: "ANIME", works: [matchingWork], page: 1, hasNextPage: false });
            throw new Error(`Unexpected request: ${url}`);
        }) as jest.Mock;

        renderAt("/anime", <CatalogPage type="ANIME" />);
        fireEvent.click(await screen.findByRole("button", { name: "Action" }));

        expect(await screen.findByText("Anime de acción")).toBeInTheDocument();
        await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining("genre=Action"), expect.anything()));
    });
});

describe("manga preview configuration", () => {
    it("requires development and the exact fixture setting", () => {
        expect(isMangaCatalogPreviewEnabled("development", "fixture")).toBe(true);
        expect(isMangaCatalogPreviewEnabled("production", "fixture")).toBe(false);
        expect(isMangaCatalogPreviewEnabled("development", "true")).toBe(false);
    });
});
