import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteLibraryEntry, LibraryMutationExecutor, setEntryFavorite, updateEntryPersonalScore, updateEntryProgress, updateEntryStatus } from '../src/services/libraryEntryMutations';

test('shared mutations scope updates and deletes to the owner and only change requested fields', async () => {
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const executor = {
        async execute(sql: string, values: unknown[] = []) {
            statements.push({ sql, values });
            return [{ affectedRows: 1 }, undefined];
        }
    } as unknown as LibraryMutationExecutor;

    assert.equal(await updateEntryStatus(executor, 'owner-a', '9007199254740993', 'watched'), true);
    assert.equal(await setEntryFavorite(executor, 'owner-a', '9007199254740993', true), true);
    assert.equal(await deleteLibraryEntry(executor, 'owner-a', '9007199254740993'), true);

    assert.deepEqual(statements.map(({ sql, values }) => [sql.replace(/\s+/g, ' ').trim(), values]), [
        ['UPDATE library_entries SET status = ? WHERE id = ? AND user_id = ?', ['watched', '9007199254740993', 'owner-a']],
        ['UPDATE library_entries SET is_favorite = ? WHERE id = ? AND user_id = ?', [1, '9007199254740993', 'owner-a']],
        ['DELETE FROM library_entries WHERE id = ? AND user_id = ?', ['9007199254740993', 'owner-a']]
    ]);
    assert.doesNotMatch(statements[0]!.sql, /is_favorite|work_id|anime_id/i,
        'Status changes must not overwrite favorites or identity fields.');
    assert.doesNotMatch(statements[1]!.sql, /status|work_id|anime_id/i,
        'Favorite changes must not overwrite tracking status or identity fields.');
});

test('shared mutations report missing or foreign-owned entries without treating them as success', async () => {
    const executor = {
        async execute() { return [{ affectedRows: 0 }, undefined]; }
    } as unknown as LibraryMutationExecutor;
    assert.equal(await updateEntryStatus(executor, 'owner-b', '41', 'watching'), false);
    assert.equal(await setEntryFavorite(executor, 'owner-b', '41', false), false);
    assert.equal(await deleteLibraryEntry(executor, 'owner-b', '41'), false);
    assert.equal(await updateEntryProgress(executor, 'owner-b', '41', 4), false);
});

test('progress mutation only touches progress fields and preserves omitted volume counts', async () => {
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const executor = {
        async execute(sql: string, values: unknown[] = []) {
            statements.push({ sql, values });
            return [{ affectedRows: 1 }, undefined];
        }
    } as unknown as LibraryMutationExecutor;
    assert.equal(await updateEntryProgress(executor, 'owner', '9007199254740993', 8), true);
    assert.equal(await updateEntryProgress(executor, 'owner', '9007199254740993', 9, 2), true);
    assert.equal(await updateEntryProgress(executor, 'owner', '9007199254740993', undefined, 3), true);
    assert.deepEqual(statements.map(({ sql, values }) => [sql.replace(/\s+/g, ' ').trim(), values]), [
        ['UPDATE library_entries SET progress_count = ? WHERE id = ? AND user_id = ?', [8, '9007199254740993', 'owner']],
        ['UPDATE library_entries SET progress_count = ?, volumes_read = ? WHERE id = ? AND user_id = ?', [9, 2, '9007199254740993', 'owner']],
        ['UPDATE library_entries SET volumes_read = ? WHERE id = ? AND user_id = ?', [3, '9007199254740993', 'owner']]
    ]);
    for (const statement of statements) assert.doesNotMatch(statement.sql, /status|is_favorite|work_id|anime_id/i);
});

test('personal score mutation updates only its own field and remains owner-scoped', async () => {
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const executor = { async execute(sql: string, values: unknown[] = []) {
        statements.push({ sql, values }); return [{ affectedRows: 1 }, undefined];
    } } as unknown as LibraryMutationExecutor;
    assert.equal(await updateEntryPersonalScore(executor, 'owner', '9007199254740993', 9), true);
    assert.equal(await updateEntryPersonalScore(executor, 'owner', '9007199254740993', null), true);
    assert.deepEqual(statements.map(({ sql, values }) => [sql, values]), [
        ['UPDATE library_entries SET personal_score = ? WHERE id = ? AND user_id = ?', [9, '9007199254740993', 'owner']],
        ['UPDATE library_entries SET personal_score = ? WHERE id = ? AND user_id = ?', [null, '9007199254740993', 'owner']]
    ]);
    for (const { sql } of statements) assert.doesNotMatch(sql, /status|is_favorite|progress_count|volumes_read|work_id/i);
    const denied = { async execute() { return [{ affectedRows: 0 }, undefined]; } } as unknown as LibraryMutationExecutor;
    assert.equal(await updateEntryPersonalScore(denied, 'other-user', '9007199254740993', 9), false);
});
