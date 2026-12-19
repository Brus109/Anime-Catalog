function identityHash(value: string): string {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
}

export function workCoverTransitionName(provider: string, type: string, id: string): string {
    return `work-cover-${identityHash(`${provider}:${type}:${id}`)}`;
}

export function prepareWorkCoverTransition(image: Element | null, provider: string, type: string, id: string) {
    if (!image || !("startViewTransition" in document)) return;

    document.querySelectorAll<HTMLElement>("[data-work-transition-cover]").forEach((cover) => {
        cover.style.removeProperty("view-transition-name");
        cover.removeAttribute("data-work-transition-cover");
    });

    const cover = image as HTMLElement;
    cover.style.setProperty("view-transition-name", workCoverTransitionName(provider, type, id));
    cover.dataset.workTransitionCover = "true";
}
