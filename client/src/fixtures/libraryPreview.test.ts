import { emptyLibraryPreviewEntries, libraryPreviewEntries } from './libraryPreview';
import { filterLibraryEntries } from '../components/library/LibraryTabs';
import { addDemoWork, changeDemoFavorite, changeDemoStatus, hasSameExternalIdentity, initialDemoLibrary, removeDemoEntry, resetDemoLibrary } from './libraryDemoAdapter';
import { animePreviewWorks } from './catalogPreview';

test('preview library contains labeled local examples across media and states', () => {
    expect(libraryPreviewEntries.some((entry) => entry.type === 'ANIME')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.type === 'MANGA' && entry.format === 'MANGA')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.format === 'MANHWA')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.format === 'MANHUA')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.format === 'NOVEL')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.status === 'watching')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.status === 'watched')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.favorite)).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.resolutionStatus === 'pending_resolution')).toBe(true);
    expect(libraryPreviewEntries.some((entry) => entry.image === null)).toBe(true);
    expect(libraryPreviewEntries.every((entry) => entry.source === 'preview')).toBe(true);
    expect(libraryPreviewEntries.every((entry) => entry.image === null || entry.image.startsWith('data:image/svg+xml,'))).toBe(true);
    expect(emptyLibraryPreviewEntries).toEqual([]);
});

test('format categories distinguish content type from manga subformats', () => {
    expect(filterLibraryEntries(libraryPreviewEntries, 'anime').every((entry) => entry.type === 'ANIME')).toBe(true);
    expect(filterLibraryEntries(libraryPreviewEntries, 'manhwa').every((entry) => entry.format === 'MANHWA')).toBe(true);
    expect(filterLibraryEntries(libraryPreviewEntries, 'novel').every((entry) => entry.type === 'MANGA' && entry.format === 'NOVEL')).toBe(true);
    expect(filterLibraryEntries(libraryPreviewEntries, 'pending').every((entry) => entry.resolutionStatus === 'pending_resolution')).toBe(true);
});

test('demo adapter mutates and resets local fixture data without depending on fetch or persistent storage', () => {
    const entries = initialDemoLibrary('fixture');
    const item = entries.find((entry) => entry.type === 'MANGA' && entry.format === 'MANHWA')!;
    const changedStatus = changeDemoStatus(entries, item.id, 'watching');
    const changedFavorite = changeDemoFavorite(changedStatus, item.id, true);
    const removed = removeDemoEntry(changedFavorite, item.id);
    expect(entries.find((entry) => entry.id === item.id)?.status).toBe('watched');
    expect(changedFavorite.find((entry) => entry.id === item.id)).toMatchObject({ status: 'watching', favorite: true });
    expect(removed.some((entry) => entry.id === item.id)).toBe(false);
    expect(resetDemoLibrary('fixture')).toEqual(libraryPreviewEntries);
    expect(initialDemoLibrary('empty')).toEqual([]);
});

test('demo catalog entries can be added by their exact external identity and duplicate adds do not duplicate rows', () => {
    const work = animePreviewWorks[0]!;
    const externalId = work.externalIds[0]!;
    const added = addDemoWork(initialDemoLibrary('fixture'), work, externalId, 'want_to_watch');
    const matching = added.filter((entry) => hasSameExternalIdentity(entry, externalId));
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({ title: work.title, type: 'ANIME', status: 'want_to_watch', favorite: false, source: 'preview' });
    expect(addDemoWork(added, work, externalId, 'watched')).toBe(added);
});
