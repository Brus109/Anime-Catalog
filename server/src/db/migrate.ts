import dotenv from 'dotenv';
import { createPool } from 'mysql2/promise';
import fs from 'fs/promises';
import path from 'path';
import { Migration, MigrationConnection, runMigrations } from './migrationRunner';
import { inspectLibraryFavoritesSchema, inspectLibraryPersonalScoreSchema, inspectLibraryProgressSchema, inspectLibraryWorkSchema } from './libraryWorkSchema';
import { getMysqlServerAuthOptions } from './mysqlServerAuthOptions';
import { getIsolatedDevelopmentConfig } from './isolatedDevelopmentConfig';
import { workReviewsMigrationApplied } from './workReviewSchema';

export async function workIdColumnMigrationApplied(connection: MigrationConnection) {
    const [rows] = await connection.query(`
        SELECT
            (SELECT COUNT(*) FROM information_schema.columns
             WHERE table_schema = DATABASE() AND table_name = 'library_entries'
               AND column_name = 'work_id' AND is_nullable = 'YES'
               AND column_type = 'bigint unsigned') AS column_count,
            (SELECT COUNT(*) FROM information_schema.statistics
             WHERE table_schema = DATABASE() AND table_name = 'library_entries'
               AND index_name = 'idx_library_work_id' AND column_name = 'work_id') AS index_count,
            (SELECT COUNT(*) FROM information_schema.referential_constraints
             WHERE constraint_schema = DATABASE() AND table_name = 'library_entries'
               AND constraint_name = 'fk_library_entries_work'
               AND delete_rule = 'SET NULL') AS foreign_key_count
    `);
    const result = (rows as Array<{ column_count: number; index_count: number; foreign_key_count: number }>)[0];
    return Boolean(result && result.column_count === 1 && result.index_count === 1 && result.foreign_key_count === 1);
}

export async function workTypeUniqueKeyMigrationApplied(connection: MigrationConnection) {
    const [rows] = await connection.query(`
        SELECT COUNT(*) AS index_count
        FROM information_schema.statistics
        WHERE table_schema = DATABASE() AND table_name = 'works'
          AND index_name = 'uq_works_id_type' AND non_unique = 0
        GROUP BY index_name
        HAVING GROUP_CONCAT(column_name ORDER BY seq_in_index) = 'id,work_type'
    `);
    return Boolean((rows as Array<{ index_count: number }>)[0]);
}

export async function externalTypeForeignKeyMigrationApplied(connection: MigrationConnection) {
    const [rows] = await connection.query(`
        SELECT COUNT(*) AS fk_count
        FROM information_schema.key_column_usage child
        JOIN information_schema.referential_constraints rc
          ON rc.constraint_schema = child.constraint_schema
         AND rc.constraint_name = child.constraint_name
         AND rc.table_name = child.table_name
        WHERE child.constraint_schema = DATABASE()
          AND child.table_name = 'work_external_ids'
          AND child.constraint_name = 'fk_work_external_ids_work_type'
          AND child.referenced_table_name = 'works'
          AND rc.delete_rule = 'CASCADE'
        GROUP BY child.constraint_name
        HAVING GROUP_CONCAT(child.column_name ORDER BY child.ordinal_position) = 'work_id,content_type'
           AND GROUP_CONCAT(child.referenced_column_name ORDER BY child.ordinal_position) = 'id,work_type'
    `);
    return Boolean((rows as Array<{ fk_count: number }>)[0]);
}

export async function libraryWorkIdentityMigrationPreflight(connection: MigrationConnection) {
    const [duplicates] = await connection.query(`
        SELECT user_id, work_id, COUNT(*) AS entry_count
        FROM library_entries
        WHERE work_id IS NOT NULL
        GROUP BY user_id, work_id
        HAVING COUNT(*) > 1
        LIMIT 1
    `);
    const duplicate = (duplicates as Array<{ user_id: string; work_id: string | number; entry_count: number | string }>)[0];
    if (duplicate) {
        throw new Error(
            `Cannot apply 008_library_work_identity.sql: user ${duplicate.user_id} has ${duplicate.entry_count} library entries for work ${duplicate.work_id}. Resolve duplicates with reviewed evidence first.`
        );
    }

    const [unidentifiedRows] = await connection.query(`
        SELECT id FROM library_entries WHERE anime_id IS NULL AND work_id IS NULL LIMIT 1
    `);
    const unidentified = (unidentifiedRows as Array<{ id: string | number }>)[0];
    if (unidentified) {
        throw new Error(
            `Cannot apply 008_library_work_identity.sql: library entry ${unidentified.id} has neither anime_id nor work_id.`
        );
    }
}

export async function libraryWorkIdentityMigrationApplied(connection: MigrationConnection) {
    return (await inspectLibraryWorkSchema(connection)).valid;
}

export async function libraryFavoritesMigrationApplied(connection: MigrationConnection) {
    return (await inspectLibraryFavoritesSchema(connection)).valid;
}

export async function libraryProgressMigrationApplied(connection: MigrationConnection) {
    return (await inspectLibraryProgressSchema(connection)).valid;
}

export async function libraryPersonalScoreMigrationApplied(connection: MigrationConnection) {
    return (await inspectLibraryPersonalScoreSchema(connection)).valid;
}

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export async function main() {
    if (process.env.ANIMEREP_ISOLATED_DEV === 'true') getIsolatedDevelopmentConfig(process.env);
    const migrationsDirectory = path.resolve(process.cwd(), 'sql', 'migrations');
    const files = (await fs.readdir(migrationsDirectory))
        .filter(file => file.endsWith('.sql'))
        .sort();
    const migrations: Migration[] = await Promise.all(files.map(async id => ({
        id,
        sql: await fs.readFile(path.join(migrationsDirectory, id), 'utf8'),
        ...(id === '003_add_work_id_to_library.sql' ? { verify: workIdColumnMigrationApplied } : {}),
        ...(id === '006_add_work_type_reference_key.sql' ? { verify: workTypeUniqueKeyMigrationApplied } : {}),
        ...(id === '007_enforce_external_content_type.sql' ? { verify: externalTypeForeignKeyMigrationApplied } : {}),
        ...(id === '008_library_work_identity.sql' ? {
            verify: libraryWorkIdentityMigrationApplied,
            preflight: libraryWorkIdentityMigrationPreflight
        } : {}),
        ...(id === '009_add_library_favorites.sql' ? { verify: libraryFavoritesMigrationApplied } : {}),
        ...(id === '010_add_library_progress.sql' ? { verify: libraryProgressMigrationApplied } : {}),
        ...(id === '011_add_library_personal_score.sql' ? { verify: libraryPersonalScoreMigrationApplied } : {}),
        ...(id === '012_create_work_reviews.sql' ? { verify: workReviewsMigrationApplied } : {})
    })));

    const pool = createPool({
        host: process.env.MYSQL_HOST || 'localhost',
        port: Number(process.env.MYSQL_PORT || 3306),
        user: process.env.MYSQL_USER || 'root',
        password: process.env.MYSQL_PASSWORD || '',
        database: process.env.MYSQL_DATABASE || 'anime_catalog',
        ...getMysqlServerAuthOptions(process.env),
        waitForConnections: true,
        connectionLimit: 2,
        queueLimit: 0
    });

    try {
        const executed = await runMigrations(pool, migrations);
        if (executed.length === 0) {
            console.log('Database schema is up to date.');
        } else {
            console.log(`Applied migrations: ${executed.join(', ')}`);
        }
    } finally {
        await pool.end();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error('Database migration failed:', error instanceof Error ? error.message : error);
        process.exitCode = 1;
    });
}
