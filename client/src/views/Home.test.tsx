import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Home from "./Home";
import { fetchJsonCached } from "../utils/apiCache";

jest.mock("../utils/apiCache", () => ({ fetchJsonCached: jest.fn() }));
jest.mock("swiper/react", () => {
    const ReactMock = jest.requireActual<typeof import("react")>("react");
    const SwiperSlide = ({ children }: { children: React.ReactNode }) => <div className="swiper-slide">{children}</div>;
    const Swiper = ({ children }: { children: React.ReactNode }) => {
        const slides = ReactMock.Children.toArray(children).filter((child) => ReactMock.isValidElement(child) && child.type === SwiperSlide);
        return <div className="swiper"><div className="swiper-wrapper">{slides}</div></div>;
    };
    return { Swiper, SwiperSlide };
}, { virtual: true });
jest.mock("swiper/modules", () => ({ Autoplay: {}, Navigation: {} }), { virtual: true });
jest.mock("swiper/css", () => ({}), { virtual: true });
jest.mock("swiper/css/navigation", () => ({}), { virtual: true });

const runtimeEnv = process.env as unknown as { NODE_ENV: string; REACT_APP_CATALOG_PREVIEW?: string };
const originalNodeEnv = process.env.NODE_ENV;
const originalPreviewSetting = process.env.REACT_APP_CATALOG_PREVIEW;
const fetchJsonCachedMock = fetchJsonCached as jest.Mock;

function setAnimeResponses() {
    fetchJsonCachedMock.mockImplementation((url: string) => {
        if (url.endsWith("/popular")) return Promise.resolve([{ id: 9, title: "Anime real de prueba", image: "https://fixture.invalid/anime.jpg" }]);
        if (url.endsWith("/season")) return Promise.resolve([]);
        if (url.endsWith("/upcoming")) return Promise.resolve([]);
        return Promise.reject(new Error(`Unexpected request: ${url}`));
    });
}

beforeEach(() => {
    runtimeEnv.NODE_ENV = "development";
    runtimeEnv.REACT_APP_CATALOG_PREVIEW = "fixture";
    fetchJsonCachedMock.mockReset();
    setAnimeResponses();
});

afterEach(() => {
    runtimeEnv.NODE_ENV = originalNodeEnv;
    if (originalPreviewSetting === undefined) delete runtimeEnv.REACT_APP_CATALOG_PREVIEW;
    else runtimeEnv.REACT_APP_CATALOG_PREVIEW = originalPreviewSetting;
});

test("adds labeled manga formats and fixture relations without extra provider requests", async () => {
    render(<MemoryRouter><Home /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: "Muestras de manhwa" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("datos de muestra locales");
    expect(screen.getByRole("heading", { name: "Muestras de manhua" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Muestras de novelas ligeras" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Descubre su obra original" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Del manga al anime" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Catálogo de anime" })).toHaveAttribute("href", "/anime");
    expect(screen.getByRole("link", { name: "Catálogo de manga" })).toHaveAttribute("href", "/manga");

    const manhwaHeading = screen.getByRole("heading", { name: "Muestras de manhwa" });
    const section = manhwaHeading.closest("section");
    expect(section?.querySelector(".swiper-wrapper > .swiper-slide")).toBeInTheDocument();
    const workLinks = screen.getAllByText("Muestra: Bajo el cielo azul").map((title) => title.closest("a"));
    expect(workLinks.some((link) => link?.getAttribute("href") === "/works/catalog-preview/manga/demo-002")).toBe(true);
    expect(fetchJsonCachedMock).toHaveBeenCalledTimes(3);
    expect(fetchJsonCachedMock.mock.calls.map(([url]) => url).every((url: string) => !url.includes("/works/"))).toBe(true);
});

test("does not expose local manga fixtures when preview mode is disabled", async () => {
    runtimeEnv.NODE_ENV = "production";
    render(<MemoryRouter><Home /></MemoryRouter>);

    await waitFor(() => expect(fetchJsonCachedMock).toHaveBeenCalledTimes(3));
    expect(screen.queryByText("Previsualización de desarrollo")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Muestras de manhwa" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Más populares" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Anime de temporada" })).not.toBeInTheDocument();
});
