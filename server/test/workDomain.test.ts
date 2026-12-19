import assert from 'node:assert/strict';
import test from 'node:test';
import { createAniListProvider } from '../src/providers/anilistProvider';
import { CatalogProvider } from '../src/providers/catalogProvider';
import { ExternalId, Work, WorkRelation, WorkSearchQuery } from '../src/types/work';

const anime: Work = {
    externalIds: [{ provider: 'anilist', contentType: 'ANIME', value: '21827' }],
    type: 'ANIME',
    format: 'TV',
    origin: { countryCode: 'JP' },
    title: 'Fullmetal Alchemist: Brotherhood',
    anime: { episodes: 64, studios: ['Bones'] }
};

const manga: Work = {
    externalIds: [{ provider: 'sample-provider', contentType: 'MANGA', value: 'm-51' }],
    type: 'MANGA',
    format: 'WEBTOON',
    title: 'Example Webtoon',
    manga: { chapters: null, authors: ['A. Author'] }
};

function createMockProvider(): CatalogProvider {
    return {
        id: 'fixture-provider',
        capabilities: new Set(['search', 'details', 'relations']),
        async search(query: WorkSearchQuery) {
            return { works: query.type === 'MANGA' ? [manga] : [anime], page: query.page || 1 };
        },
        async getDetails(id: ExternalId) {
            return id.provider === 'anilist' ? anime : manga;
        },
        async getRelations(): Promise<WorkRelation[]> {
            return [{ relationType: 'ADAPTATION', work: manga }];
        }
    };
}

test('domain supports anime, manga, unknown formats, and absent provider fields', async () => {
    const provider = createMockProvider();
    const result = await provider.search({ type: 'MANGA' });
    const unknown: Work = {
        externalIds: [{ provider: 'other-provider', contentType: 'UNKNOWN', value: 'x-1' }],
        type: 'UNKNOWN',
        format: 'FUTURE_FORMAT',
        title: 'Unknown format'
    };

    assert.equal(anime.anime?.episodes, 64);
    assert.equal(result.works[0]?.manga?.chapters, null);
    assert.equal(unknown.origin, undefined);
    assert.equal(unknown.coverImage, undefined);
    assert.equal(unknown.format, 'FUTURE_FORMAT');
});

test('external IDs retain provider and content type scope', async () => {
    const provider = createMockProvider();
    const anilistId: ExternalId = { provider: 'anilist', contentType: 'ANIME', value: '42' };
    const otherProviderId: ExternalId = { provider: 'other', contentType: 'ANIME', value: '42' };

    assert.notDeepEqual(anilistId, otherProviderId);
    assert.equal((await provider.getDetails(anilistId))?.type, 'ANIME');
    assert.equal((await provider.getDetails({ provider: 'other', contentType: 'MANGA', value: '42' }))?.type, 'MANGA');
});

test('mock provider can return real cross-format relations without title inference', async () => {
    const provider = createMockProvider();
    const relations = await provider.getRelations!({ provider: 'fixture', contentType: 'ANIME', value: 'a-1' });

    assert.equal(relations[0]?.relationType, 'ADAPTATION');
    assert.equal(relations[0]?.work.type, 'MANGA');
    assert.equal(relations[0]?.work.title, manga.title);
});

test('AniList compatibility adapter maps current anime data and propagates provider errors', async () => {
    const providerError = new Error('simulated upstream failure');
    const adapter = createAniListProvider({
        search: async () => [{ id: 21827, title: 'FMA', image: 'cover.jpg' }],
        details: async () => ({
            id: 21827, title: 'FMA', titleEnglish: null, image: 'cover.jpg', synopsis: '',
            episodes: 64, score: null, genres: [], status: null, rating: null,
            season: null, year: null, studios: []
        }),
        relations: async () => [],
        recommendations: async () => [],
        popular: async () => { throw providerError; },
        seasonal: async () => [],
        upcoming: async () => []
    });
    const results = await adapter.search({ type: 'ANIME', query: 'FMA' });
    const detail = await adapter.getDetails({ provider: 'anilist', contentType: 'ANIME', value: '21827' });

    assert.equal(results.works[0]?.externalIds[0]?.provider, 'anilist');
    assert.equal(results.works[0]?.type, 'ANIME');
    assert.equal(detail?.anime?.episodes, 64);
    await assert.rejects(adapter.getPopular!('ANIME'), (error: unknown) => error === providerError);
    assert.equal(await adapter.getDetails({ provider: 'other-provider', contentType: 'ANIME', value: '21827' }), null);
});

