import fs from 'fs/promises';
import path from 'path';
import { createHash } from 'crypto';
import { createPool, RowDataPacket } from 'mysql2/promise';
import { externalTypeForeignKeyMigrationApplied, libraryFavoritesMigrationApplied, libraryPersonalScoreMigrationApplied, libraryProgressMigrationApplied, libraryWorkIdentityMigrationApplied } from './migrate';
import { inspectLibraryPersonalScoreSchema, inspectLibraryProgressSchema, inspectLibraryWorkSchema } from './libraryWorkSchema';
import { getIsolatedDevelopmentConfig } from './isolatedDevelopmentConfig';
import { workReviewsMigrationApplied } from './workReviewSchema';

const EXPECTED_MIGRATIONS = [
    '001_create_works.sql', '002_create_work_external_ids.sql', '003_add_work_id_to_library.sql',
    '004_create_library_backfill_runs.sql', '005_create_library_backfill_entries.sql',
    '006_add_work_type_reference_key.sql', '007_enforce_external_content_type.sql',
    '008_library_work_identity.sql', '009_add_library_favorites.sql', '010_add_library_progress.sql', '011_add_library_personal_score.sql', '012_create_work_reviews.sql'
];

type MigrationRow = RowDataPacket & { id: string; checksum: string };
export type IsolatedConnectionIdentity = {
    database_name: string;
    server_host: string;
    authenticated_user: string;
};

export const ISOLATED_CONNECTION_IDENTITY_QUERY =
    'SELECT DATABASE() AS database_name, @@hostname AS server_host, CURRENT_USER() AS authenticated_user';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function assertIsolatedConnectionIdentity(
    identity: IsolatedConnectionIdentity | undefined,
    expectedDatabase: string,
    expectedUser: string
): void {
    if (identity?.database_name !== expectedDatabase) {
        throw new Error('The connected database does not match the isolated development schema.');
    }
    const separator = identity.authenticated_user.lastIndexOf('@');
    const user = identity.authenticated_user.slice(0, separator);
    const host = identity.authenticated_user.slice(separator + 1).toLowerCase();
    if (separator < 1 || user !== expectedUser || !LOOPBACK_HOSTS.has(host)) {
        throw new Error('MySQL did not authenticate the dedicated development user from a loopback host.');
    }
}

export async function verifyIsolatedDevelopmentSchema() {
    const config = getIsolatedDevelopmentConfig(process.env);
    const database = config.database;
    const pool = createPool({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database,
        serverPublicKey: config.serverPublicKey,
        connectionLimit: 2
    });
    try {
        const [identityRows] = await pool.query<(RowDataPacket & IsolatedConnectionIdentity)[]>(ISOLATED_CONNECTION_IDENTITY_QUERY);
        assertIsolatedConnectionIdentity(identityRows[0], database, config.user);

        const [tableRows] = await pool.query<(RowDataPacket & { table_name: string })[]>(
            `SELECT table_name AS table_name FROM information_schema.tables
             WHERE table_schema = ? AND table_name IN ('users', 'library_entries', 'works', 'work_external_ids', 'library_identity_backfill_runs', 'library_identity_backfill_entries', 'work_reviews')`,
            [database]
        );
        const tables = new Set(tableRows.map((row) => row.table_name));
        const requiredTables = ['users', 'library_entries', 'works', 'work_external_ids', 'library_identity_backfill_runs', 'library_identity_backfill_entries', 'work_reviews'];
        const missingTables = requiredTables.filter((table) => !tables.has(table));
        if (missingTables.length) throw new Error(`Required tables are missing: ${missingTables.join(', ')}.`);

        const [migrationRows] = await pool.query<MigrationRow[]>('SELECT id, checksum FROM schema_migrations ORDER BY id');
        const migrationDirectory = path.resolve(process.cwd(), 'sql', 'migrations');
        const expected = await Promise.all(EXPECTED_MIGRATIONS.map(async (id) => {
            const sql = await fs.readFile(path.join(migrationDirectory, id), 'utf8');
            return [id, createHash('sha256').update(sql).digest('hex')] as const;
        }));
        if (migrationRows.length !== expected.length) throw new Error(`Expected ${expected.length} registered migrations; found ${migrationRows.length}.`);
        for (let index = 0; index < expected.length; index += 1) {
            const [id, checksum] = expected[index]!;
            if (migrationRows[index]?.id !== id || migrationRows[index]?.checksum !== checksum) {
                throw new Error(`Migration ledger mismatch at ${id}; do not edit registered migration checksums.`);
            }
        }

        const connection = await pool.getConnection();
        try {
            const schema = await inspectLibraryWorkSchema(connection);
            if (!schema.valid) throw new Error(`Unified library schema is invalid: ${schema.problems.join('; ')}.`);
            if (!(await libraryFavoritesMigrationApplied(connection))) throw new Error('Migration 009 favorite column does not match the physical schema.');
            if (!(await libraryProgressMigrationApplied(connection))) throw new Error('Migration 010 progress columns do not match the physical schema.');
            if (!(await libraryPersonalScoreMigrationApplied(connection))) throw new Error('Migration 011 personal score column does not match the physical schema.');
            if (!(await workReviewsMigrationApplied(connection))) throw new Error('Migration 012 review schema does not match the physical schema.');
            if (!(await libraryWorkIdentityMigrationApplied(connection))) throw new Error('Migration 008 identity schema does not match the physical schema.');
            if (!(await externalTypeForeignKeyMigrationApplied(connection))) throw new Error('Migration 007 composite provider/type foreign key is missing.');
            const progressSchema = await inspectLibraryProgressSchema(connection);
            if (!progressSchema.valid) throw new Error(`Library progress schema is invalid: ${progressSchema.problems.join('; ')}.`);
            const ratingSchema = await inspectLibraryPersonalScoreSchema(connection);
            if (!ratingSchema.valid) throw new Error(`Library personal score schema is invalid: ${ratingSchema.problems.join('; ')}.`);
        } finally {
            connection.release();
        }
        console.log(`Isolated schema verified: ${database}; migrations ${migrationRows.length}/12; tables ${requiredTables.length}/7.`);
    } finally {
        await pool.end();
    }
}

if (require.main === module) {
    verifyIsolatedDevelopmentSchema().catch((error) => {
        console.error('Isolated schema verification failed:', error instanceof Error ? error.message : 'unknown error');
        process.exitCode = 1;
    });
}
