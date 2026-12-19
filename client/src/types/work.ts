export type WorkType = "ANIME" | "MANGA" | "UNKNOWN";
export type WorkFormat =
    | "TV" | "TV_SHORT" | "MOVIE" | "SPECIAL" | "OVA" | "ONA" | "MUSIC"
    | "MANGA" | "MANHWA" | "MANHUA" | "NOVEL" | "LIGHT_NOVEL" | "ONE_SHOT" | "DOUJINSHI" | "UNKNOWN" | (string & {});
export type WorkQueryType = "ALL" | "ANIME" | "MANGA";

export type ExternalId = {
    provider: string;
    contentType: WorkType;
    value: string;
};

export type WorkRelation = {
    relationType: string;
    work: Work;
};

export type WorkRelationsResponse = {
    provider: string;
    source: ExternalId;
    relations: WorkRelation[];
    supportedTypes?: WorkType[];
};

export type WorkRecommendationsResponse = {
    provider: string;
    source: ExternalId;
    recommendations: Work[];
};

export type Work = {
    externalIds: ExternalId[];
    type: WorkType;
    format?: WorkFormat | null;
    title: string;
    alternativeTitles?: string[];
    coverImage?: string | null;
    bannerImage?: string | null;
    popularity?: number | null;
    tags?: string[];
    origin?: { countryCode?: string | null; label?: string | null } | null;
    synopsis?: string | null;
    genres?: string[];
    status?: string | null;
    score?: number | null;
    anime?: {
        episodes?: number | null;
        durationMinutes?: number | null;
        season?: string | null;
        year?: number | null;
        studios?: string[];
        airingStart?: string | null;
        airingEnd?: string | null;
    };
    manga?: {
        chapters?: number | null;
        volumes?: number | null;
        authors?: string[];
        illustrators?: string[];
        publisher?: string | null;
        magazine?: string | null;
        publishingStart?: string | null;
        publishingEnd?: string | null;
    };
};

export type WorkSearchResponse = {
    provider: string;
    type: WorkQueryType;
    works: Work[];
    page: number;
    hasNextPage?: boolean;
    total?: number | null;
    unsupportedTypes?: WorkType[];
};

export type WorkCapabilities = {
    provider: string;
    supportedTypes: WorkType[];
    operations: {
        search: boolean;
        popular: boolean;
        trending?: boolean;
        details: boolean;
        relations: boolean;
        recommendations: boolean;
    };
    searchFilters: Array<"genre" | "format" | "status">;
    searchFormats?: Partial<Record<WorkType, WorkFormat[]>>;
};
