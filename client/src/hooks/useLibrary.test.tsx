import { act, renderHook, waitFor } from '@testing-library/react';
import {
    getLibraryEntries, getLibraryApiMode, getLibraryPreviewMode, removeUnifiedLibraryEntry,
    setUnifiedLibraryFavorite, updateUnifiedLibraryProgress, updateUnifiedLibraryRating, updateUnifiedLibraryStatus
} from '../services/libraryApi';
import { LibraryEntry } from '../types/library';
import { LibraryApiError } from '../services/libraryApi';
import { setStoredAuthUser } from '../utils/authStorage';
import { LibraryProvider, useLibrary } from './useLibrary';
import { ReactNode } from 'react';

jest.mock('../services/libraryApi', () => {
    const actual = jest.requireActual('../services/libraryApi');
    return {
        ...actual,
        getLibraryEntries: jest.fn(),
        updateUnifiedLibraryStatus: jest.fn(),
        setUnifiedLibraryFavorite: jest.fn(),
        updateUnifiedLibraryProgress: jest.fn(),
        updateUnifiedLibraryRating: jest.fn(),
        removeUnifiedLibraryEntry: jest.fn(),
        getLibraryApiMode: jest.fn(() => 'legacy'),
        getLibraryPreviewMode: jest.fn(() => null)
    };
});

const getEntriesMock = getLibraryEntries as jest.Mock;
const updateUnifiedMock = updateUnifiedLibraryStatus as jest.Mock;
const setFavoriteMock = setUnifiedLibraryFavorite as jest.Mock;
const updateProgressMock = updateUnifiedLibraryProgress as jest.Mock;
const updateRatingMock = updateUnifiedLibraryRating as jest.Mock;
const removeUnifiedMock = removeUnifiedLibraryEntry as jest.Mock;
const getModeMock = getLibraryApiMode as jest.Mock;
const getPreviewMock = getLibraryPreviewMode as jest.Mock;

function Wrapper({ children }: { children: ReactNode }) {
    return <LibraryProvider>{children}</LibraryProvider>;
}

function entry(id: string): LibraryEntry {
    return {
        id, workId: null, animeId: Number(id), type: 'ANIME', format: null, externalIds: [],
        resolutionStatus: 'pending_resolution', title: id, image: null, status: 'watching', favorite: false,
        createdAt: '', updatedAt: '', source: 'legacy'
    };
}

beforeEach(() => {
    localStorage.clear();
    setStoredAuthUser({ id: 'user-a', email: 'a@example.test', accessToken: 'first-token' });
    getEntriesMock.mockReset();
    updateUnifiedMock.mockReset();
    setFavoriteMock.mockReset();
    updateProgressMock.mockReset();
    updateRatingMock.mockReset();
    removeUnifiedMock.mockReset();
    getModeMock.mockReturnValue('legacy');
    getPreviewMock.mockReturnValue(null);
});

test('unified mutations are optimistic, preserve favorite independently, and roll back on failure', async () => {
    getModeMock.mockReturnValue('unified');
    const unified = { ...entry('18446744073709551614'), animeId: null, workId: '9007199254740993', source: 'unified' as const, favorite: true };
    getEntriesMock.mockResolvedValue([unified]);
    let rejectRequest: ((error: Error) => void) | undefined;
    updateUnifiedMock.mockImplementation(() => new Promise((_resolve, reject) => { rejectRequest = reject; }));
    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries[0]?.id).toBe(unified.id));

    let request: Promise<unknown> | undefined;
    act(() => { request = result.current.updateStatus(unified, 'watched'); });
    expect(result.current.entries[0]).toMatchObject({ status: 'watched', favorite: true });
    expect(result.current.busyEntryIds.has(unified.id)).toBe(true);
    act(() => { void result.current.updateStatus(unified, 'watched'); });
    expect(updateUnifiedMock).toHaveBeenCalledTimes(1);

    await act(async () => {
        rejectRequest?.(new Error('private database details'));
        await expect(request).rejects.toMatchObject({ kind: 'unexpected' });
    });
    expect(result.current.entries[0]).toMatchObject({ status: 'watching', favorite: true });
    expect(result.current.busyEntryIds.has(unified.id)).toBe(false);
    expect(result.current.actionError?.message).not.toMatch(/private database details/);
});

test('unified favorite uses explicit state, preserves tracking status, and delete waits for success', async () => {
    getModeMock.mockReturnValue('unified');
    const unified = { ...entry('9007199254740993'), source: 'unified' as const, favorite: false };
    getEntriesMock.mockResolvedValue([unified]);
    setFavoriteMock.mockResolvedValue({ ...unified, favorite: true });
    removeUnifiedMock.mockResolvedValue(null);
    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    await act(async () => { await result.current.setFavorite(unified, true); });
    expect(result.current.entries[0]).toMatchObject({ favorite: true, status: 'watching' });
    expect(setFavoriteMock).toHaveBeenCalledWith(unified.id, true);
    await act(async () => { await result.current.removeEntry(unified); });
    expect(removeUnifiedMock).toHaveBeenCalledWith(unified.id);
    expect(result.current.entries).toHaveLength(0);
});

test('unified progress is optimistic, serialized per entry, and rolls back only progress fields on failure', async () => {
    getModeMock.mockReturnValue('unified');
    const unified: LibraryEntry = {
        ...entry('progress-1'), workId: '81', resolutionStatus: 'resolved', source: 'unified',
        status: 'watched', favorite: true, progressCount: 4, volumesRead: 1, type: 'MANGA'
    };
    getEntriesMock.mockResolvedValue([unified]);
    let rejectRequest: ((error: Error) => void) | undefined;
    updateProgressMock.mockImplementation(() => new Promise((_resolve, reject) => { rejectRequest = reject; }));
    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries[0]?.id).toBe(unified.id));

    let request: Promise<unknown> | undefined;
    act(() => { request = result.current.updateProgress(unified, 7, 2); });
    expect(result.current.entries[0]).toMatchObject({ progressCount: 7, volumesRead: 2, status: 'watched', favorite: true });
    expect(result.current.busyEntryIds.has(unified.id)).toBe(true);
    act(() => { void result.current.updateProgress(unified, 8); });
    expect(updateProgressMock).toHaveBeenCalledTimes(1);

    await act(async () => {
        rejectRequest?.(new Error('private database details'));
        await expect(request).rejects.toMatchObject({ kind: 'unexpected' });
    });
    expect(result.current.entries[0]).toMatchObject({ progressCount: 4, volumesRead: 1, status: 'watched', favorite: true });
    expect(result.current.actionError?.message).not.toMatch(/private database details/);
    expect(result.current.busyEntryIds.has(unified.id)).toBe(false);
});

test('fixture progress mutations remain local and support clearing a volume count', async () => {
    getPreviewMock.mockReturnValue('fixture');
    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries.length).toBeGreaterThan(0));
    const manga = result.current.entries.find((item) => item.type === 'MANGA' && item.resolutionStatus === 'resolved')!;
    await act(async () => { await result.current.updateProgress(manga, 12); });
    await act(async () => { await result.current.updateProgress(manga, undefined, 3); });
    expect(result.current.entries.find((item) => item.id === manga.id)).toMatchObject({ progressCount: 12, volumesRead: 3 });
    await act(async () => { await result.current.updateProgress(manga, undefined, null); });
    expect(result.current.entries.find((item) => item.id === manga.id)).toMatchObject({ progressCount: 12, volumesRead: null });
    expect(updateProgressMock).not.toHaveBeenCalled();
});

test('personal rating updates optimistically, rolls back only its field, and fixture rating stays local', async () => {
    getModeMock.mockReturnValue('unified');
    const unified: LibraryEntry = {
        ...entry('rating-1'), workId: '81', resolutionStatus: 'resolved', source: 'unified',
        favorite: true, progressCount: 6, personalScore: null
    };
    getEntriesMock.mockResolvedValue([unified]);
    let rejectRequest: ((reason: Error) => void) | undefined;
    updateRatingMock.mockImplementation(() => new Promise((_resolve, reject) => { rejectRequest = reject; }));
    const { result, rerender } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    let request: Promise<unknown> | undefined;
    act(() => { request = result.current.updateRating(unified, 9); });
    expect(result.current.entries[0]).toMatchObject({ personalScore: 9, favorite: true, progressCount: 6 });
    act(() => { void result.current.updateRating(unified, 8); });
    expect(updateRatingMock).toHaveBeenCalledTimes(1);
    await act(async () => {
        rejectRequest?.(new Error('network failure'));
        await expect(request).rejects.toMatchObject({ kind: 'unexpected' });
    });
    expect(result.current.entries[0]).toMatchObject({ personalScore: null, favorite: true, progressCount: 6 });

    getModeMock.mockReturnValue('legacy');
    getPreviewMock.mockReturnValue('fixture');
    rerender();
    const demo = result.current.entries.find((item) => item.source === 'preview' && item.resolutionStatus === 'resolved')!;
    await act(async () => { await result.current.updateRating(demo, 10); });
    expect(result.current.entries.find((item) => item.id === demo.id)?.personalScore).toBe(10);
    expect(updateRatingMock).toHaveBeenCalledTimes(1);
});

test('favorite and delete failures keep prior entries and restore the optimistic favorite state', async () => {
    getModeMock.mockReturnValue('unified');
    const unified = { ...entry('9007199254740993'), source: 'unified' as const, favorite: false };
    getEntriesMock.mockResolvedValue([unified]);
    setFavoriteMock.mockRejectedValue(new LibraryApiError('Conflicto seguro.', 'conflict', 409));
    removeUnifiedMock.mockRejectedValue(new LibraryApiError('No pudimos conectar.', 'network'));
    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries).toHaveLength(1));

    await act(async () => { await expect(result.current.setFavorite(unified, true)).rejects.toMatchObject({ kind: 'conflict' }); });
    expect(result.current.entries[0]).toMatchObject({ favorite: false, status: 'watching' });
    await act(async () => { await expect(result.current.removeEntry(unified)).rejects.toMatchObject({ kind: 'network' }); });
    expect(result.current.entries).toEqual([unified]);
});

test('does not apply a pending mutation response after the authenticated account changes', async () => {
    getModeMock.mockReturnValue('unified');
    const firstUserEntry = { ...entry('7'), source: 'unified' as const };
    const secondUserEntry = { ...entry('8'), title: 'Second account', source: 'unified' as const };
    getEntriesMock.mockResolvedValueOnce([firstUserEntry]).mockResolvedValueOnce([secondUserEntry]);
    let resolveMutation: ((value: LibraryEntry) => void) | undefined;
    updateUnifiedMock.mockImplementation(() => new Promise((resolve) => { resolveMutation = resolve; }));
    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries[0]?.id).toBe('7'));
    act(() => { void result.current.updateStatus(firstUserEntry, 'watched'); });

    act(() => setStoredAuthUser({ id: 'user-b', email: 'b@example.test', accessToken: 'second-token' }));
    await waitFor(() => expect(result.current.entries[0]?.title).toBe('Second account'));
    await act(async () => { resolveMutation?.({ ...firstUserEntry, status: 'watched' }); });
    expect(result.current.entries).toEqual([secondUserEntry]);
});

test('demo mode updates and resets only its local adapter, without library HTTP reads or mutations', async () => {
    getPreviewMock.mockReturnValue('fixture');
    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.entries.length).toBeGreaterThan(0));
    const target = result.current.entries.find((item: LibraryEntry) => item.format === 'MANHWA')!;
    await act(async () => {
        await result.current.updateStatus(target, 'watching');
        await result.current.setFavorite(target, true);
    });
    expect(result.current.entries.find((item) => item.id === target.id)).toMatchObject({ status: 'watching', favorite: true });
    act(() => result.current.resetDemo());
    expect(result.current.entries.find((item) => item.id === target.id)).toMatchObject({ status: 'watched', favorite: false });
    expect(getEntriesMock).not.toHaveBeenCalled();
    expect(updateUnifiedMock).not.toHaveBeenCalled();
    expect(setFavoriteMock).not.toHaveBeenCalled();
    expect(removeUnifiedMock).not.toHaveBeenCalled();
});

test('aborts and ignores obsolete library reads when the authenticated user changes', async () => {
    let resolveFirst: ((entries: LibraryEntry[]) => void) | undefined;
    let firstSignal: AbortSignal | undefined;
    getEntriesMock
        .mockImplementationOnce((_mode: string, signal: AbortSignal) => {
            firstSignal = signal;
            return new Promise<LibraryEntry[]>((resolve) => { resolveFirst = resolve; });
        })
        .mockResolvedValueOnce([entry('new-user-entry')]);

    const { result } = renderHook(() => useLibrary(), { wrapper: Wrapper });
    await waitFor(() => expect(getEntriesMock).toHaveBeenCalledTimes(1));
    act(() => setStoredAuthUser({ id: 'user-b', email: 'b@example.test', accessToken: 'second-token' }));
    await waitFor(() => expect(result.current.entries.map((item) => item.id)).toEqual(['new-user-entry']));
    expect(firstSignal?.aborted).toBe(true);

    act(() => resolveFirst?.([entry('stale-entry')]));
    expect(result.current.entries.map((item) => item.id)).toEqual(['new-user-entry']);
});
