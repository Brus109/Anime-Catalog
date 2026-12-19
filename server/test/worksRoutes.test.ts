import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { activeCatalogProvider } from '../src/providers/activeCatalogProvider';
import { CatalogProvider } from '../src/providers/catalogProvider';
import { createWorksRouter } from '../src/routes/works';
import { ExternalId, Work, WorkRelation } from '../src/types/work';

const anime: Work = {
    externalIds: [{ provider: 'fixture', contentType: 'ANIME', value: '77' }],
    type: 'ANIME',
    format: 'TV',
    title: 'Fixture Anime',
    coverImage: 'https://fixture.test/anime.jpg'
};

const manga: Work = {
    externalIds: [{ provider: 'fixture', contentType: 'MANGA', value: '77' }],
    type: 'MANGA',
    format: 'MANGA',
    origin: { countryCode: 'KR' },
    title: 'Fixture Manhwa',
    coverImage: 'https://fixture.test/manga.jpg'
};

function fixtureProvider(overrides: Partial<CatalogProvider> = {}): CatalogProvider {
    return {
        id: 'fixture',
        capabilities: new Set(['search', 'details', 'relations', 'recommendations', 'popular']),
        supportedTypes: new Set(['ANIME', 'MANGA']),
        searchFilters: new Set(['genre', 'format', 'status']),
        searchFormats: { ANIME: ['TV'], MANGA: ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT'] },
        async search(query) {
            const work = query.type === 'MANGA' ? manga : anime;
            return { works: [work], page: query.page || 1, hasNextPage: true };
        },
        async getDetails(id: ExternalId) {
            return id.contentType === 'MANGA' ? manga : anime;
        },
        async getRelations(id: ExternalId): Promise<WorkRelation[]> {
            return [{ relationType: 'ADAPTATION', work: id.contentType === 'MANGA' ? anime : manga }];
        },
        async getRecommendations(id: ExternalId) {
            return [id.contentType === 'MANGA' ? anime : manga];
        },
        async getPopular(type) {
            return { works: [type === 'MANGA' ? manga : anime], page: 1, hasNextPage: true };
        },
        ...overrides
    };
}

async function withServer(provider: CatalogProvider, callback: (baseUrl: string) => Promise<void>) {
    const app = express();
    app.use('/api/works', createWorksRouter(provider));
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP address');

    try {
        await callback(`http://127.0.0.1:${address.port}/api/works`);
    } finally {
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
}

test('generic search supports anime, manga, mixed results, formats and scoped same-number IDs', async () => {
    await withServer(fixtureProvider(), async (baseUrl) => {
        const animeResponse = await fetch(`${baseUrl}/search?type=ANIME&q=fixture&page=2&perPage=8`);
        const animeBody = await animeResponse.json() as any;
        assert.equal(animeBody.works[0].type, 'ANIME');
        assert.equal(animeBody.works[0].externalIds[0].value, '77');

        const mangaResponse = await fetch(`${baseUrl}/search?type=MANGA&q=fixture&format=MANHWA`);
        const mangaBody = await mangaResponse.json() as any;
        assert.equal(mangaBody.works[0].type, 'MANGA');
        assert.equal(mangaBody.works[0].format, 'MANGA');
        assert.equal(mangaBody.works[0].origin.countryCode, 'KR');

        const categoryAlias = await fetch(`${baseUrl}/search?type=MANHWA`);
        assert.equal(categoryAlias.status, 200);
        assert.equal((await categoryAlias.json() as any).works[0].origin.countryCode, 'KR');

        const statusExplore = await fetch(`${baseUrl}/search?type=MANGA&status=RELEASING`);
        assert.equal(statusExplore.status, 200);
        assert.equal((await statusExplore.json() as any).works[0].type, 'MANGA');

        const allResponse = await fetch(`${baseUrl}/search?type=ALL&q=fixture&perPage=2`);
        const allBody = await allResponse.json() as any;
        assert.deepEqual(allBody.works.map((work: Work) => work.type), ['ANIME', 'MANGA']);
        assert.equal(allBody.works[0].externalIds[0].value, allBody.works[1].externalIds[0].value);
        assert.equal(allBody.hasNextPage, true);
        assert.equal(allBody.total, null);
    });
});

test('format-only search is allowed only when advertised by the provider', async () => {
    const provider = fixtureProvider({
        searchFilters: new Set(['format']),
        searchFormats: { MANGA: ['MANGA', 'MANHWA'] }
    });
    await withServer(provider, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/search?type=MANGA&format=MANHWA`);
        assert.equal(response.status, 200);
        assert.equal((await response.json() as { works: Work[] }).works[0]?.format, 'MANGA');
    });

    await withServer(fixtureProvider({ searchFilters: new Set(['genre']) }), async (baseUrl) => {
        const response = await fetch(`${baseUrl}/search?type=MANGA&format=MANHWA`);
        assert.equal(response.status, 501);
        assert.equal((await response.json() as { code: string }).code, 'FILTER_NOT_SUPPORTED');
    });
});

test('capabilities endpoint exposes provider support and available filters', async () => {
    const provider = fixtureProvider({
        searchFilters: new Set(['genre', 'format']),
        searchFormats: { MANGA: ['MANGA', 'MANHWA', 'NOVEL'] }
    });
    await withServer(provider, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/capabilities`);
        assert.deepEqual(await response.json(), {
            provider: 'fixture',
            supportedTypes: ['ANIME', 'MANGA'],
            operations: { search: true, popular: true, trending: false, details: true, relations: true, recommendations: true },
            searchFilters: ['genre', 'format'],
            searchFormats: { MANGA: ['MANGA', 'MANHWA', 'NOVEL'] }
        });
    });
});

test('details use provider, content type and external ID together', async () => {
    await withServer(fixtureProvider(), async (baseUrl) => {
        const animeResponse = await fetch(`${baseUrl}/fixture/anime/77`);
        const mangaResponse = await fetch(`${baseUrl}/fixture/manga/77`);
        assert.equal((await animeResponse.json() as Work).title, anime.title);
        assert.equal((await mangaResponse.json() as Work).title, manga.title);

        const wrongProvider = await fetch(`${baseUrl}/another-provider/anime/77`);
        assert.equal(wrongProvider.status, 404);
        assert.equal((await wrongProvider.json() as any).code, 'PROVIDER_NOT_AVAILABLE');
    });
});

test('relations identify their source and provider; recommendations remain a separate response', async () => {
    await withServer(fixtureProvider(), async (baseUrl) => {
        const relationsResponse = await fetch(`${baseUrl}/fixture/anime/77/relations`);
        const relations = await relationsResponse.json() as any;
        assert.deepEqual(relations.source, { provider: 'fixture', contentType: 'ANIME', value: '77' });
        assert.equal(relations.provider, 'fixture');
        assert.deepEqual(relations.supportedTypes, ['ANIME', 'MANGA']);
        assert.equal(relations.relations[0].relationType, 'ADAPTATION');
        assert.equal(relations.relations[0].work.type, 'MANGA');
        assert.deepEqual(relations.relations[0].work.externalIds[0], manga.externalIds[0]);

        const recommendationsResponse = await fetch(`${baseUrl}/fixture/manga/77/recommendations`);
        const recommendations = await recommendationsResponse.json() as any;
        assert.equal(recommendations.recommendations[0].type, 'ANIME');
        assert.equal(recommendations.relations, undefined);
    });
});

test('popular supports one or both content types without merging scores', async () => {
    await withServer(fixtureProvider(), async (baseUrl) => {
        const response = await fetch(`${baseUrl}/popular?type=ALL&page=3`);
        const body = await response.json() as any;
        assert.deepEqual(body.works.map((work: Work) => work.type), ['ANIME', 'MANGA']);
        assert.equal(body.page, 3);
        assert.equal(body.total, null);

        const manhwaResponse = await fetch(`${baseUrl}/popular?type=MANHWA&page=1`);
        const manhwaBody = await manhwaResponse.json() as any;
        assert.equal(manhwaBody.works[0].format, 'MANGA');
        assert.equal(manhwaBody.works[0].origin.countryCode, 'KR');
    });
});

test('unsupported types and optional capabilities return explicit HTTP errors', async () => {
    const animeOnly = fixtureProvider({
        supportedTypes: new Set(['ANIME']),
        capabilities: new Set(['search', 'details'])
    });
    await withServer(animeOnly, async (baseUrl) => {
        const unsupportedType = await fetch(`${baseUrl}/search?type=MANGA&q=test`);
        assert.equal(unsupportedType.status, 501);
        assert.equal((await unsupportedType.json() as any).code, 'TYPE_NOT_SUPPORTED');

        const unsupportedRelations = await fetch(`${baseUrl}/fixture/anime/77/relations`);
        assert.equal(unsupportedRelations.status, 501);
        assert.equal((await unsupportedRelations.json() as any).code, 'CAPABILITY_NOT_SUPPORTED');
    });
});

test('invalid types, filters and pagination are rejected; provider errors retain status', async () => {
    const broken = fixtureProvider({
        search: async () => { throw Object.assign(new Error('Rate limit'), { statusCode: 429 }); }
    });
    await withServer(broken, async (baseUrl) => {
        const invalidType = await fetch(`${baseUrl}/search?type=BOOK&q=test`);
        assert.equal(invalidType.status, 400);

        const invalidPage = await fetch(`${baseUrl}/popular?page=0`);
        assert.equal(invalidPage.status, 400);

        const invalidFormat = await fetch(`${baseUrl}/search?q=test&format=bad%20format`);
        assert.equal(invalidFormat.status, 400);

        const rateLimit = await fetch(`${baseUrl}/search?type=ANIME&q=test`);
        assert.equal(rateLimit.status, 429);
        assert.equal((await rateLimit.json() as any).code, 'RATE_LIMITED');
    });
});

test('ALL advertises provider type gaps instead of silently implying full coverage', async () => {
    const animeOnly = fixtureProvider({ supportedTypes: new Set(['ANIME']) });
    await withServer(animeOnly, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/search?type=ALL&q=test`);
        const body = await response.json() as any;
        assert.equal(response.status, 200);
        assert.deepEqual(body.unsupportedTypes, ['MANGA']);
        assert.deepEqual(body.works.map((work: Work) => work.type), ['ANIME']);
    });
});

test('the active AniList adapter rejects manga searches without making an upstream request', async () => {
    await withServer(activeCatalogProvider, async (baseUrl) => {
        const response = await fetch(`${baseUrl}/search?type=MANGA&q=berserk`);
        assert.equal(response.status, 501);
        assert.equal((await response.json() as any).code, 'TYPE_NOT_SUPPORTED');
    });
});
