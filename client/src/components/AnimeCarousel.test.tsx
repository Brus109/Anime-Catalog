import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import AnimeCarousel from "./AnimeCarousel";

jest.mock("swiper/react", () => {
    const ReactMock = jest.requireActual<typeof import("react")>("react");
    const SwiperSlide = ({ children }: { children: React.ReactNode }) => <div className="swiper-slide" data-testid="swiper-slide">{children}</div>;
    const Swiper = ({ children, autoplay, slidesPerView }: { children: React.ReactNode; autoplay: unknown; slidesPerView: number | "auto" }) => {
        const directChildren = ReactMock.Children.toArray(children);
        const slides = directChildren.filter((child) => ReactMock.isValidElement(child) && child.type === SwiperSlide);
        const otherChildren = directChildren.filter((child) => !ReactMock.isValidElement(child) || child.type !== SwiperSlide);
        return <div data-testid="swiper" data-autoplay={String(Boolean(autoplay))} data-slides-per-view={String(slidesPerView)}><div className="swiper-wrapper">{slides}</div>{otherChildren}</div>;
    };
    return { Swiper, SwiperSlide };
}, { virtual: true });
jest.mock("swiper/modules", () => ({ Autoplay: {}, Navigation: {} }), { virtual: true });
jest.mock("swiper/css", () => ({}), { virtual: true });
jest.mock("swiper/css/navigation", () => ({}), { virtual: true });

test("uses an accessible cover fallback when a home carousel image fails", () => {
    render(
        <MemoryRouter>
            <AnimeCarousel title="Populares" animeList={[{ id: 5, title: "Muestra: Anime", image: "https://fixture.invalid/cover.jpg" }]} />
        </MemoryRouter>
    );

    fireEvent.error(screen.getByAltText("Portada de Muestra: Anime"));
    expect(screen.getByRole("img", { name: "Portada no disponible para Muestra: Anime" })).toBeInTheDocument();
});

test("disables automatic carousel motion for reduced-motion preferences", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn().mockReturnValue({ matches: true, addEventListener: jest.fn(), removeEventListener: jest.fn() });
    render(<MemoryRouter><AnimeCarousel title="Populares" animeList={[{ id: 5, title: "Anime", image: "" }]} /></MemoryRouter>);
    expect(screen.getByTestId("swiper")).toHaveAttribute("data-autoplay", "false");
    window.matchMedia = originalMatchMedia;
});

test("uses intrinsic slide widths so a short list cannot stretch its posters", () => {
    render(<MemoryRouter><AnimeCarousel title="Populares" animeList={[{ id: 5, title: "Anime", image: "" }]} /></MemoryRouter>);
    expect(screen.getByTestId("swiper")).toHaveAttribute("data-slides-per-view", "auto");
    expect(screen.getByTestId("swiper").querySelector(".swiper-wrapper > .swiper-slide")).toBeInTheDocument();
});

test("keeps anime cards as direct Swiper slides and preserves detail navigation", () => {
    render(
        <MemoryRouter initialEntries={["/"]}>
            <Routes>
                <Route path="/" element={<AnimeCarousel title="Populares" animeList={[{ id: 5, title: "Anime", image: "" }]} />} />
                <Route path="/anime/:id" element={<p>Ficha del anime</p>} />
            </Routes>
        </MemoryRouter>
    );

    const wrapper = screen.getByTestId("swiper").querySelector(".swiper-wrapper");
    expect(wrapper?.querySelectorAll(":scope > .swiper-slide")).toHaveLength(1);
    fireEvent.click(screen.getByRole("link", { name: /Anime/ }));
    expect(screen.getByText("Ficha del anime")).toBeInTheDocument();
});
