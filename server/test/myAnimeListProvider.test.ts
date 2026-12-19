import assert from 'node:assert/strict';
import test from 'node:test';
import axios, { AxiosRequestConfig, AxiosResponse } from 'axios';
import { createMyAnimeListClient, MyAnimeListApiClient, MyAnimeListApiError } from '../src/providers/myAnimeListClient';
import { createMyAnimeListProvider, mapMyAnimeListWork } from '../src/providers/myAnimeListProvider';
import { activeCatalogProvider } from '../src/providers/activeCatalogProvider';

const animeFixture = {
    id: 5114,
    title: 'Fullmetal Alchemist: Brotherhood',
    alternative_titles: { en: 'Fullmetal Alchemist: Brotherhood', ja: '鋼の錬金術師 FULLMETAL ALCHEMIST', synonyms: ['FMAB'] },
    main_picture: { medium: 'https://img.test/fma-medium.jpg', large: 'https://img.test/fma-large.jpg' },
    media_type: 'tv',
    status: 'finished_airing',
    start_date: '2009-04-05',
    end_date: '2010-07-04',
    mean: 9.1,
    synopsis: 'Two brothers search for the philosopher\'s stone.',
    genres: [{ id: 1, name: 'Action' }, { id: 2, name: 'Adventure' }],
    num_episodes: 64,
    start_season: { year: 2009, season: 'spring' },
    studios: [{ id: 1, name: 'Bones' }]
};

const mangaFixture = {
    id: 30002,
    title: 'Berserk',
    media_type: 'manga',
    main_picture: { medium: 'https://img.test/berserk.jpg' },
    num_chapters: 0,
    num_volumes: 0,
    authors: [{ node: { first_name: 'Kentaro', last_name: 'Miura' }, role: 'Story & Art' }]
};

test('MAL adapter stays opt-in and AniList remains the active provider', () => {
    const provider = createMyAnimeListProvider(mockClient(() => {
        throw new Error('The mock should not be called during provider construction.');
    }));
    assert.equal(provider.id, 'myanimelist');
    assert.equal(activeCatalogProvider.id, 'anilist');
});

function mockClient(handler: (path: string, params: Record<string, string | number>) => unknown): MyAnimeListApiClient {
    return {
        async get(path, params = {}) {
            return handler(path, params);
        }
    };
}

test('maps anime details, cover variants, alternate titles and optional source metadata', () => {
    const work = mapMyAnimeListWork(animeFixture, 'anime');
    assert.ok(work);
    assert.equal(work.type, 'ANIME');
    assert.equal(work.format, 'TV');
    assert.equal(work.externalIds[0]?.provider, 'myanimelist');
    assert.equal(work.externalIds[0]?.value, '5114');
    assert.equal(work.coverImage, 'https://img.test/fma-large.jpg');
    assert.deepEqual(work.alternativeTitles, ['Fullmetal Alchemist: Brotherhood', '鋼の錬金術師 FULLMETAL ALCHEMIST', 'FMAB']);
    assert.equal(work.anime?.episodes, 64);
    assert.equal(work.anime?.year, 2009);
    assert.equal(work.score, 9.1);
    assert.deepEqual(work.genres, ['Action', 'Adventure']);
    assert.equal(work.origin, undefined);
});

test('maps manga, manhwa, manhua and unrecognized formats without inventing origin', () => {
    const manga = mapMyAnimeListWork(mangaFixture, 'manga');
    const manhwa = mapMyAnimeListWork({ id: 3, title: 'Some Webtoon', media_type: 'manhwa' }, 'manga');
    const manhua = mapMyAnimeListWork({ id: 4, title: 'Some Comic', media_type: 'manhua' }, 'manga');
    const futureFormat = mapMyAnimeListWork({ id: 5, title: 'Future', media_type: 'future_format' }, 'manga');

    assert.equal(manga?.type, 'MANGA');
    assert.equal(manga?.format, 'MANGA');
    assert.equal(manga?.manga?.chapters, 0);
    assert.equal(manga?.manga?.volumes, 0);
    assert.deepEqual(manga?.manga?.authors, ['Kentaro Miura']);
    assert.deepEqual(manga?.manga?.illustrators, ['Kentaro Miura']);
    assert.equal(manhwa?.format, 'MANHWA');
    assert.equal(manhwa?.origin, undefined);
    assert.equal(manhua?.format, 'MANHUA');
    assert.equal(futureFormat?.format, 'FUTURE_FORMAT');
});

test('searches both media types, preserves MAL IDs and paginates by offset', async () => {
    const calls: Array<{ path: string; params: Record<string, string | number> }> = [];
    const provider = createMyAnimeListProvider(mockClient((path, params) => {
        calls.push({ path, params });
        return {
            data: [{ node: path === 'manga' ? mangaFixture : animeFixture }],
            paging: { next: 'https://api.myanimelist.net/v2/anime?offset=20' }
        };
    }));

    const anime = await provider.search({ query: 'fullmetal', type: 'ANIME', page: 3, perPage: 20 });
    const manga = await provider.search({ query: 'berserk', type: 'MANGA' });
    assert.equal(calls[0]?.path, 'anime');
    assert.equal(calls[0]?.params.offset, 40);
    assert.equal(calls[0]?.params.limit, 20);
    assert.equal(anime.works[0]?.externalIds[0]?.value, '5114');
    assert.equal(anime.hasNextPage, true);
    assert.equal(manga.works[0]?.type, 'MANGA');
    assert.equal(calls[1]?.path, 'manga');
});

test('applies format and genre filters locally and reports no native result when query is empty', async () => {
    let requests = 0;
    const provider = createMyAnimeListProvider(mockClient(() => {
        requests += 1;
        return { data: [{ node: animeFixture }] };
    }));
    const filtered = await provider.search({ query: 'alchemy', type: 'ANIME', format: 'MOVIE', genres: ['Romance'] });
    const empty = await provider.search({ type: 'MANGA' });
    assert.equal(filtered.works.length, 0);
    assert.equal(empty.works.length, 0);
    assert.equal(requests, 1);
});

test('a locally filtered empty page retains the upstream continuation state', async () => {
    const provider = createMyAnimeListProvider(mockClient(() => ({
        data: [{ node: animeFixture }],
        paging: { next: 'https://api.myanimelist.net/v2/anime?offset=1' }
    })));
    const result = await provider.search({ query: 'alchemy', type: 'ANIME', format: 'MOVIE', perPage: 1 });
    assert.equal(result.works.length, 0);
    assert.equal(result.hasNextPage, true);
    assert.equal(result.total, undefined);
});

test('loads details and maps explicit cross-format relation direction and type', async () => {
    const provider = createMyAnimeListProvider(mockClient((path) => {
        if (path === 'anime/1') return {
            ...animeFixture,
            id: 1,
            related_manga: [{ relation_type: 'Adaptation', node: { ...mangaFixture, id: 2 } }],
            related_anime: [{ relation_type: 'Sequel', node: { ...animeFixture, id: 3, title: 'Next season' } }]
        };
        return mangaFixture;
    }));
    const details = await provider.getDetails({ provider: 'myanimelist', contentType: 'ANIME', value: '1' });
    const relations = await provider.getRelations!({ provider: 'myanimelist', contentType: 'ANIME', value: '1' });
    const mangaDetails = await provider.getDetails({ provider: 'myanimelist', contentType: 'MANGA', value: '30002' });

    assert.equal(details?.anime?.episodes, 64);
    assert.equal(mangaDetails?.manga?.volumes, 0);
    assert.deepEqual(relations.map(({ relationType, work }) => [relationType, work.type]), [
        ['SEQUEL', 'ANIME'],
        ['ADAPTATION', 'MANGA']
    ]);
    assert.equal(await provider.getDetails({ provider: 'anilist', contentType: 'ANIME', value: '1' }), null);
});

test('maps MAL-provided recommendations separately from narrative relations', async () => {
    const provider = createMyAnimeListProvider(mockClient(() => ({
        recommendations: [{ node: { ...mangaFixture, id: 9 }, num_recommendations: 17 }]
    })));
    const recommendations = await provider.getRecommendations!({ provider: 'myanimelist', contentType: 'MANGA', value: '8' });
    assert.equal(recommendations[0]?.type, 'MANGA');
    assert.equal(recommendations[0]?.votes, 17);
});

test('popular, upcoming and seasonal use distinct MAL endpoints; trending is unavailable', async () => {
    const calls: Array<{ path: string; params: Record<string, string | number> }> = [];
    const provider = createMyAnimeListProvider(mockClient((path, params) => {
        calls.push({ path, params });
        return { data: [{ node: animeFixture }] };
    }));
    await provider.getPopular!('ANIME', 2);
    await provider.getPopular!('MANGA');
    await provider.getUpcoming!('ANIME');
    await provider.getSeasonal!('ANIME');
    assert.equal(calls[0]?.path, 'anime/ranking');
    assert.equal(calls[0]?.params.ranking_type, 'bypopularity');
    assert.equal(calls[0]?.params.offset, 24);
    assert.equal(calls[1]?.path, 'manga/ranking');
    assert.equal(calls[2]?.params.ranking_type, 'upcoming');
    assert.match(calls[3]?.path || '', /^anime\/season\/\d{4}\/(winter|spring|summer|fall)$/);
    assert.equal(provider.capabilities.has('seasonal'), true);
    assert.equal(provider.capabilities.has('trending'), false);
});

test('HTTP client sends server Client ID, timeout, pagination params and cancellation signal', async () => {
    let requestUrl = '';
    let requestConfig: AxiosRequestConfig | undefined;
    const abortController = new AbortController();
    const client = createMyAnimeListClient({
        clientId: 'test-client-id',
        timeoutMs: 1234,
        transport: async (url, config) => {
            requestUrl = url;
            requestConfig = config;
            return { data: { data: [] }, status: 200, statusText: 'OK', headers: {}, config } as unknown as AxiosResponse<unknown>;
        }
    });
    await client.get('/anime', { q: 'sample', offset: 24 }, abortController.signal);
    assert.equal(requestUrl, 'https://api.myanimelist.net/v2/anime');
    assert.equal(requestConfig?.timeout, 1234);
    assert.equal(requestConfig?.signal, abortController.signal);
    assert.equal(requestConfig?.headers && (requestConfig.headers as Record<string, string>)['X-MAL-CLIENT-ID'], 'test-client-id');
});

test('HTTP client reports missing credentials, upstream status, rate limits and timeout distinctly', async () => {
    await assert.rejects(createMyAnimeListClient({ clientId: '' }).get('anime'), (error: unknown) =>
        error instanceof MyAnimeListApiError && error.statusCode === 503
    );

    const rateLimit = new (axios.AxiosError)('too many requests', 'ERR_BAD_REQUEST', undefined, undefined, {
        data: {}, status: 429, statusText: 'Too Many Requests', headers: { 'retry-after': '30' }, config: {} as any
    });
    const rateLimitedClient = createMyAnimeListClient({ clientId: 'test', transport: async () => { throw rateLimit; } });
    await assert.rejects(rateLimitedClient.get('anime'), (error: unknown) =>
        error instanceof MyAnimeListApiError && error.statusCode === 429 && error.retryAfter === '30'
    );

    const timeout = new (axios.AxiosError)('timeout', 'ECONNABORTED');
    const timeoutClient = createMyAnimeListClient({ clientId: 'test', transport: async () => { throw timeout; } });
    await assert.rejects(timeoutClient.get('anime'), (error: unknown) =>
        error instanceof MyAnimeListApiError && error.statusCode === 504
    );
});
