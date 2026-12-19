import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { dbPool } from './authService';
import { activeCatalogProvider } from '../providers/activeCatalogProvider';
import { WorkType } from '../types/work';
import { createLibraryWorkService, LibraryWorkError } from './libraryWorkService';
import { deleteLibraryEntry, updateEntryStatus } from './libraryEntryMutations';
import { LIBRARY_STATUSES, LibraryStatus } from './libraryEntryTypes';

export { LIBRARY_STATUSES } from './libraryEntryTypes';
export type { LibraryStatus } from './libraryEntryTypes';

export class LegacyLibraryTypeConflictError extends Error {
    readonly code = 'LEGACY_CONTENT_TYPE_CONFLICT';
    constructor() {
        super('El identificador legacy corresponde a una obra que no es anime.');
    }
}

export type LibraryEntry = {
    id: number;
    animeId: number;
    title: string;
    image: string;
    status: LibraryStatus;
    createdAt: string;
    updatedAt: string;
};

type LibraryRow = RowDataPacket & {
    id: number;
    anime_id: number;
    title: string;
    image_url: string;
    status: LibraryStatus;
    created_at: Date;
    updated_at: Date;
};

type SchemaColumn = RowDataPacket & { table_name: string; column_name: string };

export interface LegacyLibraryPool {
    execute: Pool['execute'];
    getConnection: Pool['getConnection'];
}

function mapEntry(row: LibraryRow): LibraryEntry {
    return {
        id: row.id,
        animeId: row.anime_id,
        title: row.title,
        image: row.image_url,
        status: row.status,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString()
    };
}

export function createLegacyLibraryService(
    pool: LegacyLibraryPool,
    provider: { id: string; supportedTypes?: ReadonlySet<WorkType> } = activeCatalogProvider
) {
async function inspectLibrarySchema() {
    const [rows] = await pool.execute<SchemaColumn[]>(
        `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND ((TABLE_NAME = 'library_entries' AND COLUMN_NAME IN ('work_id', 'is_favorite'))
             OR (TABLE_NAME = 'work_external_ids' AND COLUMN_NAME = 'external_id'))`
    );
    const [works] = await pool.execute<(RowDataPacket & { table_name: string })[]>(
        `SELECT TABLE_NAME AS table_name FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'works' LIMIT 1`
    );
    const columns = new Set(rows.map(row => `${row.table_name}.${row.column_name}`));
    const hasWorkIdentity = columns.has('library_entries.work_id') && works.length === 1;
    return {
        hasWorkIdentity,
        hasUnifiedSchema: hasWorkIdentity && columns.has('library_entries.is_favorite')
            && columns.has('work_external_ids.external_id')
    };
}

function getLegacyWorkService() {
    return createLibraryWorkService(pool, {
        providerId: provider.id,
        supportedTypes: provider.supportedTypes ?? new Set<WorkType>(['ANIME']),
        legacyAnimeProviderId: provider.id
    });
}

async function listLibrary(userId: string): Promise<LibraryEntry[]> {
    const { hasWorkIdentity } = await inspectLibrarySchema();
    const [rows] = await pool.execute<LibraryRow[]>(hasWorkIdentity
        ? `SELECT le.id, le.anime_id, le.title, le.image_url, le.status, le.created_at, le.updated_at
           FROM library_entries le
           LEFT JOIN works w ON w.id = le.work_id
           WHERE le.user_id = ? AND le.anime_id IS NOT NULL
             AND (le.work_id IS NULL OR w.work_type = 'ANIME')
           ORDER BY le.updated_at DESC`
        : `SELECT id, anime_id, title, image_url, status, created_at, updated_at
           FROM library_entries WHERE user_id = ? ORDER BY updated_at DESC`,
        [userId]
    );
    return rows.map(mapEntry);
}

async function addToLibrary(
    userId: string,
    anime: { animeId: number; title: string; image: string; status: LibraryStatus }
): Promise<LibraryEntry | null> {
    const schema = await inspectLibrarySchema();
    if (schema.hasUnifiedSchema) {
        const entry = await getLegacyWorkService().add(userId, {
            externalId: {
                provider: provider.id,
                contentType: 'ANIME',
                value: String(anime.animeId)
            },
            title: anime.title,
            image: anime.image,
            status: anime.status
        });
        if (entry.animeId === null) {
            throw new LibraryWorkError('La obra no tiene una proyección compatible con la API legacy.', 409, 'LEGACY_PROJECTION_UNAVAILABLE');
        }
        const legacyEntryId = Number(entry.id);
        if (!Number.isSafeInteger(legacyEntryId)) {
            throw new LibraryWorkError('El identificador no cabe en la respuesta numérica de la API legacy.', 409, 'LEGACY_ENTRY_ID_OUT_OF_RANGE');
        }
        return {
            id: legacyEntryId,
            animeId: entry.animeId,
            title: entry.title,
            image: entry.image,
            status: entry.status,
            createdAt: entry.createdAt,
            updatedAt: entry.updatedAt
        };
    }

    const [existingRows] = schema.hasWorkIdentity
        ? await pool.execute<(RowDataPacket & { id: string; work_type: string | null })[]>(
            `SELECT CAST(le.id AS CHAR) AS id, w.work_type FROM library_entries le
             LEFT JOIN works w ON w.id = le.work_id
             WHERE le.user_id = ? AND le.anime_id = ? LIMIT 1`,
            [userId, anime.animeId]
        )
        : [[], []] as unknown as [(RowDataPacket & { id: string; work_type: string | null })[], unknown];
    if (existingRows[0]?.work_type && existingRows[0].work_type !== 'ANIME') {
        throw new LegacyLibraryTypeConflictError();
    }
    if (schema.hasWorkIdentity && existingRows[0]) {
        const code = existingRows[0].work_type === 'ANIME' ? 'LEGACY_IDENTITY_COLLISION' : 'LEGACY_IDENTITY_UNRESOLVED';
        throw new LibraryWorkError(
            'Existe una entrada con ese anime_id en un esquema de identidad incompleto; no se modificó ni se vinculó.',
            409,
            code
        );
    }

    await pool.execute<ResultSetHeader>(
        `INSERT INTO library_entries (user_id, anime_id, title, image_url, status)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            title = VALUES(title), image_url = VALUES(image_url), status = VALUES(status)`,
        [userId, anime.animeId, anime.title, anime.image, anime.status]
    );

    const [rows] = await pool.execute<LibraryRow[]>(
        `SELECT id, anime_id, title, image_url, status, created_at, updated_at
         FROM library_entries WHERE user_id = ? AND anime_id = ? LIMIT 1`,
        [userId, anime.animeId]
    );
    return rows[0] ? mapEntry(rows[0]) : null;
}

async function updateLibraryStatus(userId: string, animeId: number, status: LibraryStatus) {
    const { hasWorkIdentity } = await inspectLibrarySchema();
    const [rows] = await pool.execute<(RowDataPacket & { id: number })[]>(hasWorkIdentity
        ? `SELECT le.id FROM library_entries le LEFT JOIN works w ON w.id = le.work_id
           WHERE le.user_id = ? AND le.anime_id = ?
             AND (le.work_id IS NULL OR w.work_type = 'ANIME') LIMIT 1`
        : `SELECT id FROM library_entries WHERE user_id = ? AND anime_id = ? LIMIT 1`,
        [userId, animeId]
    );
    const entryId = rows[0]?.id;
    if (entryId === undefined) return null;
    await updateEntryStatus(pool, userId, entryId, status);

    const [updatedRows] = await pool.execute<LibraryRow[]>(
        `SELECT id, anime_id, title, image_url, status, created_at, updated_at
         FROM library_entries WHERE user_id = ? AND id = ? LIMIT 1`,
        [userId, entryId]
    );
    return updatedRows[0] ? mapEntry(updatedRows[0]) : null;
}

async function removeFromLibrary(userId: string, animeId: number) {
    const { hasWorkIdentity } = await inspectLibrarySchema();
    const [rows] = await pool.execute<(RowDataPacket & { id: number })[]>(hasWorkIdentity
        ? `SELECT le.id FROM library_entries le LEFT JOIN works w ON w.id = le.work_id
           WHERE le.user_id = ? AND le.anime_id = ?
             AND (le.work_id IS NULL OR w.work_type = 'ANIME') LIMIT 1`
        : `SELECT id FROM library_entries WHERE user_id = ? AND anime_id = ? LIMIT 1`,
        [userId, animeId]
    );
    const entryId = rows[0]?.id;
    return entryId !== undefined ? deleteLibraryEntry(pool, userId, entryId) : false;
}

return { listLibrary, addToLibrary, updateLibraryStatus, removeFromLibrary };
}

const defaultLibraryService = createLegacyLibraryService(dbPool);
export const listLibrary = defaultLibraryService.listLibrary;
export const addToLibrary = defaultLibraryService.addToLibrary;
export const updateLibraryStatus = defaultLibraryService.updateLibraryStatus;
export const removeFromLibrary = defaultLibraryService.removeFromLibrary;
