import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import WorkCard from "./WorkCard";

test("labels publication states correctly and replaces broken covers", () => {
    render(
        <MemoryRouter>
            <WorkCard
                provider="catalog-preview"
                index={0}
                work={{
                    externalIds: [{ provider: "catalog-preview", contentType: "MANGA", value: "sample" }],
                    type: "MANGA",
                    format: "MANHWA",
                    title: "Muestra: Obra con portada ausente",
                    coverImage: "https://fixture.invalid/cover.jpg",
                    status: "RELEASING",
                    manga: { chapters: 12 }
                }}
            />
        </MemoryRouter>
    );

    expect(screen.getByText("En publicación")).toBeInTheDocument();
    expect(screen.queryByText("En emisión")).not.toBeInTheDocument();
    fireEvent.error(screen.getByAltText("Portada de Muestra: Obra con portada ausente"));
    expect(screen.getByLabelText("Portada no disponible")).toBeInTheDocument();
});
