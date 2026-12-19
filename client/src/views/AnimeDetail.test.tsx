import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import AnimeDetail from "./AnimeDetail";
import { LibraryProvider } from "../hooks/useLibrary";

jest.mock("../components/Loading", () => () => <div role="status">Loading fixture</div>);

function response(data: unknown) {
    return Promise.resolve({ ok: true, json: async () => data } as Response);
}

function LocationPath() {
    const location = useLocation();
    return <output data-testid="path">{location.pathname}</output>;
}

beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    global.fetch = jest.fn();
});

test("anime details show generic cross-format relations and preserve anime navigation", async () => {
    const manga = {
        externalIds: [{ provider: "anilist", contentType: "MANGA", value: "601" }],
        type: "MANGA", format: "MANGA", title: "Source manga", score: 8.7, status: "FINISHED_PUBLISHING",
        manga: { publishingStart: "2019-01-01" }
    };
    const sequel = {
        externalIds: [{ provider: "anilist", contentType: "ANIME", value: "602" }],
        type: "ANIME", format: "TV", title: "Anime sequel", anime: { year: 2025 }
    };
    const urls: string[] = [];
    (global.fetch as jest.Mock).mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes("/works/anilist/anime/600/relations")) return response({
            provider: "anilist", supportedTypes: ["ANIME"],
            source: { provider: "anilist", contentType: "ANIME", value: "600" },
            relations: [{ relationType: "SOURCE", work: manga }, { relationType: "SEQUEL", work: sequel }]
        });
        return response({
            id: 600, title: "Fixture anime", image: "https://fixture.test/anime.jpg", synopsis: "Synopsis",
            episodes: 12, duration: 24, score: 8.2, genres: ["Drama"], status: "FINISHED", season: "fall", year: 2024, studios: ["Studio"]
        });
    });

    render(
        <MemoryRouter initialEntries={["/anime/600"]}>
            <LibraryProvider>
                <LocationPath />
                <Routes>
                    <Route path="/anime/:id" element={<AnimeDetail />} />
                    <Route path="/works/:provider/:type/:id" element={<p>Generic work detail route</p>} />
                </Routes>
            </LibraryProvider>
        </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "Historias conectadas" })).toBeInTheDocument();
    expect(screen.getByText("24 min por episodio")).toBeInTheDocument();
    fireEvent.error(screen.getByAltText("Portada de Fixture anime"));
    expect(screen.getByText("Portada no disponible")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Obra original" })).toBeInTheDocument();
    expect(screen.getByText("Relación verificada; esta fuente no ofrece ficha para este formato")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Secuelas" })).toBeInTheDocument();
    expect(urls.some((url) => url.includes("/api/anime/600/relations"))).toBe(false);
    expect(urls.some((url) => url.includes("/api/works/anilist/anime/600/relations"))).toBe(true);

    fireEvent.click(screen.getByRole("link", { name: "Ver Anime sequel" }));
    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/anime/602"));
});
