import assert from 'node:assert/strict';
import test from 'node:test';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';
import { createPool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { DATABASE_MIGRATION_LOCK, Migration, MigrationConnection, MigrationPool, runMigrations } from '../src/db/migrationRunner';
import {
    externalTypeForeignKeyMigrationApplied,
    libraryFavoritesMigrationApplied,
    libraryProgressMigrationApplied,
    libraryPersonalScoreMigrationApplied,
    libraryWorkIdentityMigrationApplied,
    libraryWorkIdentityMigrationPreflight,
    workIdColumnMigrationApplied,
    workTypeUniqueKeyMigrationApplied
} from '../src/db/migrate';
import { inspectLibraryPersonalScoreSchema, inspectLibraryProgressSchema, inspectLibraryWorkSchema } from '../src/db/libraryWorkSchema';
import { inspectWorkReviewSchema, workReviewsMigrationApplied } from '../src/db/workReviewSchema';
import { MysqlLibraryBackfillRepository } from '../src/db/mysqlLibraryBackfillRepository';
import { LibraryBackfillRepository, runLibraryBackfill } from '../src/db/libraryBackfill';
import { getIsolatedMysqlTestConfig } from '../src/db/isolatedMysqlTestConfig';
import { getRequiredTestSchemaTables } from '../src/db/testSchema';
import { createWorkReviewService } from '../src/services/workReviewService';
import { randomUUID } from 'crypto';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const testDatabase = process.env.MYSQL_TEST_DATABASE;

function normalizeMysqlId(value: string | number): string {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
        throw new RangeError(`MySQL returned an identifier outside JavaScript's safe integer range: ${value}`);
    }
    return String(value);
}

test('normalizes MySQL identifier representations exactly without losing BIGINT precision', () => {
    assert.equal(normalizeMysqlId(76), '76');
    assert.equal(normalizeMysqlId('9007199254740993'), '9007199254740993');
    assert.notEqual(normalizeMysqlId('9007199254740992'), normalizeMysqlId('9007199254740993'));
    assert.throws(() => normalizeMysqlId(Number('9007199254740993')), /outside JavaScript's safe integer range/);
});

test('MySQL work identity migrations preserve legacy data and enforce identity constraints', {
    skip: !testDatabase ? 'Set MYSQL_TEST_DATABASE to an isolated anime_catalog_test database.' : false
}, async () => {
    const config = getIsolatedMysqlTestConfig(process.env);
    assert.ok(config, 'MYSQL_TEST_DATABASE must explicitly select an isolated test database.');

    const pool = createPool({
        ...config,
        connectionLimit: 2
    });

    try {
        const schemaTables = await getRequiredTestSchemaTables(pool, config.database);
        assert.deepEqual(schemaTables, new Set(['users', 'library_entries']),
            'Initialize the isolated test database with server/sql/schema.sql first.');

        const [legacyBefore] = await pool.query<(RowDataPacket & { users_count: number | string; library_count: number | string })[]>(
            `SELECT
                (SELECT COUNT(*) FROM users) AS users_count,
                (SELECT COUNT(*) FROM library_entries) AS library_count`
        );

        const directory = path.resolve(process.cwd(), 'sql', 'migrations');
        const ids = (await fs.readdir(directory)).filter(name => name.endsWith('.sql')).sort();
        const migrations: Migration[] = await Promise.all(ids.map(async id => ({
            id,
            sql: await fs.readFile(path.join(directory, id), 'utf8'),
            ...(id === '003_add_work_id_to_library.sql' ? { verify: workIdColumnMigrationApplied } : {}),
            ...(id === '006_add_work_type_reference_key.sql' ? { verify: workTypeUniqueKeyMigrationApplied } : {}),
            ...(id === '007_enforce_external_content_type.sql' ? { verify: externalTypeForeignKeyMigrationApplied } : {}),
            ...(id === '008_library_work_identity.sql' ? {
                verify: libraryWorkIdentityMigrationApplied,
                preflight: libraryWorkIdentityMigrationPreflight
        } : {}),
            ...(id === '009_add_library_favorites.sql' ? { verify: libraryFavoritesMigrationApplied } : {}),
            ...(id === '010_add_library_progress.sql' ? { verify: libraryProgressMigrationApplied } : {}),
            ...(id === '011_add_library_personal_score.sql' ? { verify: libraryPersonalScoreMigrationApplied } : {}),
            ...(id === '012_create_work_reviews.sql' ? { verify: workReviewsMigrationApplied } : {})
        })));

        assert.ok((await runMigrations(pool, migrations)).length <= migrations.length);
        assert.deepEqual(await runMigrations(pool, migrations), [], 'Second migration run must be a no-op.');
        const schemaConnection = await pool.getConnection();
        try {
            const schemaStatus = await inspectLibraryWorkSchema(schemaConnection);
            assert.equal(schemaStatus.valid, true,
                `The physical library schema must match registered migrations: ${schemaStatus.problems.join('; ') || 'unknown mismatch'}.`);
            assert.equal(await libraryWorkIdentityMigrationApplied(schemaConnection), schemaStatus.valid,
                'Registered migration 008 and the physical schema must be checked even when the runner skips its checksum.');
            assert.equal(await libraryFavoritesMigrationApplied(schemaConnection), true,
                'Registered migration 009 must match the physical favorite column even when the runner skips its checksum.');
            assert.equal(await libraryProgressMigrationApplied(schemaConnection), true,
                'Registered migration 010 must match the physical progress columns and identity guard.');
            assert.deepEqual(await inspectLibraryProgressSchema(schemaConnection), { valid: true, problems: [] });
            assert.deepEqual(await inspectLibraryPersonalScoreSchema(schemaConnection), { valid: true, problems: [] });
            assert.deepEqual(await inspectWorkReviewSchema(schemaConnection), { valid: true, problems: [] },
                'Migration 012 must match the physical private-review schema.');
        } finally {
            schemaConnection.release();
        }
        await assert.rejects(
            runMigrations(pool, [{ ...migrations[0]!, sql: `${migrations[0]!.sql}\n-- intentional checksum probe` }]),
            /Applied migration was modified/
        );

        const lockOwner = await pool.getConnection();
        const lockContender = await pool.getConnection();
        let contenderReleased = false;
        try {
            const [ownerResult] = await lockOwner.query<(RowDataPacket & { lock_acquired: number | null })[]>(
                'SELECT GET_LOCK(?, 0) AS lock_acquired', [DATABASE_MIGRATION_LOCK]
            );
            assert.equal(ownerResult[0]?.lock_acquired, 1);
            const [contenderResult] = await lockContender.query<(RowDataPacket & { lock_acquired: number | null })[]>(
                'SELECT GET_LOCK(?, 0) AS lock_acquired', [DATABASE_MIGRATION_LOCK]
            );
            assert.equal(contenderResult[0]?.lock_acquired, 0);
            lockContender.release();
            contenderReleased = true;
            await assert.rejects(
                runMigrations(pool, [], { lockTimeoutSeconds: 0 }),
                /Could not acquire MySQL migration lock/
            );
        } finally {
            if (!contenderReleased) lockContender.release();
            await lockOwner.query('SELECT RELEASE_LOCK(?)', [DATABASE_MIGRATION_LOCK]);
            lockOwner.release();
        }

        const suffix = randomUUID().replace(/-/g, '');
        const probeTable = `migration_recovery_${suffix}`;
        const probeMigration: Migration = {
            id: `099_test_recovery_${suffix}.sql`,
            sql: `CREATE TABLE IF NOT EXISTS ${probeTable} (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB`,
            verify: async connection => {
                const [rows] = await connection.query(
                    'SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
                    [probeTable]
                );
                return Number((rows as Array<{ count: number }>)[0]?.count) === 1;
            }
        };
        let failLedgerInsert = true;
        const faultPool: MigrationPool = {
            async getConnection() {
                const connection = await pool.getConnection();
                const wrapped: MigrationConnection = {
                    async query(sql, values) {
                        if (failLedgerInsert && sql.includes('INSERT INTO schema_migrations')) {
                            failLedgerInsert = false;
                            throw new Error('simulated ledger write failure after DDL commit');
                        }
                        return connection.query(sql, values) as unknown as Promise<[unknown, unknown]>;
                    },
                    release() { connection.release(); }
                };
                return wrapped;
            }
        };
        try {
            await assert.rejects(runMigrations(faultPool, [probeMigration]), /simulated ledger write failure/);
            assert.deepEqual(await runMigrations(pool, [probeMigration]), [probeMigration.id],
                'A complete DDL with a missing ledger entry should recover via its verifier.');
        } finally {
            await pool.query(`DROP TABLE IF EXISTS ${probeTable}`);
            await pool.execute('DELETE FROM schema_migrations WHERE id = ?', [probeMigration.id]);
        }

        const [legacyAfter] = await pool.query<(RowDataPacket & { users_count: number | string; library_count: number | string })[]>(
            `SELECT
                (SELECT COUNT(*) FROM users) AS users_count,
                (SELECT COUNT(*) FROM library_entries) AS library_count`
        );
        assert.equal(String(legacyAfter[0]!.users_count), String(legacyBefore[0]!.users_count));
        assert.equal(String(legacyAfter[0]!.library_count), String(legacyBefore[0]!.library_count));

        const [worksResult] = await pool.execute<ResultSetHeader>(
            "INSERT INTO works (work_type, format) VALUES ('ANIME', 'TV')"
        );
        const [mangaResult] = await pool.execute<ResultSetHeader>(
            "INSERT INTO works (work_type, format) VALUES ('MANGA', 'MANHWA')"
        );
        const animeWorkId = worksResult.insertId;
        const mangaWorkId = mangaResult.insertId;

        try {
            await pool.execute(
                `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
                 VALUES (?, 'provider_a', 'ANIME', 'same-id'), (?, 'provider_a', 'MANGA', 'same-id'),
                        (?, 'provider_b', 'ANIME', 'same-id')`,
                [animeWorkId, mangaWorkId, animeWorkId]
            );
            await assert.rejects(pool.execute(
                `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
                 VALUES (?, 'provider_a', 'ANIME', 'same-id')`, [animeWorkId]
            ), (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_DUP_ENTRY');
            await assert.rejects(pool.execute(
                `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
                 VALUES (18446744073709551614, 'provider_a', 'ANIME', 'missing-work')`
            ), (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_NO_REFERENCED_ROW_2');
            await assert.rejects(pool.execute(
                `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
                 VALUES (?, 'provider_c', 'MANGA', 'mismatched-work-type')`, [animeWorkId]
            ), (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'ER_NO_REFERENCED_ROW_2');
        } finally {
            await pool.execute('DELETE FROM works WHERE id IN (?, ?)', [animeWorkId, mangaWorkId]);
        }
        const [cascadeRows] = await pool.execute<(RowDataPacket & { count: number })[]>(
            "SELECT COUNT(*) AS count FROM work_external_ids WHERE external_id = 'same-id'"
        );
        assert.equal(cascadeRows[0]!.count, 0, 'Deleting a work should cascade only to its provider IDs.');

        const [migrationCount] = await pool.query<(RowDataPacket & { count: number })[]>(
            'SELECT COUNT(*) AS count FROM schema_migrations'
        );
        assert.equal(migrationCount[0]!.count, migrations.length);

        const userOne = randomUUID();
        const userTwo = randomUUID();
        const userThree = randomUUID();
        const users = [userOne, userTwo, userThree];
        const entryRows: number[] = [];
        const workIdsToDelete = new Set<string>();
        let sharedMalWorkId: string | null = null;
        try {
            await pool.execute('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)', [
                userOne, `${userOne}@integration.test`, 'test-hash',
                userTwo, `${userTwo}@integration.test`, 'test-hash',
                userThree, `${userThree}@integration.test`, 'test-hash'
            ]);

            const reviewService = createWorkReviewService(pool, { providerId: 'review-test', supportedTypes: new Set(['ANIME', 'MANGA']) });
            const reviewId = `review-${randomUUID()}`;
            const animeReviewId = { provider: 'review-test', contentType: 'ANIME' as const, value: reviewId };
            const mangaReviewId = { provider: 'review-test', contentType: 'MANGA' as const, value: reviewId };
            const initialReview = await reviewService.save(userOne, animeReviewId, { body: 'Initial review\nsecond line', containsSpoilers: true });
            const concurrentReviews = await Promise.all([
                reviewService.save(userOne, animeReviewId, { body: 'Concurrent edit A', containsSpoilers: false }),
                reviewService.save(userOne, animeReviewId, { body: 'Concurrent edit B', containsSpoilers: true })
            ]);
            assert.equal(concurrentReviews[0]!.id, initialReview.id, 'Concurrent upserts keep one review per user and work.');
            assert.equal(concurrentReviews[1]!.id, initialReview.id, 'Concurrent upserts return the same unique review.');
            assert.equal(concurrentReviews[0]!.createdAt, initialReview.createdAt, 'Editing must preserve created_at.');
            const updatedReview = await reviewService.save(userOne, animeReviewId, { body: 'Edited review', containsSpoilers: false });
            assert.equal(updatedReview.id, initialReview.id, 'A later PUT must continue to update the existing review.');
            assert.equal(updatedReview.createdAt, initialReview.createdAt, 'Editing must preserve created_at.');
            assert.equal(await reviewService.get(userTwo, animeReviewId), null, 'Another account must not read this private review.');
            const mangaReview = await reviewService.save(userOne, mangaReviewId, { body: 'Manga review', containsSpoilers: false });
            assert.notEqual(mangaReview.id, updatedReview.id, 'Anime and manga identities must have independent reviews.');
            const [reviewWork] = await pool.query<(RowDataPacket & { work_id: string })[]>(
                'SELECT CAST(work_id AS CHAR) AS work_id FROM work_external_ids WHERE provider = ? AND content_type = ? AND external_id = ?',
                [animeReviewId.provider, animeReviewId.contentType, animeReviewId.value]
            );
            const reviewWorkId = reviewWork[0]!.work_id;
            workIdsToDelete.add(reviewWorkId);
            const [reviewEntry] = await pool.execute<ResultSetHeader>(
                `INSERT INTO library_entries (user_id, anime_id, work_id, title, image_url, status, progress_count, personal_score)
                 VALUES (?, NULL, ?, 'review fixture', '', 'watching', 3, 8)`, [userOne, reviewWorkId]
            );
            await reviewService.save(userOne, animeReviewId, { body: 'Updated while library entry exists', containsSpoilers: false });
            const [personalFields] = await pool.execute<(RowDataPacket & { progress_count: number; personal_score: number })[]>(
                'SELECT progress_count, personal_score FROM library_entries WHERE id = ?', [reviewEntry.insertId]
            );
            assert.deepEqual([personalFields[0]!.progress_count, personalFields[0]!.personal_score], [3, 8],
                'Review edits must not mutate personal progress or rating.');
            await pool.execute('DELETE FROM library_entries WHERE id = ?', [reviewEntry.insertId]);
            assert.equal((await reviewService.get(userOne, animeReviewId))?.body, 'Updated while library entry exists',
                'Deleting a library entry must preserve its independent review.');
            assert.equal(await reviewService.remove(userOne, animeReviewId), true);
            assert.equal(await reviewService.get(userOne, animeReviewId), null);

            const [existingMalResult] = await pool.execute<ResultSetHeader>(
                "INSERT INTO works (work_type, format) VALUES ('ANIME', NULL)"
            );
            const [partialAniListResult] = await pool.execute<ResultSetHeader>(
                "INSERT INTO works (work_type, format) VALUES ('ANIME', NULL)"
            );
            const existingMalId = existingMalResult.insertId;
            const partialAniListId = partialAniListResult.insertId;
            workIdsToDelete.add(String(existingMalId));
            workIdsToDelete.add(String(partialAniListId));
            await pool.execute(
                `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
                 VALUES (?, 'myanimelist', 'ANIME', '77'), (?, 'anilist', 'ANIME', '88')`,
                [existingMalId, partialAniListId]
            );

            const addEntry = async (userId: string, animeId: number, status: string, workId: number | null = null) => {
                const [result] = await pool.execute<ResultSetHeader>(
                    `INSERT INTO library_entries (user_id, anime_id, title, image_url, status, work_id)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [userId, animeId, `fixture title ${animeId}`, `fixture image ${animeId}`, status, workId]
                );
                entryRows.push(result.insertId);
                return result.insertId;
            };
            await addEntry(userOne, 5114, 'watching');
            await addEntry(userTwo, 5114, 'watched');
            await addEntry(userThree, 5114, 'want_to_watch');
            await addEntry(userOne, 77, 'watched');
            await addEntry(userOne, 88, 'dropped', partialAniListId);
            await addEntry(userOne, 90, 'watching');
            await addEntry(userOne, 99, 'want_to_watch');

            const connection = await pool.getConnection();
            try {
                const manifest = new Map([
                    [String(entryRows[0]), { provider: 'myanimelist', contentType: 'ANIME' as const, externalId: '5114' }],
                    [String(entryRows[1]), { provider: 'myanimelist', contentType: 'ANIME' as const, externalId: '5114' }],
                    [String(entryRows[2]), { provider: 'anilist', contentType: 'ANIME' as const, externalId: '5114' }],
                    [String(entryRows[3]), { provider: 'myanimelist', contentType: 'ANIME' as const, externalId: '77' }],
                    [String(entryRows[4]), { provider: 'anilist', contentType: 'ANIME' as const, externalId: '88' }],
                    [String(entryRows[5]), { provider: 'anilist', contentType: 'ANIME' as const, externalId: '91' }]
                ]);

                const interruptedRunId = randomUUID();
                const interruptedRepository = new MysqlLibraryBackfillRepository(connection, interruptedRunId);
                let assignmentCount = 0;
                const failingRepository = new Proxy(interruptedRepository, {
                    get(target, property, receiver) {
                        if (property === 'assignWork') {
                            return async (entryId: string, workId: string) => {
                                assignmentCount++;
                                if (assignmentCount === 2) throw new Error('simulated process interruption');
                                return target.assignWork(entryId, workId);
                            };
                        }
                        const value = Reflect.get(target, property, receiver);
                        return typeof value === 'function' ? value.bind(target) : value;
                    }
                }) as LibraryBackfillRepository;
                await assert.rejects(runLibraryBackfill(failingRepository, manifest, {
                    dryRun: false, runId: interruptedRunId, batchSize: 1
                }), /simulated process interruption/);

                const runId = randomUUID();
                const repository = new MysqlLibraryBackfillRepository(connection, runId);
                const summary = await runLibraryBackfill(repository, manifest, { dryRun: false, runId, batchSize: 1 });
                assert.equal(summary.distinctLegacyIds, 5);
                assert.equal(summary.newIdentitiesNeeded, 1);
                assert.equal(summary.existingIdentitiesReusable, 2);
                assert.equal(summary.migratableRecords, 3);
                assert.equal(summary.alreadyMigrated, 2);
                assert.equal(summary.unknownProvider, 1);
                assert.equal(summary.inconsistencies, 1);
                assert.equal(summary.possibleProviderCollisions, 1);
                assert.equal(summary.integrityPassed, true,
                    `Backfill integrity checks failed: ${JSON.stringify({
                        before: summary.validationBefore,
                        after: summary.validation,
                        summary: {
                            pending: summary.pending,
                            inconsistencies: summary.inconsistencies,
                            manifestEntriesWithoutRecord: summary.manifestEntriesWithoutRecord
                        }
                    })}`);
                const [linkedRows] = await connection.execute<(RowDataPacket & {
                    id: number; work_id: string | number | null; anime_id: number; status: string; title: string; image_url: string
                })[]>(
                    'SELECT id, work_id, anime_id, status, title, image_url FROM library_entries WHERE id IN (?, ?, ?, ?, ?, ?, ?) ORDER BY id', entryRows
                );
                assert.equal(linkedRows.length, 7);
                assert.equal(String(linkedRows[0]!.work_id), String(linkedRows[1]!.work_id));
                assert.notEqual(String(linkedRows[0]!.work_id), String(linkedRows[2]!.work_id));
                assert.equal(String(linkedRows[3]!.work_id), String(existingMalId));
                assert.equal(String(linkedRows[4]!.work_id), String(partialAniListId));
                assert.deepEqual(linkedRows.map(row => [row.anime_id, row.status, row.title, row.image_url, row.work_id === null]), [
                    [5114, 'watching', 'fixture title 5114', 'fixture image 5114', false],
                    [5114, 'watched', 'fixture title 5114', 'fixture image 5114', false],
                    [5114, 'want_to_watch', 'fixture title 5114', 'fixture image 5114', false],
                    [77, 'watched', 'fixture title 77', 'fixture image 77', false],
                    [88, 'dropped', 'fixture title 88', 'fixture image 88', false],
                    [90, 'watching', 'fixture title 90', 'fixture image 90', true],
                    [99, 'want_to_watch', 'fixture title 99', 'fixture image 99', true]
                ]);
                assert.equal(summary.validation.legacyDataFingerprint, summary.validationBefore.legacyDataFingerprint);
                linkedRows.forEach(row => { if (row.work_id !== null) workIdsToDelete.add(String(row.work_id)); });
                sharedMalWorkId = String(linkedRows[0]!.work_id);

                const [beforeDryRun] = await connection.query<(RowDataPacket & {
                    works_count: number; external_ids_count: number; runs_count: number; audit_count: number
                })[]>(`SELECT
                    (SELECT COUNT(*) FROM works) AS works_count,
                    (SELECT COUNT(*) FROM work_external_ids) AS external_ids_count,
                    (SELECT COUNT(*) FROM library_identity_backfill_runs) AS runs_count,
                    (SELECT COUNT(*) FROM library_identity_backfill_entries) AS audit_count`);
                const dryRun = await runLibraryBackfill(repository, manifest, { dryRun: true });
                assert.equal(dryRun.alreadyMigrated, 5);
                assert.equal(dryRun.unknownProvider, 1);
                assert.equal(dryRun.inconsistencies, 1);
                assert.equal(dryRun.validation.entries, summary.validation.entries);
                const [afterDryRun] = await connection.query<(RowDataPacket & {
                    works_count: number; external_ids_count: number; runs_count: number; audit_count: number
                })[]>(`SELECT
                    (SELECT COUNT(*) FROM works) AS works_count,
                    (SELECT COUNT(*) FROM work_external_ids) AS external_ids_count,
                    (SELECT COUNT(*) FROM library_identity_backfill_runs) AS runs_count,
                    (SELECT COUNT(*) FROM library_identity_backfill_entries) AS audit_count`);
                assert.deepEqual(afterDryRun[0], beforeDryRun[0], 'Dry-run must not write any database rows.');

                await assert.rejects(
                    connection.execute('DELETE FROM works WHERE id = ?', [sharedMalWorkId]),
                    (error: unknown) => typeof error === 'object' && error !== null
                        && 'code' in error && error.code === 'ER_ROW_IS_REFERENCED_2'
                );
                const [preservedRows] = await connection.execute<(RowDataPacket & {
                    work_id: string | number | null; anime_id: number; status: string; title: string; image_url: string
                })[]>(
                    'SELECT work_id, anime_id, status, title, image_url FROM library_entries WHERE id IN (?, ?) ORDER BY id', entryRows.slice(0, 2)
                );
                assert.deepEqual(preservedRows.map(row => [normalizeMysqlId(row.work_id!), row.anime_id, row.status, row.title, row.image_url]), [
                    [String(sharedMalWorkId), 5114, 'watching', 'fixture title 5114', 'fixture image 5114'],
                    [String(sharedMalWorkId), 5114, 'watched', 'fixture title 5114', 'fixture image 5114']
                ]);
            } finally {
                connection.release();
            }

            const [mangaWork] = await pool.execute<ResultSetHeader>(
                "INSERT INTO works (work_type, format) VALUES ('MANGA', 'MANHWA')"
            );
            const mangaWorkId = mangaWork.insertId;
            workIdsToDelete.add(String(mangaWorkId));
            const externalFixtureId = `schema-${randomUUID()}`;
            await pool.execute(
                `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
                 VALUES (?, 'schema-fixture', 'MANGA', ?)`, [mangaWorkId, externalFixtureId]
            );
            const [mangaEntry] = await pool.execute<ResultSetHeader>(
                `INSERT INTO library_entries (user_id, anime_id, work_id, title, image_url, status)
                 VALUES (?, NULL, ?, 'Manga schema fixture', 'fixture-image', 'watching')`,
                [userOne, mangaWorkId]
            );
            const mangaEntryId = mangaEntry.insertId;
            await assert.rejects(pool.execute(
                `INSERT INTO library_entries (user_id, anime_id, work_id, title, image_url, status)
                 VALUES (?, NULL, ?, 'Duplicate manga', 'other-image', 'watched')`, [userOne, mangaWorkId]
            ), (error: unknown) => typeof error === 'object' && error !== null
                && 'code' in error && error.code === 'ER_DUP_ENTRY');
            await pool.execute(
                `INSERT INTO library_entries (user_id, anime_id, work_id, title, image_url, status)
                 VALUES (?, NULL, ?, 'Same manga for second user', 'fixture-image', 'want_to_watch')`,
                [userTwo, mangaWorkId]
            );

            const sameNumericId = String(3_000_000_000 + (Number.parseInt(randomUUID().slice(0, 8), 16) % 1_000_000_000));
            const [providerA] = await pool.execute<ResultSetHeader>(
                "INSERT INTO works (work_type, format) VALUES ('ANIME', NULL)"
            );
            const [providerB] = await pool.execute<ResultSetHeader>(
                "INSERT INTO works (work_type, format) VALUES ('ANIME', NULL)"
            );
            workIdsToDelete.add(String(providerA.insertId));
            workIdsToDelete.add(String(providerB.insertId));
            await pool.execute(
                `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
                 VALUES (?, 'schema-provider-a', 'ANIME', ?), (?, 'schema-provider-b', 'ANIME', ?)`,
                [providerA.insertId, sameNumericId, providerB.insertId, sameNumericId]
            );
            await pool.execute(
                `INSERT INTO library_entries (user_id, anime_id, work_id, title, image_url, status)
                 VALUES (?, NULL, ?, 'Provider A work', 'fixture-a', 'watching'),
                        (?, NULL, ?, 'Provider B work', 'fixture-b', 'dropped')`,
                [userOne, providerA.insertId, userOne, providerB.insertId]
            );

            await assert.rejects(pool.execute(
                `INSERT INTO library_entries (user_id, anime_id, title, image_url, status)
                 VALUES (?, NULL, 'unidentified fixture', 'fixture', 'watching')`, [userOne]
            ), (error: unknown) => typeof error === 'object' && error !== null
                && 'errno' in error && error.errno === 3819);

            const [sameWorkDifferentUsers] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
                'SELECT COUNT(*) AS count FROM library_entries WHERE work_id = ?', [mangaWorkId]
            );
            assert.equal(Number(sameWorkDifferentUsers[0]?.count), 2,
                'The same work is allowed once for each distinct user.');
            const [providerEntries] = await pool.execute<(RowDataPacket & { count: number | string })[]>(
                'SELECT COUNT(*) AS count FROM library_entries WHERE user_id = ? AND anime_id IS NULL AND work_id IN (?, ?)',
                [userOne, providerA.insertId, providerB.insertId]
            );
            assert.equal(Number(providerEntries[0]?.count), 2,
                'Provider-scoped identities sharing a numeric external ID remain independently storable.');

            await assert.rejects(pool.execute('DELETE FROM works WHERE id = ?', [mangaWorkId]),
                (error: unknown) => typeof error === 'object' && error !== null
                    && 'code' in error && error.code === 'ER_ROW_IS_REFERENCED_2');
            const [mangaAfterDeleteAttempt] = await pool.execute<(RowDataPacket & {
                work_id: string | number; status: string; title: string
            })[]>(
                'SELECT work_id, status, title FROM library_entries WHERE id = ?', [mangaEntryId]
            );
            assert.deepEqual(mangaAfterDeleteAttempt.map(row => [String(row.work_id), row.status, row.title]),
                [[String(mangaWorkId), 'watching', 'Manga schema fixture']],
                'Deleting a referenced work must not silently orphan a manga-only personal entry.');
        } finally {
            const [testWorks] = await pool.query<(RowDataPacket & { work_id: number | string })[]>(
                `SELECT DISTINCT work_id FROM work_external_ids
                 WHERE (provider = 'myanimelist' AND external_id IN ('5114', '77'))
                    OR (provider = 'anilist' AND external_id IN ('5114', '88'))`
            );
            testWorks.forEach(row => workIdsToDelete.add(String(row.work_id)));
            await pool.execute('DELETE FROM users WHERE id IN (?, ?, ?)', users);
            for (const workId of workIdsToDelete) await pool.execute('DELETE FROM works WHERE id = ?', [workId]);
            if (sharedMalWorkId) await pool.execute('DELETE FROM works WHERE id = ?', [sharedMalWorkId]);
        }
    } finally {
        await pool.end();
    }
});
