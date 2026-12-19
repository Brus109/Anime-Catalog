import dotenv from 'dotenv';
import { createPool, RowDataPacket } from 'mysql2/promise';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { LibrarySource, runLibraryBackfill } from './libraryBackfill';
import { MysqlLibraryBackfillRepository } from './mysqlLibraryBackfillRepository';
import { DATABASE_MIGRATION_LOCK } from './migrationRunner';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

type CliOptions = {
    apply: boolean;
    acknowledgePause: boolean;
    batchSize: number;
    manifestPath?: string;
};

function parseArgs(args: string[]): CliOptions {
    let apply = false;
    let dryRun = false;
    let acknowledgePause = false;
    let batchSize = 250;
    let manifestPath: string | undefined;

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === '--apply') apply = true;
        else if (arg === '--dry-run') dryRun = true;
        else if (arg === '--acknowledge-library-write-pause') acknowledgePause = true;
        else if (arg === '--manifest') manifestPath = args[++i];
        else if (arg === '--batch-size') batchSize = Number(args[++i]);
        else if (arg === '--help') {
            console.log('Usage: npm run db:library-backfill -- [--dry-run|--apply] [--manifest path] [--batch-size N] [--acknowledge-library-write-pause]');
            process.exit(0);
        } else throw new Error(`Unknown option: ${arg}`);
    }

    if (apply && dryRun) throw new Error('Choose either --dry-run or --apply, not both.');
    if (apply && !acknowledgePause) {
        throw new Error('--apply requires --acknowledge-library-write-pause after library writes have been stopped.');
    }
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 2000) {
        throw new Error('--batch-size must be between 1 and 2000.');
    }
    return { apply, acknowledgePause, batchSize, ...(manifestPath ? { manifestPath } : {}) };
}

async function readManifest(filePath?: string): Promise<Map<string, LibrarySource>> {
    const result = new Map<string, LibrarySource>();
    if (!filePath) return result;
    const absolutePath = path.resolve(process.cwd(), filePath);
    const parsed = JSON.parse(await fs.readFile(absolutePath, 'utf8')) as { entries?: unknown };
    if (!parsed || !Array.isArray(parsed.entries)) throw new Error('Manifest must contain an entries array.');

    for (const [index, item] of parsed.entries.entries()) {
        if (!item || typeof item !== 'object') throw new Error(`Invalid manifest entry at index ${index}.`);
        const entry = item as Record<string, unknown>;
        const libraryEntryId = String(entry.libraryEntryId ?? '');
        const provider = entry.provider;
        const contentType = entry.contentType;
        const externalId = String(entry.externalId ?? '');
        if (!/^\d+$/.test(libraryEntryId) || BigInt(libraryEntryId) < 1n) {
            throw new Error(`Invalid libraryEntryId at manifest index ${index}.`);
        }
        if (typeof provider !== 'string' || !/^[a-z][a-z0-9_-]{1,63}$/.test(provider)) {
            throw new Error(`Provider must be a verified lowercase key at manifest index ${index}.`);
        }
        if (contentType !== 'ANIME' || !/^\d+$/.test(externalId) || BigInt(externalId) < 1n) {
            throw new Error(`Only positive numeric ANIME identities are valid for legacy anime_id at manifest index ${index}.`);
        }
        if (result.has(libraryEntryId)) throw new Error(`Duplicate libraryEntryId in manifest: ${libraryEntryId}`);
        result.set(libraryEntryId, { provider, contentType: 'ANIME', externalId });
    }
    return result;
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    const manifest = await readManifest(options.manifestPath);
    const pool = createPool({
        host: process.env.MYSQL_HOST || 'localhost',
        port: Number(process.env.MYSQL_PORT || 3306),
        user: process.env.MYSQL_USER || 'root',
        password: process.env.MYSQL_PASSWORD || '',
        database: process.env.MYSQL_DATABASE || 'anime_catalog',
        supportBigNumbers: true,
        bigNumberStrings: true,
        waitForConnections: true,
        connectionLimit: 2,
        queueLimit: 0
    });

    const connection = await pool.getConnection();
    const lockName = DATABASE_MIGRATION_LOCK;
    let lockAcquired = false;
    try {
        const [migrationRows] = await connection.query<(RowDataPacket & { id: string })[]>(
            `SELECT id FROM schema_migrations WHERE id IN
             ('001_create_works.sql', '002_create_work_external_ids.sql',
              '003_add_work_id_to_library.sql', '004_create_library_backfill_runs.sql',
              '005_create_library_backfill_entries.sql', '006_add_work_type_reference_key.sql',
              '007_enforce_external_content_type.sql', '008_library_work_identity.sql')`
        );
        if (migrationRows.length !== 8) throw new Error('Apply and verify migrations 001 through 008 before running the anime library backfill.');

        if (options.apply) {
            const [lockRows] = await connection.query<(RowDataPacket & { lock_acquired: number | null })[]>(
                'SELECT GET_LOCK(?, 0) AS lock_acquired', [lockName]
            );
            lockAcquired = lockRows[0]?.lock_acquired === 1;
            if (!lockAcquired) throw new Error('Another library backfill is already running.');
        }

        const runId = options.apply ? randomUUID() : 'dry-run';
        const repository = new MysqlLibraryBackfillRepository(connection, runId);
        const summary = await runLibraryBackfill(repository, manifest, {
            dryRun: !options.apply,
            batchSize: options.batchSize,
            ...(options.apply ? { runId } : {})
        });
        console.log(JSON.stringify(summary, null, 2));
        if (!summary.integrityPassed) process.exitCode = 2;
    } finally {
        if (lockAcquired) {
            try { await connection.query('SELECT RELEASE_LOCK(?)', [lockName]); }
            finally { connection.release(); }
        } else {
            connection.release();
        }
        await pool.end();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error('Library backfill failed:', error instanceof Error ? error.message : error);
        process.exitCode = 1;
    });
}
