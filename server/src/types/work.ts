export type WorkType = 'ANIME' | 'MANGA' | 'UNKNOWN';

export type WorkFormat =
    | 'TV'
    | 'TV_SHORT'
    | 'MOVIE'
    | 'SPECIAL'
    | 'OVA'
    | 'ONA'
    | 'MUSIC'
    | 'MANGA'
    | 'MANHWA'
    | 'MANHUA'
    | 'NOVEL'
    | 'LIGHT_NOVEL'
    | 'ONE_SHOT'
    | 'DOUJINSHI'
    | 'UNKNOWN'
    | (string & {});

export interface WorkOrigin {
    countryCode?: string | null;
    label?: string | null;
}

export interface ExternalId {
    provider: string;
    contentType: WorkType;
    value: string;
}

export type WorkRelationType =
    | 'ADAPTATION'
    | 'PREQUEL'
    | 'SEQUEL'
    | 'PARENT'
    | 'SIDE_STORY'
    | 'CHARACTER'
    | 'SUMMARY'
    | 'ALTERNATIVE'
    | 'SPIN_OFF'
    | 'SOURCE'
    | 'COMPILATION'
    | 'CONTAINS'
    | 'OTHER'
    | 'UNKNOWN'
    | (string & {});

export interface AnimeDetails {
    episodes?: number | null;
    durationMinutes?: number | null;
    season?: string | null;
    year?: number | null;
    studios?: string[];
    airingStart?: string | null;
    airingEnd?: string | null;
}

export interface MangaDetails {
    chapters?: number | null;
    volumes?: number | null;
    authors?: string[];
    illustrators?: string[];
    publishingStart?: string | null;
    publishingEnd?: string | null;
    publisher?: string | null;
    magazine?: string | null;
}

export interface Work {
    externalIds: ExternalId[];
    type: WorkType;
    format?: WorkFormat | null;
    origin?: WorkOrigin | null;
    title: string;
    alternativeTitles?: string[];
    coverImage?: string | null;
    bannerImage?: string | null;
    popularity?: number | null;
    tags?: string[];
    synopsis?: string | null;
    genres?: string[];
    status?: string | null;
    score?: number | null;
    anime?: AnimeDetails;
    manga?: MangaDetails;
}

export interface WorkRelation {
    relationType: WorkRelationType;
    work: Work;
}

export interface WorkSearchQuery {
    query?: string;
    type?: WorkType;
    format?: WorkFormat;
    genres?: string[];
    status?: string;
    page?: number;
    perPage?: number;
}

export interface WorkSearchResult {
    works: Work[];
    page: number;
    hasNextPage?: boolean;
    total?: number | null;
}

