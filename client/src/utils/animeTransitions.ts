export function prepareAnimeCoverTransition(image: Element | null, animeId: number) {
    if (!image || !("startViewTransition" in document)) return;

    document.querySelectorAll<HTMLElement>("[data-anime-transition-cover]").forEach((cover) => {
        cover.style.removeProperty("view-transition-name");
        cover.removeAttribute("data-anime-transition-cover");
    });

    const cover = image as HTMLElement;
    cover.style.setProperty("view-transition-name", `anime-cover-${animeId}`);
    cover.dataset.animeTransitionCover = "true";
}
