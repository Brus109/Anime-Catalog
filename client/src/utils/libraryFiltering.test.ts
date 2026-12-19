import { libraryPreviewEntries } from '../fixtures/libraryPreview';
import { filterAndSortLibraryEntries, normalizeLibrarySearch } from './libraryFiltering';

const base = { category: 'all' as const, query: '', type: 'all' as const, format: '', status: 'all' as const, favorite: 'all' as const, rating: 'all' as const, sort: 'recent' as const };

test('search trims and collapses whitespace, ignores case and accents, and matches partial titles locally', () => {
    expect(normalizeLibrarySearch('  MUESTRA:   La CIUDAD ')).toBe('muestra: la ciudad');
    const matches = filterAndSortLibraryEntries(libraryPreviewEntries, { ...base, query: 'CIUDAD DE' });
    expect(matches.map((entry) => entry.title)).toEqual(['Muestra: La ciudad de papel']);
});

test('combines content type, format, status, and favorites without losing pending historical entries', () => {
    const combined = filterAndSortLibraryEntries(libraryPreviewEntries, {
        ...base, type: 'MANGA', format: 'MANHWA', status: 'watched', favorite: 'all'
    });
    expect(combined.map((entry) => entry.title)).toEqual(['Muestra: Después de la lluvia']);
    const pending = filterAndSortLibraryEntries(libraryPreviewEntries, { ...base, category: 'pending' });
    expect(pending).toHaveLength(2);
});

test('sorts title both ways and dates deterministically without numeric conversion of BIGINT IDs', () => {
    const sameTitleA = { ...libraryPreviewEntries[0]!, id: '9007199254740993', title: 'Same title' };
    const sameTitleB = { ...libraryPreviewEntries[1]!, id: '9007199254740992', title: 'Same title' };
    const entries = [sameTitleA, sameTitleB];
    expect(filterAndSortLibraryEntries(entries, { ...base, sort: 'title-asc' }).map((item) => item.id))
        .toEqual(['9007199254740992', '9007199254740993']);
    expect(filterAndSortLibraryEntries(entries, { ...base, sort: 'title-desc' }).map((item) => item.id))
        .toEqual(['9007199254740992', '9007199254740993']);
    const titleEntries = [
        { ...sameTitleA, title: 'Beta' },
        { ...sameTitleB, title: 'Alpha' }
    ];
    expect(filterAndSortLibraryEntries(titleEntries, { ...base, sort: 'title-asc' }).map((item) => item.title)).toEqual(['Alpha', 'Beta']);
    expect(filterAndSortLibraryEntries(titleEntries, { ...base, sort: 'title-desc' }).map((item) => item.title)).toEqual(['Beta', 'Alpha']);

    const dateEntries = [
        { ...libraryPreviewEntries[0]!, id: '20', createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' },
        { ...libraryPreviewEntries[1]!, id: '10', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-06T00:00:00.000Z' }
    ];
    expect(filterAndSortLibraryEntries(dateEntries, { ...base, sort: 'oldest' }).map((item) => item.id)).toEqual(['10', '20']);
    expect(filterAndSortLibraryEntries(dateEntries, { ...base, sort: 'recent' }).map((item) => item.id)).toEqual(['20', '10']);
    expect(filterAndSortLibraryEntries(dateEntries, { ...base, sort: 'updated' }).map((item) => item.id)).toEqual(['10', '20']);
});

test('favorites filter includes and excludes independent of tracking status', () => {
    const favorites = filterAndSortLibraryEntries(libraryPreviewEntries, { ...base, favorite: 'favorites' });
    expect(favorites).toHaveLength(2);
    expect(favorites.every((entry) => entry.favorite)).toBe(true);
    expect(filterAndSortLibraryEntries(libraryPreviewEntries, { ...base, favorite: 'not-favorites' })).toHaveLength(7);
});

test('personal rating filters and sorts keep unrated works last in either direction', () => {
    const entries = [
        { ...libraryPreviewEntries[0]!, id: '1', personalScore: 8 },
        { ...libraryPreviewEntries[1]!, id: '2', personalScore: null },
        { ...libraryPreviewEntries[2]!, id: '3', personalScore: 3 }
    ];
    expect(filterAndSortLibraryEntries(entries, { ...base, sort: 'score-asc' }).map((entry) => entry.id)).toEqual(['3', '1', '2']);
    expect(filterAndSortLibraryEntries(entries, { ...base, sort: 'score-desc' }).map((entry) => entry.id)).toEqual(['1', '3', '2']);
    expect(filterAndSortLibraryEntries(entries, { ...base, rating: 'rated' }).map((entry) => entry.id)).toEqual(['1', '3']);
    expect(filterAndSortLibraryEntries(entries, { ...base, rating: 'unrated' }).map((entry) => entry.id)).toEqual(['2']);
});
