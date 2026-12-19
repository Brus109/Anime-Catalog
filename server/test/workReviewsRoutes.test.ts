import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { createReviewsRouter } from '../src/routes/reviews';
import { WorkReviewService } from '../src/services/workReviewService';

const secret = 'review-route-test-secret';
process.env.JWT_SECRET = secret;
const token = (sub: string) => jwt.sign({ sub }, secret);

async function withServer(service: WorkReviewService, callback: (url: string) => Promise<void>) {
    const app = express(); app.use(express.json());
    app.use('/reviews', createReviewsRouter({ providerId: 'anilist', supportedTypes: new Set(['ANIME', 'MANGA']), service }));
    const server = app.listen(0); await new Promise<void>(resolve => server.once('listening', resolve));
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('No ephemeral server address');
    try { await callback(`http://127.0.0.1:${address.port}/reviews`); }
    finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('review routes require authentication and scope reads, idempotent saves, and deletion to the caller', async () => {
    const calls: unknown[][] = [];
    const service = {
        async get(...args: unknown[]) { calls.push(['get', ...args]); return null; },
        async save(...args: unknown[]) { calls.push(['save', ...args]); return { id: '1', body: 'text', containsSpoilers: false }; },
        async remove(...args: unknown[]) { calls.push(['remove', ...args]); return true; }
    } as unknown as WorkReviewService;
    await withServer(service, async url => {
        assert.equal((await fetch(`${url}/anilist/anime/5114`)).status, 401);
        const headers = { authorization: `Bearer ${token('review-owner')}`, 'content-type': 'application/json' };
        const get = await fetch(`${url}/anilist/anime/5114`, { headers });
        assert.deepEqual(await get.json(), { review: null });
        const put = await fetch(`${url}/anilist/manga/123`, { method: 'PUT', headers, body: JSON.stringify({ body: 'Line 1\nLine 2', containsSpoilers: true }) });
        assert.equal(put.status, 200);
        assert.equal((await fetch(`${url}/anilist/anime/5114`, { method: 'DELETE', headers })).status, 204);
        assert.deepEqual(calls.map(call => call.slice(0, 3)), [
            ['get', 'review-owner', { provider: 'anilist', contentType: 'ANIME', value: '5114' }],
            ['save', 'review-owner', { provider: 'anilist', contentType: 'MANGA', value: '123' }],
            ['remove', 'review-owner', { provider: 'anilist', contentType: 'ANIME', value: '5114' }]
        ]);
        assert.equal((await fetch(`${url}/anilist/manga/123`, { method: 'PUT', headers, body: JSON.stringify({ body: ' ', containsSpoilers: false }) })).status, 400);
        assert.equal((await fetch(`${url}/anilist/unknown/123`, { headers })).status, 400);
    });
});
