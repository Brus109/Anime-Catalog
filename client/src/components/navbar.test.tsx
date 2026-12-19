import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Navbar from "./navbar";

function LocationPath() {
    const location = useLocation();
    return <output data-testid="path">{location.pathname}{location.search}</output>;
}

beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
            provider: "anilist",
            type: "ALL",
            works: [
                { type: "ANIME", title: "Mixed Anime", format: "TV", coverImage: "anime.jpg", externalIds: [{ provider: "anilist", contentType: "ANIME", value: "5114" }] },
                { type: "MANGA", title: "Mixed Manhwa", format: "MANGA", origin: { countryCode: "KR" }, coverImage: "manhwa.jpg", externalIds: [{ provider: "anilist", contentType: "MANGA", value: "12345" }] }
            ]
        })
    });
});

function renderNavbar() {
    return render(
        <MemoryRouter initialEntries={["/"]}>
            <Navbar />
            <LocationPath />
            <Routes>
                <Route path="/" element={<p>Home</p>} />
                <Route path="/anime/:id" element={<p>Anime ficha</p>} />
                <Route path="/works/:provider/:type/:id" element={<p>Obra ficha</p>} />
                <Route path="/search" element={<p>Búsqueda unificada</p>} />
            </Routes>
        </MemoryRouter>
    );
}

test("uses unified anime and manga search and links to advanced results", async () => {
    renderNavbar();
    const search = screen.getByRole("searchbox", { name: "Buscar anime o manga" });
    fireEvent.change(search, { target: { value: "solo leveling" } });

    expect(await screen.findByRole("button", { name: /Mixed Anime/ })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Mixed Manhwa/ })).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining("/works/search?type=ALL&q=solo%20leveling"), expect.any(Object));
    fireEvent.click(screen.getByRole("link", { name: "Ver resultados y filtros avanzados" }));
    expect(screen.getByText("Búsqueda unificada")).toBeInTheDocument();
    expect(screen.getByTestId("path")).toHaveTextContent("/search?q=solo%20leveling&type=ALL");
});

test("navigates using the provider-scoped type and external id returned by search", async () => {
    renderNavbar();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar anime o manga" }), { target: { value: "mixed" } });
    fireEvent.click(await screen.findByRole("button", { name: /Mixed Manhwa/ }));

    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/works/anilist/manga/12345"));
    expect(screen.getByText("Obra ficha")).toBeInTheDocument();
});
