import assert from 'node:assert/strict';
import test from 'node:test';
import { validateReviewIdentity, validateReviewInput } from '../src/services/workReviewService';

const identity = { provider: 'anilist', contentType: 'MANGA' as const, value: '1001' };

test('review content accepts plain text with newlines and enforces code-point length', () => {
    assert.deepEqual(validateReviewInput({ body: '  First line\nSecond line  ', containsSpoilers: true }), {
        body: 'First line\nSecond line', containsSpoilers: true
    });
    assert.equal(Array.from(validateReviewInput({ body: '😀'.repeat(5000), containsSpoilers: false }).body).length, 5000);
    for (const value of [null, {}, { body: '  ', containsSpoilers: false }, { body: 'a'.repeat(5001), containsSpoilers: false }, { body: 'ok', containsSpoilers: 'false' }, { body: 'ok', containsSpoilers: false, userId: 'other' }]) {
        assert.throws(() => validateReviewInput(value));
    }
});

test('review identity must match exact provider namespace and supported content type', () => {
    assert.doesNotThrow(() => validateReviewIdentity(identity, 'anilist', new Set(['ANIME', 'MANGA'])));
    assert.throws(() => validateReviewIdentity({ ...identity, provider: 'myanimelist' }, 'anilist', new Set(['ANIME', 'MANGA'])), /fuente/);
    assert.throws(() => validateReviewIdentity({ ...identity, contentType: 'UNKNOWN' as 'MANGA' }, 'anilist', new Set(['ANIME', 'MANGA'])), /tipo/);
    assert.throws(() => validateReviewIdentity({ ...identity, value: ' 1001' }, 'anilist', new Set(['ANIME', 'MANGA'])), /identificador/);
});
