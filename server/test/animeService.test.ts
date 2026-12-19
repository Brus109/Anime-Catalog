import assert from 'node:assert/strict';
import test from 'node:test';
import {
    UpstreamApiError,
    mapAniListDetailResponse,
    mapAniListListResponse,
    mapAniListRecommendationsResponse,
    mapAniListRelationsResponse,
    mapAniListWorkRelationsResponse,
    mapAniListWork,
    aniListPresentationFormat,
    buildAniListSearchRequest
} from '../src/services/animeService';

test('maps AniList list responses to the client anime shape', () => {
    const result = mapAniListListResponse({
        Page: {
            media: [{
                id: 21827,
                idMal: 5114,
                title: { romaji: 'Hagane no Renkinjutsushi', english: 'Fullmetal Alchemist: Brotherhood' },
                coverImage: { large: 'https://anilist.example/fma.jpg' }
            }]
        }
    });

    assert.deepEqual(result, [{
        id: 21827,
        title: 'Fullmetal Alchemist: Brotherhood',
        image: 'https://anilist.example/fma.jpg'
    }]);
});

test('maps optional episode duration without inventing it when AniList omits the field', () => {
    const withDuration = mapAniListDetailResponse({ Media: {
        id: 101, title: { romaji: 'Fixture' }, coverImage: {}, description: '', duration: 24
    } });
    const withoutDuration = mapAniListDetailResponse({ Media: {
        id: 102, title: { romaji: 'Unknown duration' }, coverImage: {}, description: ''
    } });

    assert.equal(withDuration.duration, 24);
    assert.equal('duration' in withoutDuration, false);
});

test('uses the AniList ID when a title has no MAL ID', () => {
    const result = mapAniListListResponse({
        Page: {
            media: [{
                id: 999,
                idMal: null,
                title: { romaji: 'Anime without MAL ID' },
                coverImage: { medium: 'https://anilist.example/anime.jpg' }
            }]
        }
    });

    assert.deepEqual(result[0], {
        id: 999,
        title: 'Anime without MAL ID',
        image: 'https://anilist.example/anime.jpg'
    });
});

test('maps AniList detail metadata and strips HTML from the synopsis', () => {
    const result = mapAniListDetailResponse({
        Media: {
            id: 21827,
            idMal: 5114,
            title: { romaji: 'Fullmetal Alchemist: Brotherhood', english: null },
            coverImage: { large: 'https://anilist.example/fma.jpg' },
            description: '<p>A supernatural adventure.</p>',
            episodes: 64,
            averageScore: 91,
            genres: ['Action', 'Adventure'],
            status: 'FINISHED',
            season: 'SPRING',
            startDate: { year: 2009 },
            studios: { nodes: [{ name: 'Bones' }] }
        }
    });

    assert.equal(result.id, 21827);
    assert.equal(result.image, 'https://anilist.example/fma.jpg');
    assert.equal(result.synopsis, 'A supernatural adventure.');
    assert.equal(result.score, 9.1);
    assert.deepEqual(result.genres, ['Action', 'Adventure']);
    assert.deepEqual(result.studios, ['Bones']);
});

test('maps AniList recommendations and ignores incomplete entries', () => {
    const result = mapAniListRecommendationsResponse({
        Media: {
            recommendations: {
                nodes: [
                    {
                        rating: 24,
                        mediaRecommendation: {
                            id: 20665,
                            idMal: 11061,
                            title: { romaji: 'Hunter x Hunter (2011)' },
                            coverImage: { large: 'https://anilist.example/hxh.jpg' }
                        }
                    },
                    { rating: 4, mediaRecommendation: null }
                ]
            }
        }
    });

    assert.deepEqual(result, [{
        id: 20665,
        title: 'Hunter x Hunter (2011)',
        image: 'https://anilist.example/hxh.jpg',
        votes: 24,
        fallback: false
    }]);
});

test('rejects malformed AniList list responses', () => {
    assert.throws(
        () => mapAniListListResponse({ Page: {} }),
        (error: unknown) => error instanceof UpstreamApiError && error.statusCode === 502
    );
});

test('maps only anime relations and keeps their relation type', () => {
    const result = mapAniListRelationsResponse({
        Media: {
            relations: {
                edges: [
                    {
                        relationType: 'SEQUEL',
                        node: {
                            id: 142838,
                            type: 'ANIME',
                            format: 'TV',
                            title: { english: 'SPY x FAMILY Cour 2' },
                            coverImage: { large: 'https://anilist.example/spy.jpg' }
                        }
                    },
                    {
                        relationType: 'ADAPTATION',
                        node: {
                            id: 108556,
                            type: 'MANGA',
                            format: 'MANGA',
                            title: { romaji: 'SPY x FAMILY' },
                            coverImage: { large: 'https://anilist.example/manga.jpg' }
                        }
                    }
                ]
            }
        }
    });

    assert.deepEqual(result, [{
        id: 142838,
        title: 'SPY x FAMILY Cour 2',
        image: 'https://anilist.example/spy.jpg',
        relationType: 'SEQUEL',
        format: 'TV'
    }]);
});

test('maps cross-format relation edges with scoped AniList IDs and keeps covers optional', () => {
    const relations = mapAniListWorkRelationsResponse({
        Media: { relations: { edges: [{
            relationType: 'SOURCE',
            node: { id: 108556, type: 'MANGA', format: 'MANGA', title: { romaji: 'SPY x FAMILY' }, coverImage: null }
        }, {
            relationType: 'SEQUEL',
            node: { id: 142838, type: 'ANIME', format: 'TV', title: { english: 'SPY x FAMILY Cour 2' }, coverImage: { large: 'https://anilist.example/spy.jpg' } }
        }] } }
    });

    assert.deepEqual(relations.map(({ relationType, work }) => ({
        relationType,
        type: work.type,
        externalId: work.externalIds[0],
        title: work.title,
        coverImage: work.coverImage
    })), [{
        relationType: 'SOURCE',
        type: 'MANGA',
        externalId: { provider: 'anilist', contentType: 'MANGA', value: '108556' },
        title: 'SPY x FAMILY',
        coverImage: null
    }, {
        relationType: 'SEQUEL',
        type: 'ANIME',
        externalId: { provider: 'anilist', contentType: 'ANIME', value: '142838' },
        title: 'SPY x FAMILY Cour 2',
        coverImage: 'https://anilist.example/spy.jpg'
    }]);
});

test('classifies AniList reading formats locally from explicit country while preserving source format', () => {
    const korea = mapAniListWork({ id: 10, type: 'MANGA', format: 'MANGA', countryOfOrigin: 'KR', title: { native: '작품' } });
    const china = mapAniListWork({ id: 11, type: 'MANGA', format: 'MANGA', countryOfOrigin: 'CN', title: { romaji: 'Work' } });
    const japan = mapAniListWork({ id: 12, type: 'MANGA', format: 'MANGA', countryOfOrigin: 'JP', title: { romaji: 'Work' } });
    const unknownOrigin = mapAniListWork({ id: 13, type: 'MANGA', format: 'MANGA', title: { romaji: 'Unknown origin' } });
    const novel = mapAniListWork({ id: 14, type: 'MANGA', format: 'NOVEL', countryOfOrigin: 'KR', title: { romaji: 'Novel' } });

    assert.equal(korea.format, 'MANGA');
    assert.equal(korea.origin?.countryCode, 'KR');
    assert.equal(aniListPresentationFormat(korea.format, korea.origin?.countryCode), 'MANHWA');
    assert.equal(aniListPresentationFormat(china.format, china.origin?.countryCode), 'MANHUA');
    assert.equal(aniListPresentationFormat(japan.format, japan.origin?.countryCode), 'MANGA');
    assert.equal(unknownOrigin.origin, undefined);
    assert.equal(aniListPresentationFormat(unknownOrigin.format, undefined), 'MANGA');
    assert.equal(aniListPresentationFormat(novel.format, novel.origin?.countryCode), 'NOVEL');
});

test('maps optional reading details, staff roles, dates, banner, tags, and external identity', () => {
    const work = mapAniListWork({
        id: 99, idMal: 123, type: 'MANGA', format: 'ONE_SHOT', countryOfOrigin: 'JP',
        title: { romaji: 'Short story', english: 'Short Story', native: '短編' }, synonyms: ['Alias'],
        coverImage: { large: 'cover.jpg' }, bannerImage: 'banner.jpg', description: '<b>Story</b>',
        genres: ['Drama'], tags: [{ name: 'Coming of Age' }], status: 'FINISHED', averageScore: 82,
        popularity: 340, chapters: 1, volumes: 1, startDate: { year: 2020, month: 5 }, endDate: null,
        staff: { edges: [
            { role: 'Story', node: { name: { full: 'Writer' } } },
            { role: 'Art', node: { name: { full: 'Artist' } } },
            { role: 'Editor', node: { name: { full: 'Editor' } } }
        ] }
    });
    assert.deepEqual(work.externalIds, [{ provider: 'anilist', contentType: 'MANGA', value: '99' }]);
    assert.equal(work.bannerImage, 'banner.jpg');
    assert.equal(work.synopsis, 'Story');
    assert.deepEqual(work.tags, ['Coming of Age']);
    assert.deepEqual(work.manga, {
        chapters: 1, volumes: 1, authors: ['Writer'], illustrators: ['Artist'],
        publishingStart: '2020-05', publishingEnd: null
    });
    assert.equal(work.score, 8.2);
    assert.equal(work.popularity, 340);
    assert.equal(work.origin?.countryCode, 'JP');
});

test('maps optional anime duration in the shared work contract', () => {
    const withDuration = mapAniListWork({ id: 201, type: 'ANIME', duration: 23, title: { romaji: 'Fixture' } });
    const withoutDuration = mapAniListWork({ id: 202, type: 'ANIME', title: { romaji: 'Unknown duration' } });

    assert.equal(withDuration.anime?.durationMinutes, 23);
    assert.equal('durationMinutes' in (withoutDuration.anime || {}), false);
});

test('builds AniList-native manga origin, format, genre, state, and pagination filters without requests', () => {
    const manhwa = buildAniListSearchRequest({
        type: 'MANGA', query: '', format: 'MANHWA', genres: ['Action'], status: 'RELEASING', page: 3, perPage: 18
    });
    assert.deepEqual(manhwa.variables, {
        page: 3, perPage: 18, type: 'MANGA', genres: ['Action'], status: 'RELEASING',
        format: 'MANGA', country: 'KR', sort: ['POPULARITY_DESC']
    });
    assert.match(manhwa.query, /countryOfOrigin:\s*\$country/);
    assert.match(manhwa.query, /genre_in:\s*\$genres/);
    assert.match(manhwa.query, /status:\s*\$status/);

    const novel = buildAniListSearchRequest({ type: 'MANGA', format: 'NOVEL', page: 1, perPage: 24 });
    assert.deepEqual(novel.variables, { page: 1, perPage: 24, type: 'MANGA', format: 'NOVEL', sort: ['POPULARITY_DESC'] });
});
