import assert from 'node:assert/strict';
import test from 'node:test';
import { createAniListProvider } from '../src/providers/anilistProvider';
import { ExternalId, Work, WorkSearchQuery } from '../src/types/work';

const reading: Work = {
    externalIds: [{ provider: 'anilist', contentType: 'MANGA', value: '108556' }],
    type: 'MANGA', format: 'MANGA', origin: { countryCode: 'KR' }, title: 'Fixture Manhwa',
    bannerImage: null, coverImage: 'cover.jpg', manga: { chapters: 30, volumes: null, authors: ['Writer'], illustrators: ['Artist'] }
};

function operations(overrides: Record<string, unknown> = {}) {
    return {
        search: async () => [], details: async () => ({
            id: 1, title: 'Anime', titleEnglish: null, image: '', synopsis: '', episodes: null,
            score: null, genres: [], status: null, rating: null, season: null, year: null, studios: []
        }),
        relations: async () => [], recommendations: async () => [], popular: async () => [], seasonal: async () => [], upcoming: async () => [],
        ...overrides
    } as any;
}

test('AniList reading adapter exposes generic capabilities and forwards native query filters', async () => {
    let received: WorkSearchQuery | undefined;
    const result = { works: [reading], page: 2, hasNextPage: true, total: 95 };
    const provider = createAniListProvider(operations({
        workSearch: async (query: WorkSearchQuery) => { received = query; return result; },
        workDetails: async (id: ExternalId) => id.value === '108556' ? reading : null,
        workRelations: async () => [],
        workRecommendations: async () => [reading],
        workPopular: async (_type: string, page: number, format?: string) => ({ ...result, page, format }),
        trending: async () => result
    }), true);

    const searched = await provider.search({
        type: 'MANGA', query: 'spy', format: 'MANHWA', genres: ['Action'], status: 'RELEASING', page: 2, perPage: 12
    });
    assert.deepEqual(received, {
        type: 'MANGA', query: 'spy', format: 'MANHWA', genres: ['Action'], status: 'RELEASING', page: 2, perPage: 12
    });
    assert.equal(searched.hasNextPage, true);
    assert.deepEqual([...provider.supportedTypes || []], ['ANIME', 'MANGA']);
    assert.ok(provider.capabilities.has('manga-search'));
    assert.ok(provider.capabilities.has('trending'));
    assert.deepEqual(provider.searchFormats?.MANGA, ['MANGA', 'MANHWA', 'MANHUA', 'NOVEL', 'ONE_SHOT']);
    assert.equal((await provider.getDetails({ provider: 'anilist', contentType: 'MANGA', value: '108556' }))?.manga?.chapters, 30);
});

test('AniList provider preserves the anime duration in the shared work identity model', async () => {
    const provider = createAniListProvider(operations({
        details: async () => ({ id: 25, title: 'Fixture anime', titleEnglish: null, image: '', synopsis: '', episodes: 12,
            duration: 24, score: null, genres: [], status: null, rating: null, season: null, year: null, studios: [] })
    }), true);
    const detail = await provider.getDetails({ provider: 'anilist', contentType: 'ANIME', value: '25' });
    assert.equal(detail?.anime?.durationMinutes, 24);
});

test('reading queries stay off by default and disabled manga access performs no provider call', async () => {
    let calls = 0;
    const provider = createAniListProvider(operations({
        workSearch: async () => { calls += 1; throw new Error('must not be called'); },
        workDetails: async () => { calls += 1; return reading; }
    }));

    assert.deepEqual([...provider.supportedTypes || []], ['ANIME']);
    assert.equal(await provider.getDetails({ provider: 'anilist', contentType: 'MANGA', value: '108556' }), null);
    assert.deepEqual(await provider.search({ type: 'MANGA', query: 'fixture' }), { works: [], page: 1, hasNextPage: false });
    assert.equal(calls, 0);
});

test('relations and recommendations preserve scoped identities and remain separate', async () => {
    const anime: Work = {
        externalIds: [{ provider: 'anilist', contentType: 'ANIME', value: '212888' }],
        type: 'ANIME', title: 'Adaptation', format: 'TV'
    };
    const provider = createAniListProvider(operations({
        workRelations: async () => [{ relationType: 'ADAPTATION', work: anime }],
        workRecommendations: async () => [reading]
    }), true);
    const relation = await provider.getRelations!({ provider: 'anilist', contentType: 'MANGA', value: '108556' });
    const recommendations = await provider.getRecommendations!({ provider: 'anilist', contentType: 'MANGA', value: '108556' });
    assert.equal(relation[0]?.relationType, 'ADAPTATION');
    assert.deepEqual(relation[0]?.work.externalIds[0], anime.externalIds[0]);
    assert.deepEqual(recommendations[0]?.externalIds[0], reading.externalIds[0]);
});
