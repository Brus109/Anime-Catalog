import assert from 'node:assert/strict';
import test from 'node:test';
import { getRequiredTestSchemaTables, TestSchemaConnection } from '../src/db/testSchema';

test('reads required schema table names using the explicit mysql2 row alias', async () => {
    let receivedSql = '';
    let receivedValues: unknown[] | undefined;
    const connection: TestSchemaConnection = {
        async query<T>(sql: string, values?: unknown[]) {
            receivedSql = sql;
            receivedValues = values;
            // mysql2 returns field labels as selected by MySQL. The explicit alias
            // guarantees this exact property name rather than TABLE_NAME.
            return [[
                { table_name: 'users' },
                { table_name: 'library_entries' }
            ] as T, undefined];
        }
    };

    assert.deepEqual(await getRequiredTestSchemaTables(connection, 'anime_catalog_test'),
        new Set(['users', 'library_entries']));
    assert.match(receivedSql, /table_name\s+AS\s+table_name/i);
    assert.deepEqual(receivedValues, ['anime_catalog_test']);
});
