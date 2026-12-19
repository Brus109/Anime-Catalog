import assert from 'node:assert/strict';
import test from 'node:test';
import { Migration, MigrationConnection, MigrationPool, runMigrations } from '../src/db/migrationRunner';

class FakeConnection implements MigrationConnection {
    readonly applied = new Map<string, string>();
    readonly statements: string[] = [];
    lockAvailable = true;
    failOnSql?: string;
    released = false;

    async query(sql: string, values: unknown[] = []): Promise<[unknown, unknown]> {
        this.statements.push(sql);
        if (this.failOnSql && sql === this.failOnSql) throw new Error('simulated ddl failure');
        if (sql.includes('GET_LOCK')) return [[{ lock_acquired: this.lockAvailable ? 1 : 0 }], undefined];
        if (sql.includes('SELECT id, checksum FROM schema_migrations')) {
            return [[...this.applied].map(([id, checksum]) => ({ id, checksum })), undefined];
        }
        if (sql.includes('INSERT INTO schema_migrations')) {
            this.applied.set(String(values[0]), String(values[1]));
        }
        return [[], undefined];
    }

    release() { this.released = true; }
}

function fakePool(connection: FakeConnection): MigrationPool {
    return { getConnection: async () => connection };
}

const first: Migration = { id: '001_create_works.sql', sql: 'CREATE TABLE works (id BIGINT);' };
const second: Migration = { id: '002_create_external_ids.sql', sql: 'CREATE TABLE external_ids (id BIGINT);' };

test('applies migrations in order and registers them, including against an existing schema', async () => {
    const connection = new FakeConnection();
    const executed = await runMigrations(fakePool(connection), [second, first]);

    assert.deepEqual(executed, [first.id, second.id]);
    assert.deepEqual([...connection.applied.keys()], [first.id, second.id]);
    assert.equal(connection.released, true);
});

test('does not re-run registered migrations and detects edited migration files', async () => {
    const connection = new FakeConnection();
    await runMigrations(fakePool(connection), [first]);
    const countBefore = connection.statements.filter(sql => sql === first.sql).length;

    assert.deepEqual(await runMigrations(fakePool(connection), [first]), []);
    assert.equal(connection.statements.filter(sql => sql === first.sql).length, countBefore);
    await assert.rejects(
        runMigrations(fakePool(connection), [{ ...first, sql: 'ALTER TABLE works ADD name VARCHAR(20);' }]),
        /Applied migration was modified/
    );
});

test('rejects duplicate migration ids and refuses to run without the advisory lock', async () => {
    const connection = new FakeConnection();
    await assert.rejects(runMigrations(fakePool(connection), [first, first]), /Duplicate migration id/);
    assert.equal(connection.statements.includes(first.sql), false);

    const locked = new FakeConnection();
    locked.lockAvailable = false;
    await assert.rejects(runMigrations(fakePool(locked), [first]), /Could not acquire MySQL migration lock/);
    assert.equal(locked.released, true);
});

test('reports DDL errors without marking the migration as applied and always releases resources', async () => {
    const connection = new FakeConnection();
    connection.failOnSql = first.sql;

    await assert.rejects(runMigrations(fakePool(connection), [first]), /simulated ddl failure/);
    assert.equal(connection.applied.has(first.id), false);
    assert.equal(connection.released, true);
});

test('recovers when DDL is complete but its migration ledger insert was interrupted', async () => {
    const connection = new FakeConnection();
    let preflightCalls = 0;
    const recoverable: Migration = {
        ...first,
        preflight: async () => { preflightCalls++; },
        verify: async () => true
    };
    assert.deepEqual(await runMigrations(fakePool(connection), [recoverable]), [first.id]);
    assert.equal(connection.statements.includes(first.sql), false);
    assert.equal(connection.applied.has(first.id), true);
    assert.equal(preflightCalls, 0, 'A verified DDL recovery must not rerun the preflight.');
});

test('runs migration preflight before DDL and does not record migrations when preflight fails', async () => {
    const connection = new FakeConnection();
    const checked: string[] = [];
    const migration: Migration = {
        ...first,
        preflight: async (migrationConnection) => {
            checked.push('preflight');
            await migrationConnection.query('SELECT preflight diagnostics');
        }
    };
    await runMigrations(fakePool(connection), [migration]);
    assert.deepEqual(checked, ['preflight']);
    assert.ok(connection.statements.indexOf(first.sql) > connection.statements.indexOf('SELECT preflight diagnostics'));

    const rejected = new FakeConnection();
    const invalid: Migration = {
        ...first,
        preflight: async () => { throw new Error('duplicate work links detected'); }
    };
    await assert.rejects(runMigrations(fakePool(rejected), [invalid]), /duplicate work links detected/);
    assert.equal(rejected.statements.includes(first.sql), false);
    assert.equal(rejected.applied.has(first.id), false);
    assert.equal(rejected.released, true);
});
