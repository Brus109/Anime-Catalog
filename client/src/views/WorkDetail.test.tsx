import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import WorkDetail from "./WorkDetail";
import { Work, WorkRecommendationsResponse, WorkRelationsResponse } from "../types/work";
import { LibraryProvider } from "../hooks/useLibrary";

function response(data: unknown, ok = true, status = 200) {
    return Promise.resolve({ ok, status, json: async () => data } as Response);
}

function LocationText() {
    const location = useLocation();
    return <output data-testid="path">{location.pathname}</output>;
}

function renderDetail(provider: string, type: string, id: string) {
    return render(
        <MemoryRouter initialEntries={[`/works/${provider}/${type}/${id}`]}>
            <LibraryProvider>
                <LocationText />
                <Routes><Route path="/works/:provider/:type/:id" element={<WorkDetail />} /></Routes>
            </LibraryProvider>
        </MemoryRouter>
    );
}

function setupFetch(work: Work, relations: WorkRelationsResponse, recommendations: WorkRecommendationsResponse) {
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/relations")) return response(relations);
        if (url.endsWith("/recommendations")) return response(recommendations);
        return response(work);
    });
    return fetchMock;
}

beforeEach(() => {
    sessionStorage.clear();
    global.fetch = jest.fn();
});

test("renders manga details and keeps cross-format relations separate from recommendations", async () => {
    const manga: Work = {
        externalIds: [{ provider: "fixture", contentType: "MANGA", value: "m-101" }],
        type: "MANGA",
        format: "MANGA",
        title: "Fixture manga",
        alternativeTitles: ["Alternate title"],
        coverImage: "https://fixture.test/cover.jpg",
        bannerImage: "https://fixture.test/banner.jpg",
        synopsis: "A fixture synopsis.",
        score: 8.42,
        popularity: 1290,
        status: "FINISHED_PUBLISHING",
        genres: ["Adventure"],
        manga: { chapters: 120, volumes: 14, authors: ["Author"], illustrators: ["Artist"], publisher: "Fixture Press", magazine: "Fixture Monthly", publishingStart: "2018-02-03" }
    };
    const relatedAnime: Work = {
        externalIds: [{ provider: "fixture", contentType: "ANIME", value: "a-202" }],
        type: "ANIME", format: "TV", title: "Adaptation", anime: { episodes: 24, durationMinutes: 23 }
    };
    const recommendedManga: Work = {
        externalIds: [{ provider: "fixture", contentType: "MANGA", value: "m-303" }],
        type: "MANGA", format: "MANHWA", title: "Another manhwa"
    };
    setupFetch(manga, {
        provider: "fixture", source: manga.externalIds[0],
        relations: [{ relationType: "ADAPTATION", work: relatedAnime }]
    }, {
        provider: "fixture", source: manga.externalIds[0], recommendations: [recommendedManga]
    });

    renderDetail("fixture", "manga", "m-101");
    expect(await screen.findByRole("heading", { name: "Fixture manga" })).toBeInTheDocument();
    expect(screen.getByText("Alternate title")).toBeInTheDocument();
    expect(screen.getByText("120", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("14", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("Author", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("Artist", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("Autor")).toBeInTheDocument();
    expect(screen.getByText("Ilustrador")).toBeInTheDocument();
    expect(screen.getByText("Fixture Press")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Obras relacionadas" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Recomendaciones" })).toBeInTheDocument();

    const animeLink = screen.getByRole("link", { name: "Ver Adaptation" });
    expect(animeLink).toHaveAttribute("href", "/works/fixture/anime/a-202");
    fireEvent.click(animeLink);
    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/works/fixture/anime/a-202"));
});

test("renders a manhwa with unknown counts and no cover or banner without inventing metadata", async () => {
    const manhwa: Work = {
        externalIds: [{ provider: "fixture", contentType: "MANGA", value: "m-404" }],
        type: "MANGA", format: "MANHWA", title: "Coverless manhwa", manga: { chapters: null, volumes: null }
    };
    setupFetch(manhwa, { provider: "fixture", source: manhwa.externalIds[0], relations: [] }, { provider: "fixture", source: manhwa.externalIds[0], recommendations: [] });
    renderDetail("fixture", "manga", "m-404");

    expect(await screen.findByRole("heading", { name: "Coverless manhwa" })).toBeInTheDocument();
    expect(screen.getByText("Lectura", { selector: ".detail-eyebrow" })).toBeInTheDocument();
    expect(screen.getByText("Manhwa", { selector: ".detail-subtitle" })).toBeInTheDocument();
    expect(screen.getByText("Portada no disponible")).toBeInTheDocument();
    expect(screen.queryByText("Capítulos")).not.toBeInTheDocument();
    expect(screen.queryByText("Volúmenes")).not.toBeInTheDocument();
    expect(screen.queryByText("Sinopsis")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Obras relacionadas" })).not.toBeInTheDocument();
});

test("shows only available anime episode, duration and airing metadata on a generic work detail", async () => {
    const anime: Work = {
        externalIds: [{ provider: "anilist", contentType: "ANIME", value: "a-808" }],
        type: "ANIME", format: "TV", title: "Anime with schedule",
        anime: { episodes: 12, durationMinutes: 24, season: "fall", year: 2025, airingStart: "2025-10-01" }
    };
    setupFetch(anime, { provider: "anilist", source: anime.externalIds[0], relations: [] }, { provider: "anilist", source: anime.externalIds[0], recommendations: [] });
    renderDetail("anilist", "anime", "a-808");

    expect(await screen.findByRole("heading", { name: "Anime with schedule" })).toBeInTheDocument();
    expect(screen.getByText("12", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("24 min por episodio")).toBeInTheDocument();
    expect(screen.getByText("Otoño 2025")).toBeInTheDocument();
    expect(screen.queryByText("Capítulos")).not.toBeInTheDocument();
    expect(screen.queryByText("Volúmenes")).not.toBeInTheDocument();
});

test("shows a dedicated unavailable-provider state without pretending to have manga data", async () => {
    (global.fetch as jest.Mock).mockImplementation(() => response({ error: "Provider does not support manga details.", code: "TYPE_NOT_SUPPORTED" }, false, 501));
    renderDetail("anilist", "manga", "not-real");

    expect(await screen.findByRole("heading", { name: "Esta obra no está disponible en la fuente activa." })).toBeInTheDocument();
    expect(screen.getByText(/No se consultaron fuentes alternativas/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver al catálogo" })).toHaveAttribute("href", "/search");
});

test("shows loading skeleton and reports a missing detail response", async () => {
    let resolveDetail: ((value: Response) => void) | undefined;
    (global.fetch as jest.Mock).mockImplementation((input: RequestInfo | URL) => {
        if (String(input).endsWith("/relations")) return response({ relations: [] });
        if (String(input).endsWith("/recommendations")) return response({ recommendations: [] });
        return new Promise<Response>((resolve) => { resolveDetail = resolve; });
    });
    renderDetail("fixture", "manga", "m-500");
    expect(screen.getByRole("main", { name: "Cargando detalles" })).toHaveAttribute("aria-busy", "true");

    resolveDetail?.(response({ error: "Work was not found." }, false, 404) as unknown as Response);
    expect(await screen.findByRole("heading", { name: "No pudimos cargar esta ficha." })).toBeInTheDocument();
});
