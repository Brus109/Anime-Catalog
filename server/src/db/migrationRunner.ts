import { createHash } from 'crypto';

export interface Migration {
    id: string;
    sql: string;
    verify?: (connection: MigrationConnection) => Promise<boolean>;
    preflight?: (connection: MigrationConnection) => Promise<void>;
}

export interface MigrationConnection {
    query(sql: string, values?: unknown[]): Promise<[unknown, unknown]>;
    release(): void;
}

export interface MigrationPool {
    getConnection(): Promise<MigrationConnection>;
}

type MigrationRow = { id: string; checksum: string };
export const DATABASE_MIGRATION_LOCK = 'animerep_schema_migrations';

function rowsFrom<T>(result: unknown): T[] {
    return Array.isArray(result) ? result as T[] : [];
}

export async function runMigrations(
    pool: MigrationPool,
    migrations: Migration[],
    options: { lockName?: string; lockTimeoutSeconds?: number } = {}
): Promise<string[]> {
    const connection = await pool.getConnection();
    const lockName = options.lockName || DATABASE_MIGRATION_LOCK;
    let lockAcquired = false;

    try {
        const [lockResult] = await connection.query(
            'SELECT GET_LOCK(?, ?) AS lock_acquired',
            [lockName, options.lockTimeoutSeconds ?? 30]
        );
        lockAcquired = rowsFrom<{ lock_acquired: number | null }>(lockResult)[0]?.lock_acquired === 1;
        if (!lockAcquired) {
            throw new Error(`Could not acquire MySQL migration lock: ${lockName}`);
        }

        await connection.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                id VARCHAR(190) NOT NULL PRIMARY KEY,
                checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        const [appliedResult] = await connection.query(
            'SELECT id, checksum FROM schema_migrations ORDER BY id'
        );
        const applied = new Map(rowsFrom<MigrationRow>(appliedResult).map(row => [row.id, row.checksum]));
        const ids = migrations.map(migration => migration.id);
        if (new Set(ids).size !== ids.length) {
            throw new Error('Duplicate migration id in migration list');
        }
        const executed: string[] = [];

        for (const migration of [...migrations].sort((a, b) => a.id.localeCompare(b.id))) {
            const checksum = createHash('sha256').update(migration.sql).digest('hex');
            const previousChecksum = applied.get(migration.id);
            if (previousChecksum !== undefined) {
                if (previousChecksum !== checksum) {
                    throw new Error(`Applied migration was modified: ${migration.id}`);
                }
                continue;
            }

            if (!/^[0-9]{3,}_[a-z0-9_]+\.sql$/.test(migration.id)) {
                throw new Error(`Invalid migration filename: ${migration.id}`);
            }

            // DDL may commit before the migration ledger insert; a verifier can safely
            // recognize a fully applied migration after that narrow failure window.
            const alreadyApplied = migration.verify ? await migration.verify(connection) : false;
            if (!alreadyApplied) {
                await migration.preflight?.(connection);
                await connection.query(migration.sql);
            }
            await connection.query(
                'INSERT INTO schema_migrations (id, checksum) VALUES (?, ?)',
                [migration.id, checksum]
            );
            executed.push(migration.id);
        }

        return executed;
    } finally {
        if (lockAcquired) {
            try {
                await connection.query('SELECT RELEASE_LOCK(?) AS lock_released', [lockName]);
            } finally {
                connection.release();
            }
        } else {
            connection.release();
        }
    }
}
