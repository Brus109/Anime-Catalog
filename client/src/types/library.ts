import { ExternalId, WorkType } from './work';

export const LIBRARY_STATUSES = [
    'want_to_watch',
    'watching',
    'watched',
    'dropped'
] as const;

export type LibraryStatus = typeof LIBRARY_STATUSES[number];
export type LibrarySource = 'legacy' | 'unified' | 'preview';
export type LibraryIdentityStatus = 'resolved' | 'pending_resolution';

export type LibraryEntry = {
    id: string;
    workId: string | null;
    animeId: number | null;
    type: WorkType;
    format: string | null;
    externalIds: ExternalId[];
    resolutionStatus: LibraryIdentityStatus;
    title: string;
    image: string | null;
    status: LibraryStatus;
    favorite: boolean;
    /** Present on unified-library responses; legacy API rows have no progress fields. */
    progressCount?: number;
    volumesRead?: number | null;
    /** User-owned score; distinct from any provider score. */
    personalScore?: number | null;
    /** Optional catalog totals. Absent values must remain unknown, not inferred. */
    totalCount?: number | null;
    totalVolumes?: number | null;
    createdAt: string;
    updatedAt: string;
    source: LibrarySource;
};
export type LegacyLibraryEntry = {
    id: number | string;
    animeId: number;
    title: string;
    image: string;
    status: LibraryStatus;
    createdAt: string;
    updatedAt: string;
};
