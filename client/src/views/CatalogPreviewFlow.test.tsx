import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Search from "./Search";
import WorkDetail from "./WorkDetail";
import { LibraryProvider } from "../hooks/useLibrary";

describe("local manga preview journey", () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalPreviewSetting = process.env.REACT_APP_CATALOG_PREVIEW;
    const runtimeEnv = process.env as unknown as { NODE_ENV: string; REACT_APP_CATALOG_PREVIEW?: string };

    beforeEach(() => {
        runtimeEnv.NODE_ENV = "development";
        runtimeEnv.REACT_APP_CATALOG_PREVIEW = "fixture";
    });

    afterEach(() => {
        runtimeEnv.NODE_ENV = originalNodeEnv;
        if (originalPreviewSetting === undefined) delete runtimeEnv.REACT_APP_CATALOG_PREVIEW;
        else runtimeEnv.REACT_APP_CATALOG_PREVIEW = originalPreviewSetting;
    });

    it("searches manhwa, opens its details, then follows its anime adaptation without network calls", async () => {
        const fetchSpy = jest.fn();
        global.fetch = fetchSpy as jest.Mock;

        render(
            <MemoryRouter initialEntries={["/search?q=Muestra&type=MANGA&format=MANHWA"]}>
                <LibraryProvider>
                    <Routes>
                        <Route path="/search" element={<Search />} />
                        <Route path="/works/:provider/:type/:id" element={<WorkDetail />} />
                    </Routes>
                </LibraryProvider>
            </MemoryRouter>
        );

        expect(await screen.findByText("Vista de desarrollo · proveedor simulado")).toBeInTheDocument();
        fireEvent.click((await screen.findAllByRole("link", { name: /Ver obra/i }))[0]);
        expect(screen.getByRole("main", { name: "Cargando detalles" })).toHaveAttribute("aria-busy", "true");
        expect(await screen.findByRole("heading", { name: "Muestra: Bajo el cielo azul" })).toBeInTheDocument();
        expect(screen.getByText("Portada no disponible")).toBeInTheDocument();
        expect(await screen.findByRole("group", { name: "Adaptaciones al anime" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("link", { name: "Ver Muestra: Las luces de Aster" }));
        expect(await screen.findByRole("heading", { name: "Muestra: Las luces de Aster" })).toBeInTheDocument();
        expect(screen.getByRole("group", { name: "Obra original" })).toBeInTheDocument();
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("renders a preview-specific missing-work state for unknown fixture identifiers", async () => {
        global.fetch = jest.fn() as jest.Mock;
        render(
            <MemoryRouter initialEntries={["/works/catalog-preview/manga/does-not-exist"]}>
                <LibraryProvider><Routes><Route path="/works/:provider/:type/:id" element={<WorkDetail />} /></Routes></LibraryProvider>
            </MemoryRouter>
        );

        expect(await screen.findByText("Esta obra no existe en el catálogo de muestra.")).toBeInTheDocument();
        expect(global.fetch).not.toHaveBeenCalled();
    });
});
