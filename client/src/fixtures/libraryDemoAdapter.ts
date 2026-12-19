import { emptyLibraryPreviewEntries, libraryPreviewEntries } from './libraryPreview';
import { LibraryEntry, LibraryStatus } from '../types/library';
import { ExternalId, Work } from '../types/work';

export function hasSameExternalIdentity(entry: LibraryEntry, externalId: ExternalId): boolean {
    return entry.externalIds.some((candidate) => candidate.provider === externalId.provider
        && candidate.contentType === externalId.contentType && candidate.value === externalId.value);
}

function copyEntries(entries: LibraryEntry[]): LibraryEntry[] {
    return entries.map((entry) => ({ ...entry, externalIds: entry.externalIds.map((id) => ({ ...id })) }));
}

export function initialDemoLibrary(mode: 'fixture' | 'empty'): LibraryEntry[] {
    return copyEntries(mode === 'empty' ? emptyLibraryPreviewEntries : libraryPreviewEntries);
}

export function resetDemoLibrary(mode: 'fixture' | 'empty'): LibraryEntry[] {
    return initialDemoLibrary(mode);
}

export function changeDemoStatus(entries: LibraryEntry[], entryId: string, status: LibraryStatus): LibraryEntry[] {
    return entries.map((entry) => entry.id === entryId ? { ...entry, status } : entry);
}

export function changeDemoFavorite(entries: LibraryEntry[], entryId: string, favorite: boolean): LibraryEntry[] {
    return entries.map((entry) => entry.id === entryId ? { ...entry, favorite } : entry);
}

export function changeDemoProgress(
    entries: LibraryEntry[], entryId: string, progressCount?: number, volumesRead?: number | null
): LibraryEntry[] {
    return entries.map((entry) => entry.id === entryId
        ? { ...entry, ...(progressCount === undefined ? {} : { progressCount }), ...(volumesRead === undefined ? {} : { volumesRead }) }
        : entry);
}

export function changeDemoRating(entries: LibraryEntry[], entryId: string, personalScore: number | null): LibraryEntry[] {
    return entries.map((entry) => entry.id === entryId ? { ...entry, personalScore } : entry);
}

export function removeDemoEntry(entries: LibraryEntry[], entryId: string): LibraryEntry[] {
    return entries.filter((entry) => entry.id !== entryId);
}

export function addDemoWork(entries: LibraryEntry[], work: Work, externalId: ExternalId, status: LibraryStatus): LibraryEntry[] {
    const existing = entries.some((entry) => hasSameExternalIdentity(entry, externalId));
    if (existing) return entries;
    const identityKey = encodeURIComponent(`${externalId.provider}:${externalId.contentType}:${externalId.value}`);
    const now = new Date().toISOString();
    const entry: LibraryEntry = {
        id: `demo-entry-work-${identityKey}`,
        workId: `demo-work-${identityKey}`,
        animeId: null,
        type: externalId.contentType,
        format: work.format || null,
        externalIds: [{ ...externalId }],
        resolutionStatus: 'resolved',
        title: work.title,
        image: work.coverImage || null,
        status,
        favorite: false,
        createdAt: now,
        updatedAt: now,
        source: 'preview'
    };
    return [...entries, entry];
}
