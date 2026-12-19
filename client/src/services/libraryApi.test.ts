import {
    getLibraryEntries, getLibraryApiMode, getLibraryPreviewMode, libraryDetailPath, LibraryApiError,
    addLegacyLibraryEntry, addUnifiedLibraryEntry, removeLegacyLibraryEntry, removeUnifiedLibraryEntry, setUnifiedLibraryFavorite, updateLegacyLibraryStatus,
    updateUnifiedLibraryProgress, updateUnifiedLibraryStatus
} from './libraryApi';
import { setStoredAuthUser } from '../utils/authStorage';

function response(data: unknown, ok = true, status = 200) {
    return { ok, status, json: async () => data } as Response;
}

beforeEach(() => {
    localStorage.clear();
    setStoredAuthUser({ id: 'user-1', email: 'user@example.test', accessToken: 'test-token' });
    global.fetch = jest.fn();
});

test('unified library response preserves BIGINT IDs and constructs routes from scoped external identity', async () => {
    const entry = {
        id: '18446744073709550000', workId: '9007199254740993', animeId: null,
        type: 'MANGA', format: 'MANHWA',
        externalIds: [{ provider: 'test-provider', contentType: 'MANGA', value: 'id/with space' }],
        resolutionStatus: 'resolved', title: 'Fixture manhwa', image: null,
        status: 'watching', favorite: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z'
    };
    (global.fetch as jest.Mock).mockResolvedValue(response([entry]));

    const entries = await getLibraryEntries('unified');
    expect(entries[0]?.id).toBe('18446744073709550000');
    expect(entries[0]?.workId).toBe('9007199254740993');
    expect(entries[0]?.source).toBe('unified');
    expect(libraryDetailPath(entries[0]!)).toBe('/works/test-provider/manga/id%2Fwith%20space');
    expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works', expect.objectContaining({
        headers: { Authorization: 'Bearer test-token' }
    }));
});

test('legacy rows preserve the old API shape but do not invent a provider or detail link', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(response([{
        id: 7, animeId: 5114, title: 'Historical anime', image: '', status: 'watched',
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z'
    }]));
    const entries = await getLibraryEntries('legacy');
    expect(entries[0]).toMatchObject({
        id: '7', workId: null, animeId: 5114, type: 'ANIME', externalIds: [],
        resolutionStatus: 'pending_resolution', favorite: false, source: 'legacy'
    });
    expect(libraryDetailPath(entries[0]!)).toBeNull();
    expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library', expect.any(Object));
});

test('does not silently fall back when unified API is disabled or the session expires', async () => {
    (global.fetch as jest.Mock).mockResolvedValue(response({ error: 'internal server text' }, false, 404));
    await expect(getLibraryEntries('unified')).rejects.toMatchObject<Partial<LibraryApiError>>({ kind: 'disabled' });
    expect(global.fetch).toHaveBeenCalledTimes(1);

    (global.fetch as jest.Mock).mockResolvedValue(response({}, false, 401));
    await expect(getLibraryEntries('unified')).rejects.toMatchObject<Partial<LibraryApiError>>({ kind: 'unauthenticated' });
});

test('distinguishes explicit modes and prevents fixture mode outside development', () => {
    expect(getLibraryApiMode('unified')).toBe('unified');
    expect(getLibraryApiMode(undefined)).toBe('legacy');
    expect(getLibraryPreviewMode('development', 'fixture')).toBe('fixture');
    expect(getLibraryPreviewMode('development', 'empty')).toBe('empty');
    expect(getLibraryPreviewMode('production', 'fixture')).toBeNull();
    expect(getLibraryPreviewMode('test', 'fixture')).toBeNull();
});

test('legacy controls write only through the explicitly selected legacy endpoints', async () => {
    (global.fetch as jest.Mock)
        .mockResolvedValueOnce(response({
            id: 9, animeId: 5114, title: 'Legacy anime', image: '', status: 'watched',
            createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z'
        }))
        .mockResolvedValueOnce(response(null, true, 204));
    const updated = await updateLegacyLibraryStatus(5114, 'watched');
    expect(updated).toMatchObject({ status: 'watched', source: 'legacy', resolutionStatus: 'pending_resolution' });
    await removeLegacyLibraryEntry(5114);
    expect(global.fetch).toHaveBeenNthCalledWith(1, 'http://localhost:5000/api/library/5114', expect.objectContaining({
        method: 'PATCH', body: JSON.stringify({ status: 'watched' })
    }));
    expect(global.fetch).toHaveBeenNthCalledWith(2, 'http://localhost:5000/api/library/5114', expect.objectContaining({ method: 'DELETE' }));
});

test('unified status, favorite, and delete operations use entry BIGINT strings and explicit idempotent endpoints', async () => {
    const id = '18446744073709551614';
    const updated = {
        id, workId: '9007199254740993', animeId: null, type: 'MANGA', format: 'MANHWA', externalIds: [],
        resolutionStatus: 'pending_resolution', title: 'Preview title', image: null, status: 'watching', favorite: true,
        createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z'
    };
    (global.fetch as jest.Mock)
        .mockResolvedValueOnce(response({ ...updated, status: 'watched', favorite: false }))
        .mockResolvedValueOnce(response({ ...updated, favorite: true }))
        .mockResolvedValueOnce(response({ ...updated, favorite: false }))
        .mockResolvedValueOnce(response(null, true, 204));

    const statusResult = await updateUnifiedLibraryStatus(id, 'watched');
    const favoriteResult = await setUnifiedLibraryFavorite(id, true);
    await setUnifiedLibraryFavorite(id, false);
    await removeUnifiedLibraryEntry(id);

    expect(statusResult.id).toBe(id);
    expect(statusResult.source).toBe('unified');
    expect(favoriteResult.favorite).toBe(true);
    expect(global.fetch).toHaveBeenNthCalledWith(1, `http://localhost:5000/api/library/works/${id}`, expect.objectContaining({
        method: 'PATCH', body: JSON.stringify({ status: 'watched' })
    }));
    expect(global.fetch).toHaveBeenNthCalledWith(2, `http://localhost:5000/api/library/works/${id}/favorite`, expect.objectContaining({ method: 'PUT' }));
    expect(global.fetch).toHaveBeenNthCalledWith(3, `http://localhost:5000/api/library/works/${id}/favorite`, expect.objectContaining({ method: 'DELETE' }));
    expect(global.fetch).toHaveBeenNthCalledWith(4, `http://localhost:5000/api/library/works/${id}`, expect.objectContaining({ method: 'DELETE' }));
});

test('unified progress sends only progress fields to the dedicated endpoint', async () => {
    const entry = {
        id: '9007199254740993', workId: '42', animeId: null, type: 'MANGA', format: 'MANHWA', externalIds: [],
        resolutionStatus: 'resolved', title: 'Manhwa', image: null, status: 'watching', favorite: true,
        progressCount: 18, volumesRead: 2, createdAt: '', updatedAt: ''
    };
    (global.fetch as jest.Mock).mockResolvedValueOnce(response(entry)).mockResolvedValueOnce(response(entry));
    const result = await updateUnifiedLibraryProgress(entry.id, 18, 2);
    await updateUnifiedLibraryProgress(entry.id, undefined, 3);
    expect(result).toMatchObject({ progressCount: 18, volumesRead: 2, status: 'watching', favorite: true });
    expect(global.fetch).toHaveBeenCalledWith(`http://localhost:5000/api/library/works/${entry.id}/progress`, expect.objectContaining({
        method: 'PATCH', body: JSON.stringify({ progressCount: 18, volumesRead: 2 }),
        headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }
    }));
    expect(global.fetch).toHaveBeenNthCalledWith(2, `http://localhost:5000/api/library/works/${entry.id}/progress`, expect.objectContaining({
        method: 'PATCH', body: JSON.stringify({ volumesRead: 3 })
    }));
});

test('maps unified conflicts and missing entries to safe user-facing errors', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(response({ error: 'SQL detail' }, false, 409));
    await expect(updateUnifiedLibraryStatus('7', 'watched')).rejects.toMatchObject<Partial<LibraryApiError>>({ kind: 'conflict' });
    (global.fetch as jest.Mock).mockResolvedValueOnce(response({ error: 'SQL detail' }, false, 404));
    await expect(removeUnifiedLibraryEntry('7')).rejects.toMatchObject<Partial<LibraryApiError>>({ kind: 'notFound' });
});

test('adds unified work with exact provider-scoped identity and preserves BIGINT entry IDs', async () => {
    const added = {
        id: '18446744073709551614', workId: '9007199254740993', animeId: null,
        type: 'MANGA', format: 'MANHWA', externalIds: [{ provider: 'anilist', contentType: 'MANGA', value: '9223372036854775807' }],
        resolutionStatus: 'resolved', title: 'Test manhwa', image: 'https://fixture.test/cover.jpg',
        status: 'want_to_watch', favorite: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
    };
    (global.fetch as jest.Mock).mockResolvedValue(response(added, true, 201));
    const input = {
        externalId: { provider: 'anilist', contentType: 'MANGA' as const, value: '9223372036854775807' },
        title: 'Test manhwa', image: 'https://fixture.test/cover.jpg', status: 'want_to_watch' as const, format: 'MANHWA'
    };
    const result = await addUnifiedLibraryEntry(input);
    expect(result.id).toBe('18446744073709551614');
    expect(result.source).toBe('unified');
    expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works', expect.objectContaining({
        method: 'POST', body: JSON.stringify(input)
    }));
});

test.each([
    { contentType: 'ANIME' as const, value: '4200000001', format: 'TV' },
    { contentType: 'MANGA' as const, value: '4200000002', format: 'MANHWA' }
])('posts synthetic $contentType identity unchanged to the unified HTTP adapter', async ({ contentType, value, format }) => {
    const input = {
        externalId: { provider: 'animerep-dev-fixture', contentType, value },
        title: `Fixture ${contentType}`, image: 'https://fixture.test/cover.jpg',
        status: 'want_to_watch' as const, format
    };
    const saved = {
        id: '51', workId: '81', animeId: null, type: contentType, format,
        externalIds: [input.externalId], resolutionStatus: 'resolved', title: input.title,
        image: input.image, status: input.status, favorite: false,
        createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z'
    };
    (global.fetch as jest.Mock).mockResolvedValue(response(saved, true, 201));

    const result = await addUnifiedLibraryEntry(input);
    expect(result.externalIds).toEqual([input.externalId]);
    expect(result.source).toBe('unified');
    expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library/works', expect.objectContaining({
        method: 'POST', body: JSON.stringify(input)
    }));
});

test('legacy add projects only the explicit anime ID and presents an unresolved history conflict safely', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce(response({ id: 42, animeId: 5114, title: 'Anime', image: 'cover', status: 'want_to_watch' }, true, 201));
    const saved = await addLegacyLibraryEntry({ animeId: 5114, title: 'Anime', image: 'cover', status: 'want_to_watch' });
    expect(saved.animeId).toBe(5114);
    expect(global.fetch).toHaveBeenCalledWith('http://localhost:5000/api/library', expect.objectContaining({
        method: 'POST', body: JSON.stringify({ animeId: 5114, title: 'Anime', image: 'cover', status: 'want_to_watch' })
    }));

    (global.fetch as jest.Mock).mockResolvedValueOnce(response({ code: 'LEGACY_IDENTITY_UNRESOLVED' }, false, 409));
    await expect(addLegacyLibraryEntry({ animeId: 5114, title: 'Anime', image: 'cover', status: 'want_to_watch' }))
        .rejects.toMatchObject({ kind: 'conflict', message: expect.stringContaining('registro histórico') });
});
