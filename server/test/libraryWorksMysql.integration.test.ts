import assert from 'node:assert/strict';
import test from 'node:test';
import dotenv from 'dotenv';
import { createPool, RowDataPacket } from 'mysql2/promise';
import { randomUUID } from 'crypto';
import path from 'path';
import {
    externalTypeForeignKeyMigrationApplied,
    libraryFavoritesMigrationApplied,
    libraryPersonalScoreMigrationApplied,
    libraryProgressMigrationApplied,
    libraryWorkIdentityMigrationApplied
} from '../src/db/migrate';
import { inspectLibraryWorkSchema } from '../src/db/libraryWorkSchema';
import { getIsolatedMysqlTestConfig } from '../src/db/isolatedMysqlTestConfig';
import { createLegacyLibraryService } from '../src/services/libraryService';
import { LibraryWorkPool, createLibraryWorkService, resolveWorkIdentity } from '../src/services/libraryWorkService';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
const testDatabase = process.env.MYSQL_TEST_DATABASE;

function numericFixtureId() {
    return String(2_100_000_000 + (Number.parseInt(randomUUID().slice(0, 8), 16) % 2_000_000_000));
}

async function awaitConcurrentResults<T>(operations: Promise<T>[]): Promise<T[]> {
    const results = await Promise.allSettled(operations);
    const values: T[] = [];
    for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
        values.push(result.value);
    }
    return values;
}

test('MySQL library identity writes are concurrent-safe, isolated per user, and preserve unresolved legacy rows', {
    skip: !testDatabase ? 'Set MYSQL_TEST_DATABASE to the isolated anime_catalog_test database.' : false
}, async () => {
    const config = getIsolatedMysqlTestConfig(process.env);
    assert.ok(config, 'MYSQL_TEST_DATABASE must select an isolated test database.');
    const pool = createPool({ ...config, connectionLimit: 4 });
    const supportedTypes = new Set(['ANIME', 'MANGA'] as const);
    const service = createLibraryWorkService(pool as unknown as LibraryWorkPool, {
        providerId: 'test-anilist-fixture', supportedTypes, legacyAnimeProviderId: 'test-anilist-fixture'
    });
    const legacyService = createLegacyLibraryService(pool, {
        id: 'test-anilist-fixture', supportedTypes
    });
    const users = [randomUUID(), randomUUID(), randomUUID()];
    const animeExternalId = numericFixtureId();
    const runMarker = `TEST_${randomUUID().replace(/-/g, '')}`;
    const animeFormat = `${runMarker}_ANIME`;
    const alternateFormat = `${runMarker}_ALT`;
    const mangaFormat = `${runMarker}_MANGA`;
    const workIds = new Set<string>();

    try {
        const [migrationRows] = await pool.query<(RowDataPacket & { id: string })[]>(
            'SELECT id FROM schema_migrations WHERE id IN (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                '001_create_works.sql', '002_create_work_external_ids.sql', '003_add_work_id_to_library.sql',
                '004_create_library_backfill_runs.sql', '005_create_library_backfill_entries.sql',
                '006_add_work_type_reference_key.sql', '007_enforce_external_content_type.sql',
                '008_library_work_identity.sql', '009_add_library_favorites.sql', '010_add_library_progress.sql', '011_add_library_personal_score.sql'
            ]
        );
        assert.equal(migrationRows.length, 11, 'All library migrations 001-011 must already be applied.');
        const schemaConnection = await pool.getConnection();
        try {
            assert.equal(await externalTypeForeignKeyMigrationApplied(schemaConnection), true,
                'The composite work/content type foreign key must be present before library identity tests.');
            const librarySchema = await inspectLibraryWorkSchema(schemaConnection);
            assert.equal(librarySchema.valid, await libraryWorkIdentityMigrationApplied(schemaConnection),
                'Migration recovery and library schema diagnostics must agree.');
            assert.equal(librarySchema.valid, true,
                `The unified library schema is incompatible: ${librarySchema.problems.join('; ') || 'unknown metadata mismatch'}.`);
            assert.equal(await libraryFavoritesMigrationApplied(schemaConnection), true,
                'The independent favorite flag from migration 009 must be present before library integration tests.');
            assert.equal(await libraryProgressMigrationApplied(schemaConnection), true,
                'Personal progress columns and their identity constraint from migration 010 must be present.');
            assert.equal(await libraryPersonalScoreMigrationApplied(schemaConnection), true,
                'Personal score and its 1-10 integrity constraint from migration 011 must be present.');
        } finally {
            schemaConnection.release();
        }

        await pool.execute(
            'INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)',
            [users[0]!, `${users[0]}@work-test.invalid`, 'fixture', users[1]!, `${users[1]}@work-test.invalid`, 'fixture', users[2]!, `${users[2]}@work-test.invalid`, 'fixture']
        );

        const externalId = { provider: 'test-anilist-fixture', contentType: 'ANIME' as const, value: animeExternalId };
        const initialConcurrentResults = await awaitConcurrentResults([
            service.add(users[0]!, { externalId, format: animeFormat, title: 'Concurrent fixture', image: 'https://fixture.invalid/a.jpg', status: 'watching' }),
            service.add(users[1]!, { externalId, format: animeFormat, title: 'Concurrent fixture', image: 'https://fixture.invalid/a.jpg', status: 'want_to_watch' })
        ]);
        const first = initialConcurrentResults[0]!;
        const second = initialConcurrentResults[1]!;
        workIds.add(first.workId!);
        workIds.add(second.workId!);
        assert.equal(first.workId, second.workId, 'Concurrent resolutions of one provider key must reuse one work.');

        const updated = await service.add(users[0]!, {
            externalId, format: animeFormat, title: 'Updated snapshot', image: 'https://fixture.invalid/b.jpg', status: 'watched'
        });
        assert.equal(updated.id, first.id, 'A repeated save must update the same user entry, not duplicate it.');
        assert.equal(updated.workId, first.workId);
        assert.equal(updated.status, 'watched');

        const sameUserConcurrent = await awaitConcurrentResults([
            service.add(users[0]!, { externalId, format: animeFormat, title: 'Concurrent update A', image: 'https://fixture.invalid/c.jpg', status: 'watching' }),
            service.add(users[0]!, { externalId, format: animeFormat, title: 'Concurrent update B', image: 'https://fixture.invalid/d.jpg', status: 'dropped' })
        ]);
        assert.equal(sameUserConcurrent[0]!.id, sameUserConcurrent[1]!.id,
            'Concurrent saves for one owner must converge on a single legacy library entry.');
        assert.ok(sameUserConcurrent.every(entry => entry.workId === first.workId),
            'Concurrent saves must preserve the already-resolved work identity.');

        const alternateProviderConnection = await pool.getConnection();
        try {
            await alternateProviderConnection.beginTransaction();
            const alternateProviderWork = await resolveWorkIdentity(alternateProviderConnection,
                { provider: 'test-alt-provider', contentType: 'ANIME', value: animeExternalId }, alternateFormat);
            const mangaWork = await resolveWorkIdentity(alternateProviderConnection,
                { provider: 'test-anilist-fixture', contentType: 'MANGA', value: animeExternalId }, mangaFormat);
            await alternateProviderConnection.commit();
            workIds.add(alternateProviderWork);
            workIds.add(mangaWork);
            assert.notEqual(alternateProviderWork, first.workId,
                'Equal numeric IDs from different providers must remain distinct identities.');
            assert.notEqual(mangaWork, first.workId,
                'A manga identity must remain separate from an anime identity with the same provider ID.');
        const alternateAnimeService = createLibraryWorkService(pool as unknown as LibraryWorkPool, {
            providerId: 'test-alt-provider', supportedTypes, legacyAnimeProviderId: 'test-alt-provider'
        });
        await assert.rejects(alternateAnimeService.add(users[0]!, {
            externalId: { provider: 'test-alt-provider', contentType: 'ANIME', value: animeExternalId },
            title: 'Same number from another provider', image: 'https://fixture.invalid/other-provider.jpg',
            status: 'watching', format: alternateFormat
        }), (error: unknown) => typeof error === 'object' && error !== null
            && 'code' in error && error.code === 'LEGACY_IDENTITY_COLLISION');
        const [noIncorrectLink] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
            'SELECT COUNT(*) AS count FROM library_entries WHERE user_id = ? AND work_id = ?', [users[0]!, alternateProviderWork]
        );
        assert.equal(Number(noIncorrectLink[0]?.count), 0,
            'Equal numeric IDs from different providers must not attach to the existing legacy projection.');
        } catch (error) {
            await alternateProviderConnection.rollback();
            throw error;
        } finally {
            alternateProviderConnection.release();
        }

        const legacyAnimeId = numericFixtureId();
        await pool.execute(
            'INSERT INTO library_entries (user_id, anime_id, title, image_url, status) VALUES (?, ?, ?, ?, ?)',
            [users[2]!, legacyAnimeId, 'Unresolved historical title', 'legacy-image', 'dropped']
        );
        await assert.rejects(service.add(users[2]!, {
            externalId: { provider: 'test-anilist-fixture', contentType: 'ANIME', value: legacyAnimeId },
            title: 'Must not replace legacy provenance', image: 'https://fixture.invalid/x.jpg', status: 'watching'
        }), (error: unknown) => typeof error === 'object' && error !== null
            && 'code' in error && error.code === 'LEGACY_IDENTITY_UNRESOLVED');

        const [legacyRows] = await pool.execute<(RowDataPacket & {
            work_id: string | number | null; title: string; status: string
        })[]>(
            'SELECT work_id, title, status FROM library_entries WHERE user_id = ? AND anime_id = ?',
            [users[2]!, legacyAnimeId]
        );
        assert.deepEqual(legacyRows.map(row => [row.work_id, row.title, row.status]), [[null, 'Unresolved historical title', 'dropped']],
            'A colliding legacy anime_id must remain visible and unchanged until provenance is verified.');

        const [sameIdentityRows] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
            'SELECT COUNT(*) AS count FROM work_external_ids WHERE provider = ? AND content_type = ? AND external_id = ?',
            [externalId.provider, externalId.contentType, externalId.value]
        );
        assert.equal(Number(sameIdentityRows[0]?.count), 1, 'Repeated and concurrent requests must not create duplicate external IDs.');
        const [ownerRows] = await pool.execute<(RowDataPacket & { user_id: string; work_id: string | number })[]>(
            'SELECT user_id, work_id FROM library_entries WHERE user_id IN (?, ?) AND anime_id = ? ORDER BY user_id',
            [users[0]!, users[1]!, Number(animeExternalId)]
        );
        assert.equal(ownerRows.length, 2);
        assert.ok(ownerRows.every(row => String(row.work_id) === first.workId),
            'Both entries must reference the shared identity while remaining owned by their respective users.');

        const [fixtureWorks] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
            'SELECT COUNT(*) AS count FROM works WHERE format IN (?, ?, ?)',
            [animeFormat, alternateFormat, mangaFormat]
        );
        assert.equal(Number(fixtureWorks[0]?.count), 3,
            'Concurrent resolution must leave no provisional or orphan work rows.');
        const [sameUserEntryCount] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
            'SELECT COUNT(*) AS count FROM library_entries WHERE user_id = ? AND anime_id = ?',
            [users[0]!, Number(animeExternalId)]
        );
        assert.equal(Number(sameUserEntryCount[0]?.count), 1,
            'Repeated concurrent requests by one user must not duplicate their library entry.');

        const crossApiAnimeId = numericFixtureId();
        const [legacyCreated, unifiedCreated] = await Promise.all([
            legacyService.addToLibrary(users[1]!, {
                animeId: Number(crossApiAnimeId), title: 'Created through legacy API',
                image: 'https://fixture.invalid/legacy.jpg', status: 'watching'
            }),
            service.add(users[1]!, {
                externalId: { provider: 'test-anilist-fixture', contentType: 'ANIME', value: crossApiAnimeId },
                title: 'Created through unified API', image: 'https://fixture.invalid/unified.jpg', status: 'watched', format: animeFormat
            })
        ]);
        assert.ok(legacyCreated, 'The legacy adapter should return its existing response shape.');
        workIds.add(unifiedCreated.workId!);
        assert.equal(legacyCreated?.id, Number(unifiedCreated.id),
            'Concurrent requests through both APIs must converge on the same projected personal entry.');
        assert.equal(unifiedCreated.animeId, Number(crossApiAnimeId));
        const legacyRead = await legacyService.listLibrary(users[1]!);
        assert.ok(legacyRead.some(entry => entry.id === Number(unifiedCreated.id)),
            'The legacy list reads a unified anime entry when its verified provider ID has a legacy projection.');
        const [favorite, statusFromLegacy] = await Promise.all([
            service.setFavorite(users[1]!, unifiedCreated.id, true),
            legacyService.updateLibraryStatus(users[1]!, Number(crossApiAnimeId), 'dropped')
        ]);
        assert.equal(statusFromLegacy?.status, 'dropped');
        const afterLegacyStatus = await service.get(users[1]!, unifiedCreated.id);
        assert.equal(afterLegacyStatus?.favorite, true,
            'A legacy status update must not reset the independent unified favorite flag.');
        assert.equal(afterLegacyStatus?.status, 'dropped');
        assert.equal(favorite?.favorite, true);
        const crossDeletes = await Promise.all([
            legacyService.removeFromLibrary(users[1]!, Number(crossApiAnimeId)),
            service.remove(users[1]!, unifiedCreated.id)
        ]);
        assert.deepEqual(crossDeletes.sort(), [false, true],
            'Concurrent deletes through both APIs remove the personal row exactly once.');
        assert.equal(await service.get(users[1]!, unifiedCreated.id), null,
            'Deletion through the legacy API is immediately visible through the unified API.');
        const [crossApiWorkStillExists] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
            'SELECT COUNT(*) AS count FROM works WHERE id = ?', [unifiedCreated.workId]
        );
        assert.equal(Number(crossApiWorkStillExists[0]?.count), 1,
            'Deleting through either API must preserve global work identity.');
        workIds.add(unifiedCreated.workId!);

        const mangaEntry = await service.add(users[0]!, {
            externalId: { provider: 'test-anilist-fixture', contentType: 'MANGA', value: 'manga-42' },
            title: 'MANHWA schema fixture', image: 'https://fixture.invalid/manhwa.jpg', status: 'watched', format: 'MANHWA'
        });
        assert.equal(mangaEntry.animeId, null, 'Non-anime entries must never receive a legacy anime_id projection.');
        assert.equal(mangaEntry.type, 'MANGA');
        assert.equal(mangaEntry.format, 'MANHWA');
        const mangaProgress = await service.updateProgress(users[0]!, mangaEntry.id, 18, 2);
        assert.equal(mangaProgress?.progressCount, 18, 'Reading progress stores chapter count on the personal entry.');
        assert.equal(mangaProgress?.volumesRead, 2);
        const volumeOnlyUpdate = await service.updateProgress(users[0]!, mangaEntry.id, undefined, 4);
        assert.equal(volumeOnlyUpdate?.progressCount, 18, 'Volume-only updates preserve chapter progress in MySQL.');
        assert.equal(volumeOnlyUpdate?.volumesRead, 4);
        await service.updateProgress(users[0]!, mangaEntry.id, undefined, 2);
        workIds.add(mangaEntry.workId!);
        const repeatedMangaEntry = await service.add(users[0]!, {
            externalId: { provider: 'test-anilist-fixture', contentType: 'MANGA', value: 'manga-42' },
            title: 'Updated manga snapshot', image: 'https://fixture.invalid/manhwa-new.jpg', status: 'watching', format: 'MANHWA'
        });
        assert.equal(repeatedMangaEntry.id, mangaEntry.id, 'Same owner/work writes must reuse one library row.');

        const otherProviderService = createLibraryWorkService(pool as unknown as LibraryWorkPool, {
            providerId: 'test-alt-provider', supportedTypes, legacyAnimeProviderId: 'test-alt-provider'
        });
        const sameValueOtherProvider = await otherProviderService.add(users[0]!, {
            externalId: { provider: 'test-alt-provider', contentType: 'MANGA', value: 'manga-42' },
            title: 'Independent provider work', image: 'https://fixture.invalid/independent.jpg', status: 'want_to_watch', format: 'MANHWA'
        });
        workIds.add(sameValueOtherProvider.workId!);
        assert.notEqual(sameValueOtherProvider.workId, mangaEntry.workId,
            'The same external value from another provider remains a separate work.');

        const favoriteWrites = await Promise.all([
            service.setFavorite(users[0]!, mangaEntry.id, true),
            service.setFavorite(users[0]!, mangaEntry.id, true)
        ]);
        assert.ok(favoriteWrites.every(entry => entry?.favorite === true),
            'Concurrent repeated favorite writes must be idempotent.');
        const concurrentStatuses = await Promise.all([
            service.updateStatus(users[0]!, mangaEntry.id, 'dropped'),
            service.updateStatus(users[0]!, mangaEntry.id, 'watching')
        ]);
        assert.ok(concurrentStatuses.every(entry => entry?.favorite === true
            && ['dropped', 'watching'].includes(entry.status)),
        'Concurrent status writes preserve the entry and favorite state.');
        const afterStatusRace = await service.get(users[0]!, mangaEntry.id);
        assert.ok(afterStatusRace && ['dropped', 'watching'].includes(afterStatusRace.status));
        assert.equal(afterStatusRace.favorite, true, 'Favorite is independent from tracking status.');
        assert.equal(afterStatusRace.progressCount, 18, 'Status and favorite updates preserve personal reading progress.');
        assert.equal(afterStatusRace.volumesRead, 2);
        assert.equal(await service.updateProgress(users[1]!, mangaEntry.id, 99), null,
            'A different owner cannot update this entry progress.');
        assert.equal(await service.get(users[1]!, mangaEntry.id), null, 'Entries cannot be read by a different owner.');
        const favorites = await service.list(users[0]!, { type: 'MANGA', favorite: true, sort: 'createdAt', order: 'asc' });
        assert.equal(favorites.some(entry => entry.id === mangaEntry.id), true);
        assert.equal((await service.list(users[0]!, { type: 'MANGA', format: 'MANHWA' })).length, 2);

        const pendingLegacy = await service.list(users[2]!);
        assert.ok(pendingLegacy.some(entry => entry.resolutionStatus === 'pending_resolution' && entry.workId === null),
            'Historical entries without work_id remain visible and explicitly pending.');

        const unmappedFavorite = await service.setFavorite(users[0]!, '18446744073709550000', true);
        assert.equal(unmappedFavorite, null, 'Favoriting does not create a new library entry.');
        assert.equal((await service.setFavorite(users[0]!, mangaEntry.id, false))?.favorite, false);
        const removalResults = await Promise.all([
            service.remove(users[0]!, mangaEntry.id),
            service.remove(users[0]!, mangaEntry.id)
        ]);
        assert.deepEqual(removalResults.sort(), [false, true], 'Concurrent deletes remove only one personal row.');
        const [sharedWorkStillExists] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
            'SELECT COUNT(*) AS count FROM works WHERE id = ?', [mangaEntry.workId]
        );
        const [sharedExternalIdStillExists] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
            "SELECT COUNT(*) AS count FROM work_external_ids WHERE work_id = ? AND provider = 'test-anilist-fixture' AND external_id = 'manga-42'",
            [mangaEntry.workId]
        );
        assert.equal(Number(sharedWorkStillExists[0]?.count), 1, 'Removing the personal row preserves the global work.');
        assert.equal(Number(sharedExternalIdStillExists[0]?.count), 1, 'Removing the personal row preserves provider identifiers.');
    } finally {
        await pool.execute('DELETE FROM users WHERE id IN (?, ?, ?)', users);
        const [identityRows] = await pool.execute<(RowDataPacket & { work_id: string | number })[]>(
            `SELECT DISTINCT work_id FROM work_external_ids
             WHERE provider IN ('test-anilist-fixture', 'test-alt-provider') AND external_id = ?`,
            [animeExternalId]
        );
        identityRows.forEach(row => workIds.add(String(row.work_id)));
        const [runWorks] = await pool.execute<(RowDataPacket & { id: string | number })[]>(
            'SELECT id FROM works WHERE format IN (?, ?, ?)', [animeFormat, alternateFormat, mangaFormat]
        );
        runWorks.forEach(row => workIds.add(String(row.id)));
        for (const workId of workIds) await pool.execute('DELETE FROM works WHERE id = ?', [workId]);
        await pool.end();
    }
});
