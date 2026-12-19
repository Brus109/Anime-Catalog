import { workFormatLabel } from "./workFormatLabels";

test("reading presentation labels use only explicit AniList country metadata", () => {
    expect(workFormatLabel("MANGA", "JP")).toBe("Manga");
    expect(workFormatLabel("MANGA", "KR")).toBe("Manhwa");
    expect(workFormatLabel("MANGA", "CN")).toBe("Manhua");
    expect(workFormatLabel("MANGA")).toBe("Manga");
    expect(workFormatLabel("NOVEL", "KR")).toBe("Novela");
    expect(workFormatLabel("ONE_SHOT")).toBe("One-shot");
});
