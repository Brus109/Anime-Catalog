import assert from 'node:assert/strict';
import test from 'node:test';
import { MigrationConnection } from '../src/db/migrationRunner';
import { libraryWorkIdentityMigrationPreflight } from '../src/db/migrate';

test('008 preflight reports a duplicate user/work pair without changing rows', async () => {
    const statements: string[] = [];
    const connection: MigrationConnection = {
        async query(sql: string) {
            statements.push(sql);
            return [[{ user_id: 'fixture-user', work_id: '42', entry_count: 2 }], undefined];
        },
        release() {}
    };

    await assert.rejects(libraryWorkIdentityMigrationPreflight(connection),
        /user fixture-user has 2 library entries for work 42/);
    assert.equal(statements.length, 1);
    assert.match(statements[0]!, /HAVING COUNT\(\*\) > 1/);
});

test('008 preflight also rejects rows without either supported identity', async () => {
    let queryNumber = 0;
    const connection: MigrationConnection = {
        async query() {
            queryNumber++;
            return queryNumber === 1
                ? [[], undefined]
                : [[{ id: 'legacy-row-9' }], undefined];
        },
        release() {}
    };

    await assert.rejects(libraryWorkIdentityMigrationPreflight(connection),
        /library entry legacy-row-9 has neither anime_id nor work_id/);
    assert.equal(queryNumber, 2);
});
