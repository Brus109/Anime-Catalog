import assert from 'node:assert/strict';
import test from 'node:test';
import {
    UpstreamApiError,
    POPULAR_FALLBACK,
    SEASON_FALLBACK,
    UPCOMING_FALLBACK,
    mapAniListDetailResponse,
    mapAnimeDetailResponse,
    mapAnimeListResponse,
    mapAnimeRecommendationsResponse,
    getCanonicalAnimeId
} from '../src/services/jikanService';

test('maps list responses to the client anime shape', () => {
    const result = mapAnimeListResponse({
        data: [
            {
                mal_id: 5114,
                title: 'Fullmetal Alchemist: Brotherhood',
                images: { jpg: { image_url: 'poster.jpg' } }
            }
        ]
    });

    assert.deepEqual(result, [
        { id: 5114, title: 'Fullmetal Alchemist: Brotherhood', image: 'poster.jpg' }
    ]);
});

test('uses Jikan large or WebP covers when the default JPG URL is absent', () => {
    const result = mapAnimeListResponse({
        data: [
            {
                mal_id: 1,
                title: 'Large cover',
                images: { jpg: { large_image_url: 'large.jpg' } }
            },
            {
                mal_id: 2,
                title: 'WebP cover',
                images: { webp: { image_url: 'cover.webp' } }
            }
        ]
    });

    assert.equal(result[0]?.image, 'large.jpg');
    assert.equal(result[1]?.image, 'cover.webp');
});

test('every home fallback anime has a usable cover URL', () => {
    const homeLists = [POPULAR_FALLBACK, SEASON_FALLBACK, UPCOMING_FALLBACK];

    for (const animeList of homeLists) {
        for (const anime of animeList) {
            assert.match(anime.image, /^https:\/\//, `${anime.title} should have an HTTPS cover`);
        }
    }
});

test('redirects legacy fallback IDs to their current MAL IDs', () => {
    assert.equal(getCanonicalAnimeId('54744'), '57334');
    assert.equal(getCanonicalAnimeId('5114'), '5114');
});

test('maps detail responses and supplies safe defaults', () => {
    const result = mapAnimeDetailResponse({
        data: {
            mal_id: 5114,
            title: 'Fullmetal Alchemist: Brotherhood',
            title_english: null,
            images: { jpg: { image_url: 'poster.jpg' } },
            synopsis: null,
            episodes: 64,
            score: 9.1,
            genres: [{ name: 'Action' }],
            status: 'Finished Airing',
            rating: null,
            season: 'spring',
            year: 2009,
            studios: [{ name: 'Bones' }]
        }
    });

    assert.equal(result.id, 5114);
    assert.equal(result.image, 'poster.jpg');
    assert.equal(result.synopsis, 'No synopsis available.');
    assert.deepEqual(result.genres, ['Action']);
    assert.deepEqual(result.studios, ['Bones']);
});

test('maps Jikan recommendations and ignores incomplete entries', () => {
    const result = mapAnimeRecommendationsResponse({
        data: [
            {
                entry: {
                    mal_id: 11061,
                    title: 'Hunter x Hunter (2011)',
                    images: { jpg: { image_url: 'hunter.jpg' } }
                },
                votes: 3680
            },
            { entry: null, votes: 10 }
        ]
    });

    assert.deepEqual(result, [
        {
            id: 11061,
            title: 'Hunter x Hunter (2011)',
            image: 'hunter.jpg',
            votes: 3680,
            fallback: false
        }
    ]);
});

test('maps AniList detail fallback including its cover and metadata', () => {
    const result = mapAniListDetailResponse({
        data: {
            Media: {
                idMal: 54744,
                title: {
                    romaji: 'Dandadan',
                    english: 'Dan Da Dan',
                    native: 'ダンダダン'
                },
                coverImage: { large: 'https://anilist.example/dandadan.jpg' },
                description: '<p>A supernatural adventure.</p>',
                episodes: 12,
                averageScore: 86,
                genres: ['Action', 'Comedy'],
                status: 'FINISHED',
                season: 'FALL',
                startDate: { year: 2024 },
                studios: { nodes: [{ name: 'Science SARU' }] }
            }
        }
    });

    assert.equal(result.id, 54744);
    assert.equal(result.image, 'https://anilist.example/dandadan.jpg');
    assert.equal(result.synopsis, 'A supernatural adventure.');
    assert.equal(result.score, 8.6);
    assert.deepEqual(result.studios, ['Science SARU']);
});

test('rejects malformed upstream list responses', () => {
    assert.throws(
        () => mapAnimeListResponse({ data: {} }),
        (error: unknown) => error instanceof UpstreamApiError && error.statusCode === 502
    );
});
