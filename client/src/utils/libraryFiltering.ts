import { LibraryEntry, LibraryStatus } from '../types/library';
import { filterLibraryEntries, LibraryCategory } from '../components/library/LibraryTabs';

export type LibrarySort = 'title-asc' | 'title-desc' | 'recent' | 'oldest' | 'updated' | 'score-asc' | 'score-desc';
export type LibraryTypeFilter = 'all' | 'ANIME' | 'MANGA' | 'UNKNOWN';
export type LibraryFavoriteFilter = 'all' | 'favorites' | 'not-favorites';
export type LibraryRatingFilter = 'all' | 'rated' | 'unrated';

export type LibraryFilters = {
    category: LibraryCategory;
    query: string;
    type: LibraryTypeFilter;
    format: string;
    status: LibraryStatus | 'all';
    favorite: LibraryFavoriteFilter;
    rating: LibraryRatingFilter;
    sort: LibrarySort;
};

export function normalizeLibrarySearch(value: string): string {
    return value.trim().replace(/\s+/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
}

function timestamp(value: string): number {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

function compareId(a: string, b: string): number {
    if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
        const left = a.replace(/^0+(?=\d)/, '');
        const right = b.replace(/^0+(?=\d)/, '');
        return left.length - right.length || left.localeCompare(right, 'en');
    }
    return a.localeCompare(b, 'en');
}

export function filterAndSortLibraryEntries(entries: LibraryEntry[], filters: LibraryFilters): LibraryEntry[] {
    const query = normalizeLibrarySearch(filters.query);
    const filtered = filterLibraryEntries(entries, filters.category).filter((entry) => {
        if (query && !normalizeLibrarySearch(entry.title).includes(query)) return false;
        if (filters.type !== 'all' && entry.type !== filters.type) return false;
        if (filters.format && entry.format?.toUpperCase() !== filters.format.toUpperCase()) return false;
        if (filters.status !== 'all' && entry.status !== filters.status) return false;
        if (filters.favorite === 'favorites' && !entry.favorite) return false;
        if (filters.favorite === 'not-favorites' && entry.favorite) return false;
        if (filters.rating === 'rated' && entry.personalScore == null) return false;
        if (filters.rating === 'unrated' && entry.personalScore != null) return false;
        return true;
    });

    return filtered.sort((a, b) => {
        let order = 0;
        if (filters.sort === 'score-asc' || filters.sort === 'score-desc') {
            const left = a.personalScore ?? null;
            const right = b.personalScore ?? null;
            if (left === null || right === null) order = left === right ? 0 : left === null ? 1 : -1;
            else order = filters.sort === 'score-asc' ? left - right : right - left;
        } else if (filters.sort === 'title-asc' || filters.sort === 'title-desc') {
            order = normalizeLibrarySearch(a.title).localeCompare(normalizeLibrarySearch(b.title), 'es');
            if (filters.sort === 'title-desc') order *= -1;
        } else {
            const field = filters.sort === 'recent' || filters.sort === 'oldest' ? 'createdAt' : 'updatedAt';
            order = timestamp(a[field]) - timestamp(b[field]);
            if (filters.sort === 'recent' || filters.sort === 'updated') order *= -1;
        }
        return order || compareId(a.id, b.id);
    });
}
