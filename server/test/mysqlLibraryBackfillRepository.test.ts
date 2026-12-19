import assert from 'node:assert/strict';
import test from 'node:test';
import { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { MysqlLibraryBackfillRepository } from '../src/db/mysqlLibraryBackfillRepository';

test('assigning a work identity preserves the library entry updated_at timestamp', async () => {
    let updateSql = '';
    const connection = {
        async execute(sql: string) {
            updateSql = sql;
            return [{ affectedRows: 1 } as ResultSetHeader, undefined];
        }
    } as unknown as PoolConnection;
    const repository = new MysqlLibraryBackfillRepository(connection, 'test-run');

    assert.equal(await repository.assignWork('42', '99'), true);
    assert.match(updateSql, /SET\s+work_id\s*=\s*\?,\s*updated_at\s*=\s*updated_at/i);
    assert.match(updateSql, /WHERE id = \? AND work_id IS NULL/i);
});
