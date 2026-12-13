export const LIBRARY_STATUSES = [
    "want_to_watch",
    "watched",
    "watching",
    "dropped"
] as const;

export type LibraryStatus = typeof LIBRARY_STATUSES[number];

export type LibraryEntry = {
    id: number;
    animeId: number;
    title: string;
    image: string;
    status: LibraryStatus;
    createdAt: string;
    updatedAt: string;
};

export const LIBRARY_STATUS_LABELS: Record<LibraryStatus, string> = {
    want_to_watch: "Quiero ver",
    watched: "Vistos",
    watching: "Viendo",
    dropped: "Droppeados"
};
