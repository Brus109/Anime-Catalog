import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import test from 'node:test';
import { MigrationConnection } from '../src/db/migrationRunner';
import { inspectWorkReviewSchema } from '../src/db/workReviewSchema';

test('012 review migration is additive, unique per user/work, and preserves identity on library deletion', () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), 'sql/migrations/012_create_work_reviews.sql'), 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS work_reviews/);
    assert.match(sql, /UNIQUE \(user_id, work_id\)/);
    assert.match(sql, /REFERENCES users\(id\) ON DELETE CASCADE/);
    assert.match(sql, /REFERENCES works\(id\) ON DELETE RESTRICT/);
    assert.doesNotMatch(sql, /REFERENCES library_entries/);
    assert.match(sql, /created_at TIMESTAMP\(3\) NOT NULL DEFAULT CURRENT_TIMESTAMP\(3\)/);
    assert.match(sql, /updated_at TIMESTAMP\(3\) NOT NULL DEFAULT CURRENT_TIMESTAMP\(3\) ON UPDATE CURRENT_TIMESTAMP\(3\)/);
});

test('review schema verifier checks table columns, uniqueness, and both delete rules', async () => {
    const calls: string[] = [];
    const connection: MigrationConnection = {
        async query(sql) {
            calls.push(sql);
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
                { index_name: 'uq_work_reviews_user_work', column_name: 'user_id', non_unique: 0, seq_in_index: 1 },
                { index_name: 'uq_work_reviews_user_work', column_name: 'work_id', non_unique: 0, seq_in_index: 2 },
                { index_name: 'idx_work_reviews_work', column_name: 'work_id', non_unique: 1, seq_in_index: 1 }
            ], undefined];
            return [[
                { constraint_name: 'fk_work_reviews_user', column_name: 'user_id', referenced_table_name: 'users', referenced_column_name: 'id', delete_rule: 'CASCADE' },
                { constraint_name: 'fk_work_reviews_work', column_name: 'work_id', referenced_table_name: 'works', referenced_column_name: 'id', delete_rule: 'RESTRICT' }
            ], undefined];
        },
        release() {}
    };
    assert.deepEqual(await inspectWorkReviewSchema(connection), { valid: true, problems: [] });
    assert.equal(calls.length, 3);
});
