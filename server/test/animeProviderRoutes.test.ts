import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createAnimeRouter } from '../src/routes/anime';
import { CatalogProvider } from '../src/providers/catalogProvider';
import { ExternalId, Work, WorkRelation } from '../src/types/work';

const anime: Work = {
    externalIds: [{ provider: 'fixture', contentType: 'ANIME', value: '77' }],
    type: 'ANIME',
    format: 'TV',
    title: 'Fixture Anime',
    alternativeTitles: ['Fixture Anime English'],
    coverImage: 'https://fixture.test/cover.jpg',
    synopsis: 'Fixture synopsis',
    genres: ['Drama'],
    status: 'FINISHED',
    score: 8.7,
    anime: { episodes: 12, season: 'spring', year: 2025, studios: ['Studio Fixture'] }
};

const relatedAnime: Work = {
    ...anime,
    externalIds: [{ provider: 'fixture', contentType: 'ANIME', value: '78' }],
    title: 'Fixture Anime 2'
};

function createProvider(overrides: Partial<CatalogProvider> = {}): CatalogProvider {
    return {
        id: 'fixture',
        capabilities: new Set(['search', 'details', 'relations', 'recommendations', 'popular', 'seasonal', 'upcoming']),
        async search(query) {
            assert.equal(query.type, 'ANIME');
            assert.equal(query.page, 3);
            assert.deepEqual(query.genres, ['Drama']);
            return { works: [anime], page: query.page || 1, hasNextPage: true };
        },
        async getDetails(id: ExternalId) {
            assert.deepEqual(id, { provider: 'fixture', contentType: 'ANIME', value: '77' });
            return anime;
        },
        async getRelations(): Promise<WorkRelation[]> {
            return [{ relationType: 'SEQUEL', work: relatedAnime }];
        },
        async getRecommendations() {
            return [{ ...relatedAnime, votes: 12, fallback: false }];
        },
        async getPopular() {
            return { works: [anime], page: 1 };
        },
        async getSeasonal() {
            return { works: [anime], page: 1 };
        },
        async getUpcoming() {
            return { works: [anime], page: 1 };
        },
        ...overrides
    };
}

async function withServer(provider: CatalogProvider, callback: (baseUrl: string) => Promise<void>) {
    const app = express();
    app.use('/api', createAnimeRouter(provider));
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP address');

    try {
        await callback(`http://127.0.0.1:${address.port}/api`);
    } finally {
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

test('existing anime HTTP endpoints use the injected provider and preserve legacy response shapes', async () => {
    await withServer(createProvider(), async (baseUrl) => {
        const searchResponse = await fetch(`${baseUrl}/search?q=fixture&genre=Drama&page=3`);
        assert.equal(searchResponse.status, 200);
        assert.deepEqual(await searchResponse.json(), [{
            id: 77,
            title: 'Fixture Anime',
            image: 'https://fixture.test/cover.jpg'
        }]);

        const detailResponse = await fetch(`${baseUrl}/anime/77`);
        assert.equal(detailResponse.status, 200);
        assert.deepEqual(await detailResponse.json(), {
            id: 77,
            title: 'Fixture Anime',
            image: 'https://fixture.test/cover.jpg',
            titleEnglish: 'Fixture Anime English',
            synopsis: 'Fixture synopsis',
            episodes: 12,
            score: 8.7,
            genres: ['Drama'],
            status: 'FINISHED',
            rating: null,
            season: 'spring',
            year: 2025,
            studios: ['Studio Fixture']
        });

        const listResponse = await fetch(`${baseUrl}/popular`);
        assert.deepEqual(await listResponse.json(), [{ id: 77, title: 'Fixture Anime', image: 'https://fixture.test/cover.jpg' }]);

        const seasonResponse = await fetch(`${baseUrl}/season`);
        assert.deepEqual(await seasonResponse.json(), [{ id: 77, title: 'Fixture Anime', image: 'https://fixture.test/cover.jpg' }]);

        const upcomingResponse = await fetch(`${baseUrl}/upcoming`);
        assert.deepEqual(await upcomingResponse.json(), [{ id: 77, title: 'Fixture Anime', image: 'https://fixture.test/cover.jpg' }]);

        const relationsResponse = await fetch(`${baseUrl}/anime/77/relations`);
        assert.deepEqual(await relationsResponse.json(), [{
            id: 78,
            title: 'Fixture Anime 2',
            image: 'https://fixture.test/cover.jpg',
            relationType: 'SEQUEL',
            format: 'TV'
        }]);

        const recommendationsResponse = await fetch(`${baseUrl}/anime/77/recommendations`);
        assert.deepEqual(await recommendationsResponse.json(), [{
            id: 78,
            title: 'Fixture Anime 2',
            image: 'https://fixture.test/cover.jpg',
            votes: 12,
            fallback: false
        }]);
    });
});

test('provider failures retain upstream status and unavailable optional capabilities return 501', async () => {
    const provider = createProvider({
        search: async () => { throw Object.assign(new Error('Simulated upstream timeout'), { statusCode: 504 }); }
    });
    delete (provider as Partial<CatalogProvider>).getPopular;

    await withServer(provider, async (baseUrl) => {
        const failedSearch = await fetch(`${baseUrl}/search?q=fixture`);
        assert.equal(failedSearch.status, 504);
        assert.deepEqual(await failedSearch.json(), { error: 'Simulated upstream timeout' });

        const popular = await fetch(`${baseUrl}/popular`);
        assert.equal(popular.status, 501);
        assert.deepEqual(await popular.json(), { error: 'Catalog provider does not support popular anime.' });
    });
});

