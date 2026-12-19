import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import RelatedWorks, { classifyWorkRelation } from "./RelatedWorks";
import { Work, WorkRelation } from "../types/work";

function work(type: "ANIME" | "MANGA", id: string, overrides: Partial<Work> = {}): Work {
    return {
        externalIds: [{ provider: "anilist", contentType: type, value: id }],
        type,
        title: `${type} ${id}`,
        ...overrides
    };
}

function relation(relationType: string, item: Work): WorkRelation {
    return { relationType, work: item };
}

function LocationPath() {
    const location = useLocation();
    return <output data-testid="path">{location.pathname}</output>;
}

test("classifies relation direction from the relation contract, not matching titles", () => {
    const originalManga = work("MANGA", "original", { format: "MANGA", title: "Same title" });
    const adaptationAnime = work("ANIME", "adaptation", { format: "TV", title: "Unrelated title" });

    expect(classifyWorkRelation("SOURCE", "ANIME", originalManga)).toBe("original");
    expect(classifyWorkRelation("ADAPTATION", "MANGA", adaptationAnime)).toBe("animeAdaptations");
    expect(classifyWorkRelation("ADAPTATION", "ANIME", work("MANGA", "manhwa", { format: "MANHWA" }))).toBe("otherAdaptations");
    expect(classifyWorkRelation("UNRECOGNIZED_RELATION", "ANIME", adaptationAnime)).toBe("other");
});

test("groups, deduplicates and labels narrative relations; unsupported manga remains visible but not clickable", () => {
    const sequel = work("ANIME", "2", { title: "Sequel", format: "TV", score: 8.1, status: "FINISHED", anime: { year: 2024 }, coverImage: "https://fixture.test/sequel.jpg" });
    const items = [
        relation("SOURCE", work("MANGA", "1", { title: "Original manga", format: "MANGA" })),
        relation("ADAPTATION", work("ANIME", "3", { title: "Anime adaptation", format: "MOVIE" })),
        relation("ADAPTATION", work("MANGA", "11", { title: "Manga adaptation", format: "MANGA" })),
        relation("ADAPTATION", work("MANGA", "12", { title: "Manhwa adaptation", format: "MANHWA" })),
        relation("SEQUEL", sequel),
        relation("SEQUEL", sequel),
        relation("PREQUEL", work("ANIME", "4", { title: "Prequel" })),
        relation("SPIN_OFF", work("MANGA", "5", { title: "Spin-off", format: "MANHWA" })),
        relation("ALTERNATIVE", work("MANGA", "6", { title: "Alternate" })),
        relation("SIDE_STORY", work("ANIME", "7", { title: "Side story" })),
        relation("REMAKE", work("ANIME", "8", { title: "Remake" })),
        relation("SUMMARY", work("ANIME", "9", { title: "Summary" })),
        relation("FUTURE_VALUE", work("MANGA", "10", { title: "Unknown relation" }))
    ];

    render(<MemoryRouter><RelatedWorks sourceType="ANIME" provider="anilist" supportedTypes={["ANIME"]} relations={items} /></MemoryRouter>);

    expect(screen.getByRole("heading", { name: "Obra original" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Adaptaciones al anime" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Adaptaciones a manga" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Adaptaciones a otros formatos" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Secuelas" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Precuelas" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Spin-offs" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Historias alternativas" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Historias secundarias" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Remakes" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Resúmenes" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Otras obras relacionadas" })).toBeInTheDocument();
    expect(document.querySelectorAll(".related-work-title")).toHaveLength(12);
    expect(screen.getByText("8.1 / 10")).toBeInTheDocument();
    expect(screen.getByText("2024")).toBeInTheDocument();
    expect(screen.getAllByText(/esta fuente no ofrece ficha para este formato/i)).toHaveLength(6);
    expect(screen.getByRole("img", { name: "Portada de Sequel" })).toHaveAttribute("loading", "lazy");
    expect(screen.queryByRole("link", { name: "Ver Original manga" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Manga", { selector: ".relation-format" })).toHaveLength(2);
    expect(document.querySelectorAll(".relation-badge, .relation-type")).toHaveLength(0);
});

test("labels a reading work with its available origin and preserves the AniList identity", () => {
    const manhwa = work("MANGA", "kr-10", { title: "Korean work", format: "MANGA", origin: { countryCode: "KR" } });
    render(<MemoryRouter><RelatedWorks sourceType="ANIME" provider="anilist" supportedTypes={["ANIME", "MANGA"]} relations={[relation("SOURCE", manhwa)]} /></MemoryRouter>);

    expect(screen.getByText("Manhwa", { selector: ".relation-format" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver Korean work" })).toHaveAttribute("href", "/works/anilist/manga/kr-10");
});

test("navigates from a manga to a supported anime work and allows collapsing categories", () => {
    const adaptation = work("ANIME", "333", { title: "Anime adaptation", format: "TV" });
    render(
        <MemoryRouter initialEntries={["/works/anilist/manga/22"]}>
            <LocationPath />
            <Routes>
                <Route path="/works/anilist/manga/22" element={<RelatedWorks sourceType="MANGA" provider="anilist" supportedTypes={["ANIME"]} relations={[relation("ADAPTATION", adaptation)]} />} />
                <Route path="/anime/:id" element={<p>Anime detail route</p>} />
            </Routes>
        </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Adaptaciones al anime" })).toBeInTheDocument();
    const adaptationGroup = screen.getByRole("group", { name: "Adaptaciones al anime" });
    fireEvent.click(within(adaptationGroup).getByRole("button", { name: /Adaptaciones al anime/ }));
    expect(screen.queryByRole("link", { name: "Ver Anime adaptation" })).not.toBeInTheDocument();
    fireEvent.click(within(adaptationGroup).getByRole("button", { name: /Adaptaciones al anime/ }));
    fireEvent.click(screen.getByRole("link", { name: "Ver Anime adaptation" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/anime/333");
    expect(screen.getByText("Anime detail route")).toBeInTheDocument();
});

test("expands long groups and hides the section when there are no relations", () => {
    const many = Array.from({ length: 7 }, (_, index) => relation("SEQUEL", work("ANIME", String(index), { title: `Sequel ${index}` })));
    const { rerender } = render(<MemoryRouter><RelatedWorks sourceType="ANIME" provider="anilist" relations={many} /></MemoryRouter>);
    const group = screen.getByRole("group", { name: /Secuelas/ });
    expect(within(group).getAllByRole("article")).toHaveLength(6);
    fireEvent.click(within(group).getByRole("button", { name: "Ver 1 más" }));
    expect(within(group).getAllByRole("article")).toHaveLength(7);

    rerender(<MemoryRouter><RelatedWorks sourceType="ANIME" provider="anilist" relations={[]} /></MemoryRouter>);
    expect(screen.queryByText("Universo conectado")).not.toBeInTheDocument();
});

test("falls back cleanly when a related cover fails to load", () => {
    const item = work("ANIME", "broken-cover", { title: "Broken cover", coverImage: "https://fixture.test/broken.jpg" });
    render(<MemoryRouter><RelatedWorks sourceType="ANIME" provider="anilist" relations={[relation("SEQUEL", item)]} /></MemoryRouter>);

    fireEvent.error(screen.getByRole("img", { name: "Portada de Broken cover" }));
    expect(screen.getByLabelText("Portada no disponible")).toBeInTheDocument();
});
