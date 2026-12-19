import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createLibraryWorksRouter } from '../src/routes/libraryWorks';
import { LibraryWorkError, LibraryWorkService } from '../src/services/libraryWorkService';

const secret = 'library-work-route-test-secret';
process.env.JWT_SECRET = secret;

async function withServer(enabled: boolean, service: LibraryWorkService, callback: (url: string) => Promise<void>, providerId = 'anilist') {
    const app = express();
    app.use(express.json());
    app.use('/library/works', createLibraryWorksRouter({ enabled, providerId, supportedTypes: new Set(['ANIME', 'MANGA']), service }));
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral test port');
    try {
        await callback(`http://127.0.0.1:${address.port}/library/works`);
    } finally {
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

function token(userId: string) {
    return jwt.sign({ sub: userId }, secret);
}

test('identity library API is authenticated and disabled by default without calling its service', async () => {
    let calls = 0;
    const service = {
        async list() { calls++; return []; }, async add() { calls++; return {}; },
        async updateStatus() { calls++; return null; }, async updateRating() { calls++; return null; }, async remove() { calls++; return false; }
    } as unknown as LibraryWorkService;

    await withServer(false, service, async (url) => {
        const unauthenticated = await fetch(url);
        assert.equal(unauthenticated.status, 401);
        const disabled = await fetch(url, { headers: { authorization: `Bearer ${token('user-1')}` } });
        assert.equal(disabled.status, 404);
        assert.equal(calls, 0);
    });
});

test('new library routes scope service calls to the authenticated user and keep provider IDs explicit', async () => {
    const observed: Array<{ operation: string; userId: string; externalId?: unknown; entryId?: string; filters?: unknown; favorite?: boolean }> = [];
    const service = {
        async list(userId: string, filters: unknown) { observed.push({ operation: 'list', userId, filters }); return [{ userId }]; },
        async get(userId: string, entryId: string) { observed.push({ operation: 'get', userId, entryId }); return { userId, id: entryId }; },
        async add(userId: string, input: { externalId: unknown }) {
            observed.push({ operation: 'add', userId, externalId: input.externalId });
            return { id: '1', workId: '22' };
        },
        async updateStatus(userId: string, entryId: string) { observed.push({ operation: 'update', userId, entryId }); return { userId }; },
        async setFavorite(userId: string, entryId: string, favorite: boolean) { observed.push({ operation: 'favorite', userId, entryId, favorite }); return { userId, favorite }; },
        async remove(userId: string, entryId: string) { observed.push({ operation: 'remove', userId, entryId }); return true; }
    } as unknown as LibraryWorkService;

    await withServer(true, service, async (url) => {
        const headers = { authorization: `Bearer ${token('owner-1')}` };
        const list = await fetch(url, { headers });
        assert.deepEqual(await list.json(), [{ userId: 'owner-1' }]);

        const filtered = await fetch(`${url}?type=manga&format=MANHWA&status=watched&favorite=true&sort=createdAt&order=asc`, { headers });
        assert.equal(filtered.status, 200);
        assert.deepEqual(observed[1]?.filters, {
            type: 'MANGA', format: 'MANHWA', status: 'watched', favorite: true, sort: 'createdAt', order: 'asc'
        });
        const favorites = await fetch(`${url}/favorites`, { headers });
        assert.equal(favorites.status, 200);
        assert.deepEqual(observed[2]?.filters, { favorite: true });
        const individual = await fetch(`${url}/1`, { headers });
        assert.equal(individual.status, 200);

        const created = await fetch(url, {
            method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify({
                externalId: { provider: 'anilist', contentType: 'ANIME', value: '5114' },
                title: 'Fixture', image: 'https://fixture.test/cover.jpg', status: 'watching'
            })
        });
        assert.equal(created.status, 201);
        assert.deepEqual(observed[4], { operation: 'add', userId: 'owner-1', externalId: { provider: 'anilist', contentType: 'ANIME', value: '5114' } });

        const updated = await fetch(`${url}/1`, {
            method: 'PATCH', headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify({ status: 'watched' })
        });
        assert.equal(updated.status, 200);
        const favorite = await fetch(`${url}/1/favorite`, { method: 'PUT', headers });
        assert.equal(favorite.status, 200);
        const unfavorite = await fetch(`${url}/1/favorite`, { method: 'DELETE', headers });
        assert.equal(unfavorite.status, 200);
        const removed = await fetch(`${url}/1`, { method: 'DELETE', headers });
        assert.equal(removed.status, 204);
        assert.deepEqual(observed.slice(5), [
            { operation: 'update', userId: 'owner-1', entryId: '1' },
            { operation: 'favorite', userId: 'owner-1', entryId: '1', favorite: true },
            { operation: 'favorite', userId: 'owner-1', entryId: '1', favorite: false },
            { operation: 'remove', userId: 'owner-1', entryId: '1' }
        ]);

        const mismatchedProvider = await fetch(url, {
            method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
            body: JSON.stringify({
                externalId: { provider: 'myanimelist', contentType: 'ANIME', value: '5114' },
                title: 'Fixture', image: 'https://fixture.test/cover.jpg', status: 'watching'
            })
        });
        assert.equal(mismatchedProvider.status, 400);
        assert.equal(observed[observed.length - 1]?.operation, 'remove');
    });
});

test('progress route validates integer ranges and scopes the update to the authenticated user', async () => {
    const updates: unknown[][] = [];
    const service = {
        async updateProgress(...args: unknown[]) { updates.push(args); return { id: args[1], progressCount: args[2], volumesRead: args[3] ?? null }; }
    } as unknown as LibraryWorkService;
    await withServer(true, service, async url => {
        const headers = { authorization: `Bearer ${token('progress-owner')}`, 'content-type': 'application/json' };
        const invalidValues: unknown[] = [-1, 1.5, '3', 4_294_967_296];
        for (const progressCount of invalidValues) {
            const invalid = await fetch(`${url}/12/progress`, { method: 'PATCH', headers, body: JSON.stringify({ progressCount }) });
            assert.equal(invalid.status, 400);
        }
        const invalidVolumes = await fetch(`${url}/12/progress`, { method: 'PATCH', headers, body: JSON.stringify({ progressCount: 2, volumesRead: 1.25 }) });
        assert.equal(invalidVolumes.status, 400);
        const emptyUpdate = await fetch(`${url}/12/progress`, { method: 'PATCH', headers, body: JSON.stringify({}) });
        assert.equal(emptyUpdate.status, 400);
        const valid = await fetch(`${url}/12/progress`, {
            method: 'PATCH', headers,
            body: JSON.stringify({ progressCount: 4_294_967_295, volumesRead: null })
        });
        assert.equal(valid.status, 200);
        assert.deepEqual(updates, [['progress-owner', '12', 4_294_967_295, null]]);
        assert.deepEqual(await valid.json(), { id: '12', progressCount: 4_294_967_295, volumesRead: null });
        const volumesOnly = await fetch(`${url}/12/progress`, {
            method: 'PATCH', headers,
            body: JSON.stringify({ volumesRead: 3 })
        });
        assert.equal(volumesOnly.status, 200);
        assert.deepEqual(updates[1], ['progress-owner', '12', undefined, 3]);
    });
});

test('rating route accepts integer scores or null and scopes updates to authenticated user', async () => {
    const updates: unknown[][] = [];
    const service = { async updateRating(...args: unknown[]) { updates.push(args); return { id: args[1], personalScore: args[2] }; } } as unknown as LibraryWorkService;
    await withServer(true, service, async (url) => {
        const headers = { authorization: `Bearer ${token('rating-owner')}`, 'content-type': 'application/json' };
        for (const value of [-1, 0, 1.5, 11, '9', undefined]) {
            const invalid = await fetch(`${url}/8/rating`, { method: 'PATCH', headers, body: JSON.stringify({ personalScore: value }) });
            assert.equal(invalid.status, 400);
            assert.equal((await invalid.json()).code, 'INVALID_PERSONAL_SCORE');
        }
        for (const personalScore of [1, 10, null]) {
            const response = await fetch(`${url}/8/rating`, { method: 'PATCH', headers, body: JSON.stringify({ personalScore }) });
            assert.equal(response.status, 200);
        }
        assert.deepEqual(updates, [
            ['rating-owner', '8', 1], ['rating-owner', '8', 10], ['rating-owner', '8', null]
        ]);
    });
});

test('unsupported manga write is reported without disguising current provider and schema limitations', async () => {
    const service = {
        async list() { return []; },
        async add() { throw new LibraryWorkError('Manga is not yet enabled.', 501, 'CONTENT_TYPE_NOT_READY'); },
        async updateStatus() { return null; }, async remove() { return false; }
    } as unknown as LibraryWorkService;
    await withServer(true, service, async (url) => {
        const response = await fetch(url, {
            method: 'POST',
            headers: { authorization: `Bearer ${token('owner-1')}`, 'content-type': 'application/json' },
            body: JSON.stringify({
                externalId: { provider: 'anilist', contentType: 'MANGA', value: '42' },
                title: 'Manga', image: 'https://fixture.test/manga.jpg', status: 'want_to_watch'
            })
        });
        assert.equal(response.status, 501);
        assert.equal((await response.json()).code, 'CONTENT_TYPE_NOT_READY');
    });
});

test('synthetic provider identity is accepted for anime and manga only when selected by the router', async () => {
    const providerId = 'animerep-dev-fixture';
    const operations: unknown[] = [];
    const service = {
        async list(userId: string) { operations.push(['list', userId]); return []; },
        async add(userId: string, input: { externalId: unknown }) {
            operations.push(['add', userId, input.externalId]);
            return { id: '1', externalIds: [input.externalId] };
        },
        async updateStatus(userId: string, entryId: string) { operations.push(['status', userId, entryId]); return {}; },
        async setFavorite(userId: string, entryId: string, favorite: boolean) { operations.push(['favorite', userId, entryId, favorite]); return {}; },
        async remove(userId: string, entryId: string) { operations.push(['remove', userId, entryId]); return true; }
    } as unknown as LibraryWorkService;

    await withServer(true, service, async (url) => {
        const headers = { authorization: `Bearer ${token('fixture-owner')}`, 'content-type': 'application/json' };
        const identities = [
            { provider: providerId, contentType: 'ANIME', value: '4200000001' },
            { provider: providerId, contentType: 'MANGA', value: '4200000002' }
        ];
        for (const externalId of identities) {
            const created = await fetch(url, {
                method: 'POST', headers,
                body: JSON.stringify({ externalId, title: 'Synthetic work', image: 'https://fixture.test/cover.jpg', status: 'want_to_watch' })
            });
            assert.equal(created.status, 201);
            assert.deepEqual((await created.json()).externalIds, [externalId]);
        }
        await fetch(`${url}/1`, { method: 'PATCH', headers, body: JSON.stringify({ status: 'watching' }) });
        await fetch(`${url}/1/favorite`, { method: 'PUT', headers });
        await fetch(`${url}/1`, { method: 'DELETE', headers });
        assert.deepEqual(operations, [
            ['add', 'fixture-owner', identities[0]], ['add', 'fixture-owner', identities[1]],
            ['status', 'fixture-owner', '1'], ['favorite', 'fixture-owner', '1', true], ['remove', 'fixture-owner', '1']
        ]);

        const unauthorized = await fetch(url, {
            method: 'POST', headers,
            body: JSON.stringify({
                externalId: { provider: 'untrusted-provider', contentType: 'ANIME', value: '3' },
                title: 'Not allowed', image: 'https://fixture.test/cover.jpg', status: 'watching'
            })
        });
        assert.equal(unauthorized.status, 400);
        assert.equal((await unauthorized.json()).code, 'PROVIDER_MISMATCH');
    }, providerId);
});
