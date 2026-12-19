import assert from 'node:assert/strict';
import test from 'node:test';
import { MigrationConnection } from '../src/db/migrationRunner';
import { externalTypeForeignKeyMigrationApplied, libraryFavoritesMigrationApplied } from '../src/db/migrate';
import { workReviewsMigrationApplied } from '../src/db/workReviewSchema';

test('007 recovery verifier recognizes only the renamed composite cascading foreign key', async () => {
    let verificationSql = '';
    const connection: MigrationConnection = {
        async query(sql: string) {
            verificationSql = sql;
            return [[{ fk_count: 2 }], undefined];
        },
        release() {}
    };

    assert.equal(await externalTypeForeignKeyMigrationApplied(connection), true);
    assert.match(verificationSql, /fk_work_external_ids_work_type/);
    assert.match(verificationSql, /GROUP_CONCAT\(child\.column_name ORDER BY child\.ordinal_position\) = 'work_id,content_type'/);
    assert.match(verificationSql, /GROUP_CONCAT\(child\.referenced_column_name ORDER BY child\.ordinal_position\) = 'id,work_type'/);
    assert.match(verificationSql, /rc\.delete_rule = 'CASCADE'/);
    assert.doesNotMatch(verificationSql, /child\.constraint_name = 'fk_work_external_ids_work'/);
});

test('007 recovery verifier returns false when the new foreign key is absent', async () => {
    const connection: MigrationConnection = {
        async query() { return [[], undefined]; },
        release() {}
    };
    assert.equal(await externalTypeForeignKeyMigrationApplied(connection), false);
});

test('009 favorites verifier requires a non-null false-default column', async () => {
    const connection: MigrationConnection = {
        async query() {
            return [[{ column_name: 'is_favorite', column_type: 'tinyint(1)', is_nullable: 'NO', column_default: '0' }], undefined];
        },
        release() {}
    };
    assert.equal(await libraryFavoritesMigrationApplied(connection), true);
});

test('009 favorites verifier rejects nullable columns or an invented default', async () => {
    const connection: MigrationConnection = {
        async query() {
            return [[{ column_name: 'is_favorite', column_type: 'tinyint(1)', is_nullable: 'YES', column_default: '1' }], undefined];
        },
        release() {}
    };
    assert.equal(await libraryFavoritesMigrationApplied(connection), false);
});

test('012 migration recovery uses the review verifier without replacing applied checksums', async () => {
    const connection: MigrationConnection = {
        async query(sql) {
            if (sql.includes('information_schema.columns')) return [[
                { column_name: 'id', column_type: 'bigint unsigned', is_nullable: 'NO' },
                { column_name: 'user_id', column_type: 'char(36)', is_nullable: 'NO' },
                { column_name: 'work_id', column_type: 'bigint unsigned', is_nullable: 'NO' },
                { column_name: 'body', column_type: 'text', is_nullable: 'NO' },
                { column_name: 'contains_spoilers', column_type: 'tinyint(1)', is_nullable: 'NO' },
                { column_name: 'created_at', column_type: 'timestamp(3)', is_nullable: 'NO' },
                { column_name: 'updated_at', column_type: 'timestamp(3)', is_nullable: 'NO' }
            ], undefined];
            if (sql.includes('information_schema.statistics')) return [[
                { index_name: 'uq_work_reviews_user_work', column_name: 'user_id', non_unique: 0 },
                { index_name: 'uq_work_reviews_user_work', column_name: 'work_id', non_unique: 0 },
                { index_name: 'idx_work_reviews_work', column_name: 'work_id', non_unique: 1 }
            ], undefined];
            return [[
                { constraint_name: 'fk_work_reviews_user', column_name: 'user_id', referenced_table_name: 'users', referenced_column_name: 'id', delete_rule: 'CASCADE' },
                { constraint_name: 'fk_work_reviews_work', column_name: 'work_id', referenced_table_name: 'works', referenced_column_name: 'id', delete_rule: 'RESTRICT' }
            ], undefined];
        }, release() {}
    };
    assert.equal(await workReviewsMigrationApplied(connection), true);
});

