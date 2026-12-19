import { fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { ScrollPositionManager } from "./RouteTransition";

function DetailRoute() {
    const navigate = useNavigate();
    return <button type="button" onClick={() => navigate(-1)}>Regresar al catálogo</button>;
}

test("restores the prior scroll position when browser history returns to search", () => {
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const originalScrollTo = window.scrollTo;
    Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
    window.scrollTo = ((options?: ScrollToOptions | number, y?: number) => {
        const top = typeof options === "object" ? options.top || 0 : y || 0;
        Object.defineProperty(window, "scrollY", { configurable: true, value: top });
    }) as typeof window.scrollTo;

    render(
        <MemoryRouter initialEntries={["/search?q=muestra&type=ALL&genre=Drama"]}>
            <ScrollPositionManager />
            <Routes>
                <Route path="/search" element={<><h1>Resultados filtrados</h1><Link to="/works/catalog-preview/manga/demo-002">Abrir obra</Link></>} />
                <Route path="/works/:provider/:type/:id" element={<DetailRoute />} />
            </Routes>
        </MemoryRouter>
    );

    Object.defineProperty(window, "scrollY", { configurable: true, value: 420 });
    fireEvent.scroll(window);
    fireEvent.click(screen.getByRole("link", { name: "Abrir obra" }));
    fireEvent.click(screen.getByRole("button", { name: "Regresar al catálogo" }));

    expect(screen.getByRole("heading", { name: "Resultados filtrados" })).toBeInTheDocument();
    expect(window.scrollY).toBe(420);

    window.scrollTo = originalScrollTo;
    if (originalScrollY) Object.defineProperty(window, "scrollY", originalScrollY);
});
