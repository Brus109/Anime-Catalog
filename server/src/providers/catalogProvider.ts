import {
    ExternalId,
    Work,
    WorkRelation,
    WorkSearchQuery,
    WorkSearchResult,
    WorkFormat,
    WorkType
} from '../types/work';

export type CatalogCapability =
    | 'search'
    | 'details'
    | 'relations'
    | 'recommendations'
    | 'popular'
    | 'trending'
    | 'seasonal'
    | 'upcoming'
    | 'anime-details'
    | 'manga-details'
    | 'anime-search'
    | 'manga-search';

export type CatalogSearchFilter = 'genre' | 'format' | 'status';

export interface CatalogRecommendation extends Work {
    votes?: number | null;
    fallback?: boolean;
}

export interface CatalogProvider {
    readonly id: string;
    readonly capabilities: ReadonlySet<CatalogCapability>;
    /** Restricts media types the provider can actually search and resolve. Omit only for legacy providers. */
    readonly supportedTypes?: ReadonlySet<WorkType>;
    readonly searchFilters?: ReadonlySet<CatalogSearchFilter>;
    readonly searchFormats?: Partial<Record<WorkType, readonly WorkFormat[]>>;
    search(query: WorkSearchQuery): Promise<WorkSearchResult>;
    getDetails(externalId: ExternalId): Promise<Work | null>;
    getRelations?(externalId: ExternalId): Promise<WorkRelation[]>;
    getRecommendations?(externalId: ExternalId): Promise<CatalogRecommendation[]>;
    getPopular?(type: WorkType, page?: number, format?: WorkFormat): Promise<WorkSearchResult>;
    getTrending?(type: WorkType, page?: number): Promise<WorkSearchResult>;
    getSeasonal?(type: WorkType): Promise<WorkSearchResult>;
    getUpcoming?(type: WorkType): Promise<WorkSearchResult>;
}

