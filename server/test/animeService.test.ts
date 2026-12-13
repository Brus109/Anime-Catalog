import assert from 'node:assert/strict';
import test from 'node:test';
import {
    UpstreamApiError,
    mapAniListDetailResponse,
    mapAniListListResponse,
    mapAniListRecommendationsResponse,
    mapAniListRelationsResponse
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
