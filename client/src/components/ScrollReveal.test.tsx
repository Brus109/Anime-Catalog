import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "fs";
import { join } from "path";
import ScrollReveal from "./ScrollReveal";

const originalIntersectionObserver = window.IntersectionObserver;
let styleElement: HTMLStyleElement;

beforeEach(() => {
    const globalStyles = readFileSync(join(process.cwd(), "src/index.css"), "utf8").split(/\r?\n/).slice(1).join("\n");
    const carouselStyles = readFileSync(join(process.cwd(), "src/styles/AnimeCarousel.css"), "utf8");
    styleElement = document.createElement("style");
    styleElement.textContent = `${globalStyles}\n${carouselStyles}`;
    document.head.appendChild(styleElement);
});

afterEach(() => {
    styleElement.remove();
    Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: originalIntersectionObserver });
});

test("carousel content stays visibly styled when IntersectionObserver never reports visibility", () => {
    class IdleObserver {
        observe = jest.fn();
        unobserve = jest.fn();
        disconnect = jest.fn();
    }
    Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: IdleObserver });
    const onNavigate = jest.fn();

    render(
        <ScrollReveal as="section" className="carousel-section">
            <header className="carousel-header"><h2>Más populares</h2></header>
            <div className="swiper"><div className="swiper-wrapper"><div className="swiper-slide"><a href="/anime/1" onClick={onNavigate} className="slideCard"><span>Anime visible</span></a></div></div></div>
        </ScrollReveal>
    );

    const heading = screen.getByRole("heading", { name: "Más populares" });
    const section = heading.closest("section") as HTMLElement;
    const slide = document.querySelector<HTMLElement>(".swiper-slide");
    expect(slide).not.toBeNull();
    expect(getComputedStyle(section).opacity).toBe("1");
    expect(getComputedStyle(heading).opacity).toBe("1");
    expect(getComputedStyle(slide!).opacity).toBe("1");

    fireEvent.click(screen.getByRole("link", { name: "Anime visible" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
});

test("marks content revealed immediately when IntersectionObserver is unavailable", () => {
    Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: undefined });
    render(<ScrollReveal as="section"><p>Contenido disponible</p></ScrollReveal>);
    const section = screen.getByText("Contenido disponible").closest("section") as HTMLElement;
    expect(section).toHaveClass("is-revealed");
    expect(getComputedStyle(section).opacity).toBe("1");
});

test("runs the reveal animation after the observer reports an intersection", () => {
    let onIntersection: IntersectionObserverCallback | undefined;
    class ActiveObserver {
        constructor(callback: IntersectionObserverCallback) { onIntersection = callback; }
        observe = jest.fn();
        unobserve = jest.fn();
        disconnect = jest.fn();
    }
    Object.defineProperty(window, "IntersectionObserver", { configurable: true, value: ActiveObserver });
    render(<ScrollReveal as="section"><p>Anime visible</p></ScrollReveal>);

    const section = screen.getByText("Anime visible").closest("section") as HTMLElement;
    expect(getComputedStyle(section).opacity).toBe("1");
    onIntersection?.([{ isIntersecting: true, target: section } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(section).toHaveClass("is-revealed");
    expect(styleElement.textContent).toContain(".scroll-reveal.is-revealed { animation: scroll-reveal-enter");
    expect(styleElement.textContent).toContain("@keyframes scroll-reveal-enter");
    expect(styleElement.textContent).toContain(".carousel-section .swiper-wrapper { flex-direction: row");
});

test("keeps poster dimensions bounded at desktop, tablet, and mobile widths", () => {
    const carouselStyles = readFileSync(join(process.cwd(), "src/styles/AnimeCarousel.css"), "utf8");
    expect(carouselStyles).toContain("flex: 0 0 clamp(170px, 14vw, 200px); width: clamp(170px, 14vw, 200px)");
    expect(carouselStyles).toContain("@media (max-width: 900px)");
    expect(carouselStyles).toContain("flex-basis: clamp(170px, 23vw, 185px)");
    expect(carouselStyles).toContain("@media (max-width: 650px)");
    expect(carouselStyles).toContain("flex-basis: clamp(150px, 44vw, 170px)");
    expect(carouselStyles).toContain("aspect-ratio: 2 / 3");
    expect(carouselStyles).toContain(".carousel-section .swiper { width: 100%; max-width: 100%; overflow: hidden");
});
