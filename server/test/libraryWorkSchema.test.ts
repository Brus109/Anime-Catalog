import assert from 'node:assert/strict';
import test from 'node:test';
import { MigrationConnection } from '../src/db/migrationRunner';
import { inspectLibraryPersonalScoreSchema, inspectLibraryProgressSchema, inspectLibraryWorkSchema } from '../src/db/libraryWorkSchema';
import { libraryPersonalScoreMigrationApplied, libraryProgressMigrationApplied, libraryWorkIdentityMigrationApplied } from '../src/db/migrate';

type Fixture = {
    columns: Array<{ column_name: unknown; is_nullable: unknown; column_type: unknown }>;
    indexes: Array<{ index_name: unknown; non_unique: unknown; seq_in_index: unknown; column_name: unknown; sub_part: unknown }>;
    foreignKeys: Array<{
        constraint_name: unknown; column_name: unknown; referenced_table_name: unknown;
        referenced_column_name: unknown; delete_rule: unknown; update_rule: unknown; engine: unknown;
    }>;
    check: unknown;
};

function validFixture(): Fixture {
    return {
        columns: [
            { column_name: 'anime_id', is_nullable: 'YES', column_type: 'int unsigned' },
            { column_name: 'work_id', is_nullable: 'YES', column_type: 'bigint unsigned' }
        ],
        indexes: [
            { index_name: 'uq_library_user_anime', non_unique: 0, seq_in_index: 1, column_name: 'user_id', sub_part: null },
            { index_name: 'uq_library_user_anime', non_unique: 0, seq_in_index: 2, column_name: 'anime_id', sub_part: null },
            { index_name: 'uq_library_user_work', non_unique: 0, seq_in_index: 1, column_name: 'user_id', sub_part: null },
            { index_name: 'uq_library_user_work', non_unique: 0, seq_in_index: 2, column_name: 'work_id', sub_part: null }
        ],
        foreignKeys: [{
            constraint_name: 'fk_library_entries_work_identity', column_name: 'work_id',
            referenced_table_name: 'works', referenced_column_name: 'id',
            delete_rule: 'RESTRICT', update_rule: 'NO ACTION', engine: 'InnoDB'
        }],
        check: '(((`anime_id` is not null) or (`work_id` is not null)))'
    };
}

function fakeConnection(fixture: Fixture): MigrationConnection {
    return {
        async query(sql: string) {
            if (sql.includes('information_schema.columns')) return [fixture.columns, undefined];
            if (sql.includes('information_schema.statistics')) return [fixture.indexes, undefined];
            if (sql.includes('information_schema.key_column_usage')) return [fixture.foreignKeys, undefined];
            if (sql.includes('information_schema.check_constraints')) {
                return [[{ check_clause: fixture.check }], undefined];
            }
            throw new Error(`Unexpected schema inspection query: ${sql}`);
        },
        release() {}
    };
}

test('recognizes the real MySQL 8.0.46 index and constraint metadata', async () => {
    const connection = fakeConnection(validFixture());
    assert.deepEqual(await inspectLibraryWorkSchema(connection), { valid: true, problems: [] });
    assert.equal(await libraryWorkIdentityMigrationApplied(connection), true,
        'Migration recovery and library runtime must share the same schema criteria.');
});

test('verifies nullable personal-score column and its 1-10 check constraint', async () => {
    const queries: string[] = [];
    const connection: MigrationConnection = {
        async query(sql: string) {
            queries.push(sql);
            if (sql.includes('information_schema.columns')) return [[{
                column_name: 'personal_score', column_type: 'tinyint unsigned', is_nullable: 'YES', column_default: null
            }], undefined];
            return [[{ check_clause: '((`personal_score` is null) or (`personal_score` between 1 and 10))' }], undefined];
        },
        release() {}
    };
    assert.deepEqual(await inspectLibraryPersonalScoreSchema(connection), { valid: true, problems: [] });
    assert.equal(await libraryPersonalScoreMigrationApplied(connection), true);
    assert.equal(queries.length, 4);
});

test('accepts mysql2 numeric metadata represented as decimal strings', async () => {
    const fixture = validFixture();
    fixture.indexes.forEach(row => {
        row.non_unique = String(row.non_unique);
        row.seq_in_index = String(row.seq_in_index);
    });
    assert.equal((await inspectLibraryWorkSchema(fakeConnection(fixture))).valid, true);
});

test('rejects an incomplete pre-008 schema and reports which requirements are absent', async () => {
    const fixture = validFixture();
    fixture.columns[0]!.is_nullable = 'NO';
    fixture.indexes = fixture.indexes.filter(row => row.index_name !== 'uq_library_user_work');
    fixture.foreignKeys = [];
    fixture.check = null;
    const status = await inspectLibraryWorkSchema(fakeConnection(fixture));
    assert.deepEqual(status.problems, [
        'anime_id must be INT UNSIGNED NULL',
        'unique index uq_library_user_work(user_id, work_id) is missing or incorrect',
        'fk_library_entries_work_identity(work_id -> works.id) must be restrictive on InnoDB',
        'chk_library_entry_has_identity must require anime_id IS NOT NULL OR work_id IS NOT NULL'
    ]);
    assert.equal(await libraryWorkIdentityMigrationApplied(fakeConnection(fixture)), false);
});

test('rejects non-unique, incomplete, misordered, wrong-column, and prefix indexes', async () => {
    const cases: Array<[string, (fixture: Fixture) => void]> = [
        ['non-unique', fixture => { fixture.indexes[2]!.non_unique = 1; }],
        ['incomplete', fixture => { fixture.indexes = fixture.indexes.filter((_, index) => index !== 3); }],
        ['misordered', fixture => { fixture.indexes[2]!.seq_in_index = 2; fixture.indexes[3]!.seq_in_index = 1; }],
        ['wrong column', fixture => { fixture.indexes[3]!.column_name = 'anime_id'; }],
        ['partial prefix', fixture => { fixture.indexes[3]!.sub_part = 32; }],
        ['unexpected numeric representation', fixture => { fixture.indexes[2]!.seq_in_index = '02'; }]
    ];
    for (const [label, mutate] of cases) {
        const fixture = validFixture();
        mutate(fixture);
        const status = await inspectLibraryWorkSchema(fakeConnection(fixture));
        assert.ok(status.problems.includes('unique index uq_library_user_work(user_id, work_id) is missing or incorrect'), label);
    }
});

test('accepts restrictive RESTRICT and InnoDB NO ACTION, but rejects destructive FK rules', async () => {
    for (const deleteRule of ['RESTRICT', 'NO ACTION']) {
        const fixture = validFixture();
        fixture.foreignKeys[0]!.delete_rule = deleteRule;
        assert.equal((await inspectLibraryWorkSchema(fakeConnection(fixture))).valid, true, deleteRule);
    }
    for (const deleteRule of ['CASCADE', 'SET NULL']) {
        const fixture = validFixture();
        fixture.foreignKeys[0]!.delete_rule = deleteRule;
        assert.ok((await inspectLibraryWorkSchema(fakeConnection(fixture))).problems
            .includes('fk_library_entries_work_identity(work_id -> works.id) must be restrictive on InnoDB'), deleteRule);
    }
    const nonInnoDb = validFixture();
    nonInnoDb.foreignKeys[0]!.delete_rule = 'NO ACTION';
    nonInnoDb.foreignKeys[0]!.engine = 'NDB';
    assert.equal((await inspectLibraryWorkSchema(fakeConnection(nonInnoDb))).valid, false);
});

test('validates the complete CHECK expression rather than accepting its name alone', async () => {
    const fixture = validFixture();
    fixture.check = 'anime_id IS NOT NULL';
    assert.ok((await inspectLibraryWorkSchema(fakeConnection(fixture))).problems
        .includes('chk_library_entry_has_identity must require anime_id IS NOT NULL OR work_id IS NOT NULL'));
});

test('010 progress verifier requires unsigned counters, zero default, nullable volumes, and identity guard', async () => {
    const connection: MigrationConnection = {
        async query(sql: string) {
            if (sql.includes('information_schema.columns')) return [[
                { column_name: 'progress_count', column_type: 'int unsigned', is_nullable: 'NO', column_default: '0' },
                { column_name: 'volumes_read', column_type: 'int unsigned', is_nullable: 'YES', column_default: null }
            ], undefined];
            if (sql.includes('information_schema.check_constraints')) {
                return [[{ check_clause: '(`volumes_read` is null or `work_id` is not null)' }], undefined];
            }
            throw new Error(`Unexpected query: ${sql}`);
        },
        release() {}
    };
    assert.deepEqual(await inspectLibraryProgressSchema(connection), { valid: true, problems: [] });
    assert.equal(await libraryProgressMigrationApplied(connection), true);
});
