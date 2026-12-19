import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Search from "./Search";
import { WorkCapabilities, WorkSearchResponse } from "../types/work";

const animeCapabilities: WorkCapabilities = {
    provider: "anilist",
    supportedTypes: ["ANIME"],
    operations: { search: true, popular: true, details: true, relations: true, recommendations: true },
    searchFilters: ["genre"]
};

const mixedCapabilities: WorkCapabilities = {
    ...animeCapabilities,
    provider: "fixture",
    supportedTypes: ["ANIME", "MANGA"],
    searchFilters: ["genre", "format"],
    searchFormats: {
        ANIME: ["TV", "MOVIE"],
        MANGA: ["MANGA", "MANHWA", "MANHUA", "NOVEL", "ONE_SHOT"]
    }
};

function jsonResponse(data: unknown, ok = true) {
    return Promise.resolve({ ok, json: async () => data } as Response);
}

function LocationOutput() {
    const location = useLocation();
    return <output data-testid="current-search-url">{location.search}</output>;
}

function renderSearch(initialEntry: string) {
    return render(
        <MemoryRouter initialEntries={[initialEntry]}>
            <LocationOutput />
            <Routes><Route path="/search" element={<Search />} /></Routes>
        </MemoryRouter>
    );
}

beforeEach(() => {
    sessionStorage.clear();
    global.fetch = jest.fn();
});

test("searches anime through the generic endpoint and does not request unavailable manga", async () => {
    const workResponse: WorkSearchResponse = {
        provider: "anilist",
        type: "ANIME",
        page: 1,
        hasNextPage: false,
        works: [{
            externalIds: [{ provider: "anilist", contentType: "ANIME", value: "101" }],
            type: "ANIME",
            format: "TV",
            title: "Fixture anime",
            coverImage: "https://fixture.test/anime.jpg",
            anime: { episodes: 12, year: 2024 }
        }]
    };
    const fetchMock = global.fetch as jest.Mock;
    const urls: string[] = [];
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        return url.endsWith("/works/capabilities") ? jsonResponse(animeCapabilities) : jsonResponse(workResponse);
    });

    renderSearch("/search?q=Fixture%20anime&type=ANIME");
    expect((await screen.findAllByRole("heading", { name: "Fixture anime" })).length).toBeGreaterThan(0);
    expect(urls.some((url) => url.includes("/works/search?") && url.includes("type=ANIME"))).toBe(true);
    expect(screen.getByRole("link", { name: "Ver anime" })).toHaveAttribute("href", "/anime/101");

    fireEvent.click(screen.getByRole("tab", { name: /Manga/ }));
    expect(await screen.findByText("El catálogo de manga estará disponible más adelante.")).toBeInTheDocument();
    expect(urls.filter((url) => url.includes("/works/search?")).length).toBe(1);
});

test("supports fixture manga formats and displays only metadata supplied by the provider", async () => {
    const mangaResponse: WorkSearchResponse = {
        provider: "fixture",
        type: "MANGA",
        page: 1,
        hasNextPage: true,
        works: [{
            externalIds: [{ provider: "fixture", contentType: "MANGA", value: "m-8" }],
            type: "MANGA",
            format: "MANHWA",
            title: "Fixture manhwa",
            manga: { chapters: 42 }
        }]
    };
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).endsWith("/works/capabilities")
        ? jsonResponse(mixedCapabilities)
        : jsonResponse(mangaResponse));

    renderSearch("/search?q=Fixture%20manhwa&type=MANGA&format=MANHWA");
    expect((await screen.findAllByRole("heading", { name: "Fixture manhwa" })).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Manhwa").length).toBeGreaterThan(1);
    expect(screen.getByText("42 capítulos")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver obra" })).toHaveAttribute("href", "/works/fixture/manga/m-8");
    expect(screen.queryByText(/volúmenes/i)).not.toBeInTheDocument();
});

test("searches by the selected format and retains the fixture-scoped detail identity", async () => {
    const result: WorkSearchResponse = {
        provider: "animerep-dev-fixture", type: "MANGA", page: 1, hasNextPage: false,
        works: [{
            externalIds: [{ provider: "animerep-dev-fixture", contentType: "MANGA", value: "dev-novel-001" }],
            type: "MANGA", format: "NOVEL", title: "Fixture novel"
        }]
    };
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).endsWith("/works/capabilities")
        ? jsonResponse(mixedCapabilities)
        : jsonResponse(result));

    renderSearch("/search?type=MANGA");
    fireEvent.change(await screen.findByLabelText("Formato"), { target: { value: "NOVEL" } });
    fireEvent.click(screen.getByRole("button", { name: /Buscar/ }));

    expect(await screen.findByRole("heading", { name: "Fixture novel" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/works/search?type=MANGA"), expect.anything());
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("format=NOVEL"), expect.anything());
    expect(screen.getByRole("link", { name: "Ver obra" })).toHaveAttribute("href", "/works/animerep-dev-fixture/manga/dev-novel-001");
});

test("shows partial coverage and preserves the query when switching categories", async () => {
    const partialResponse: WorkSearchResponse = {
        provider: "anilist",
        type: "ALL",
        page: 1,
        total: null,
        unsupportedTypes: ["MANGA"],
        works: [{
            externalIds: [{ provider: "anilist", contentType: "ANIME", value: "102" }],
            type: "ANIME",
            title: "Partial result"
        }]
    };
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockImplementation((input: RequestInfo | URL) => String(input).endsWith("/works/capabilities")
        ? jsonResponse(animeCapabilities)
        : jsonResponse(partialResponse));

    renderSearch("/search?q=shared%20story&type=ALL&genre=Drama");
    expect(await screen.findByRole("heading", { name: "Partial result" })).toBeInTheDocument();
    expect(await screen.findByText(/Por ahora mostramos resultados de anime/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Anime" }));
    await waitFor(() => {
        const params = new URLSearchParams(screen.getByTestId("current-search-url").textContent || "");
        expect(params.get("q")).toBe("shared story");
        expect(params.get("genre")).toBe("Drama");
        expect(params.get("type")).toBe("ANIME");
    });
});

test("uses provider hasNextPage for pagination and retains URL page state", async () => {
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/works/capabilities")) return jsonResponse(animeCapabilities);
        const page = new URL(url).searchParams.get("page");
        return jsonResponse({
            provider: "anilist",
            type: "ANIME",
            page: Number(page),
            hasNextPage: page === "1",
            works: [{
                externalIds: [{ provider: "anilist", contentType: "ANIME", value: `page-${page}` }],
                type: "ANIME",
                title: `Page ${page}`
            }]
        } satisfies WorkSearchResponse);
    });

    renderSearch("/search?q=pagination&type=ANIME");
    expect(await screen.findByRole("heading", { name: "Page 1" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(await screen.findByRole("heading", { name: "Page 2" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("current-search-url")).toHaveTextContent("page=2"));
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeDisabled();
});
