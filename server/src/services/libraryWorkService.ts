import { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { inspectLibraryFavoritesSchema, inspectLibraryPersonalScoreSchema, inspectLibraryProgressSchema, inspectLibraryWorkSchema } from '../db/libraryWorkSchema';
import { ExternalId, WorkType } from '../types/work';
import { LibraryStatus, LIBRARY_STATUSES } from './libraryEntryTypes';
import { deleteLibraryEntry, setEntryFavorite, updateEntryPersonalScore, updateEntryProgress, updateEntryStatus } from './libraryEntryMutations';

export class LibraryWorkError extends Error {
    constructor(message: string, readonly statusCode: number, readonly code: string) {
        super(message);
        this.name = 'LibraryWorkError';
    }
}

export interface AddLibraryWorkInput {
    externalId: ExternalId;
    title: string;
    image: string;
    status: LibraryStatus;
    format?: string | null;
}

export interface LibraryWorkFilters {
    type?: WorkType;
    format?: string;
    status?: LibraryStatus;
    favorite?: boolean;
    sort?: 'createdAt' | 'updatedAt';
    order?: 'asc' | 'desc';
}

export interface LibraryWorkServiceOptions {
    providerId?: string;
    supportedTypes?: ReadonlySet<WorkType>;
    legacyAnimeProviderId?: string;
}

export interface LibraryWorkPool {
    getConnection(): Promise<PoolConnection>;
    execute: Pool['execute'];
}

export interface LibraryWorkEntry {
    id: string;
    workId: string | null;
    animeId: number | null;
    type: WorkType;
    format: string | null;
    externalIds: ExternalId[];
    resolutionStatus: 'resolved' | 'pending_resolution';
    title: string;
    image: string;
    status: LibraryStatus;
    favorite: boolean;
    progressCount: number;
    volumesRead: number | null;
    personalScore: number | null;
    createdAt: string;
    updatedAt: string;
}

type Row = RowDataPacket & {
    id: string;
    anime_id: number | null;
    work_id: string | null;
    work_type: WorkType | null;
    format: string | null;
    external_provider: string | null;
    external_content_type: WorkType | null;
    external_id: string | null;
    title: string;
    image_url: string;
    status: LibraryStatus;
    is_favorite: number | string | boolean;
    progress_count: number | string;
    volumes_read: number | string | null;
    personal_score: number | string | null;
    created_at: Date | string;
    updated_at: Date | string;
};

const MAX_TRANSACTION_ATTEMPTS = 3;
const DEFAULT_SUPPORTED_TYPES: ReadonlySet<WorkType> = new Set(['ANIME']);
const MAX_PROGRESS = 4_294_967_295;

function validateProgressValue(value: number, field: string): void {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PROGRESS) {
        throw new LibraryWorkError(`${field} debe ser un entero entre 0 y ${MAX_PROGRESS}.`, 400, 'INVALID_PROGRESS');
    }
}

function isRetryableTransactionError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const code = 'code' in error ? error.code : undefined;
    const errno = 'errno' in error ? error.errno : undefined;
    return code === 'ER_LOCK_DEADLOCK' || code === 'ER_LOCK_WAIT_TIMEOUT' || errno === 1213 || errno === 1205;
}

async function withLibraryTransaction<T>(pool: LibraryWorkPool, operation: (connection: PoolConnection) => Promise<T>): Promise<T> {
    for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
        const connection = await pool.getConnection();
        let transactionStarted = false;
        try {
            await connection.beginTransaction();
            transactionStarted = true;
            const result = await operation(connection);
            await connection.commit();
            transactionStarted = false;
            return result;
        } catch (error) {
            if (transactionStarted) await connection.rollback();
            if (!isRetryableTransactionError(error) || attempt === MAX_TRANSACTION_ATTEMPTS) throw error;
        } finally {
            connection.release();
        }
    }
    throw new Error('Library transaction retry limit reached.');
}

function timestamp(value: Date | string): string {
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mysqlBoolean(value: Row['is_favorite']): boolean {
    return value === true || value === 1 || value === '1';
}

function mapRows(rows: Row[]): LibraryWorkEntry[] {
    const entries = new Map<string, LibraryWorkEntry>();
    for (const row of rows) {
        let entry = entries.get(row.id);
        if (!entry) {
            entry = {
                id: row.id,
                workId: row.work_id,
                animeId: row.anime_id,
                type: row.work_type ?? 'UNKNOWN',
                format: row.format,
                externalIds: [],
                resolutionStatus: row.work_id === null ? 'pending_resolution' : 'resolved',
                title: row.title,
                image: row.image_url,
                status: row.status,
                favorite: mysqlBoolean(row.is_favorite),
                progressCount: Number(row.progress_count),
                volumesRead: row.volumes_read === null ? null : Number(row.volumes_read),
                personalScore: row.personal_score == null ? null : Number(row.personal_score),
                createdAt: timestamp(row.created_at),
                updatedAt: timestamp(row.updated_at)
            };
            entries.set(row.id, entry);
        }
        if (row.external_provider && row.external_content_type && row.external_id) {
            entry.externalIds.push({
                provider: row.external_provider,
                contentType: row.external_content_type,
                value: row.external_id
            });
        }
    }
    return [...entries.values()];
}

function validateExternalId(externalId: ExternalId): WorkType {
    if (!externalId || !/^[A-Za-z0-9_.-]{1,64}$/.test(externalId.provider)
        || !['ANIME', 'MANGA'].includes(externalId.contentType)
        || typeof externalId.value !== 'string' || !externalId.value.trim() || externalId.value.length > 191) {
        throw new LibraryWorkError('La identidad externa no es válida.', 400, 'INVALID_EXTERNAL_ID');
    }
    return externalId.contentType;
}

async function assertIdentitySchema(connection: Pick<PoolConnection, 'execute'>) {
    const query = (sql: string) => connection.execute(sql) as Promise<[unknown, unknown]>;
    const [workSchema, favoriteSchema, progressSchema, scoreSchema] = await Promise.all([
        inspectLibraryWorkSchema({ query }),
        inspectLibraryFavoritesSchema({ query }),
        inspectLibraryProgressSchema({ query }),
        inspectLibraryPersonalScoreSchema({ query })
    ]);
    const problems = [...workSchema.problems, ...favoriteSchema.problems, ...progressSchema.problems, ...scoreSchema.problems];
    if (problems.length) {
        throw new LibraryWorkError(
            `El esquema de identidad de biblioteca no es compatible: ${problems.join('; ')}.`,
            503,
            'IDENTITY_SCHEMA_UNAVAILABLE'
        );
    }
}

async function resolveWorkIdentityInternal(
    connection: Pick<PoolConnection, 'execute'>,
    externalId: ExternalId,
    format?: string | null
): Promise<string> {
    const workType = validateExternalId(externalId);
    if (format !== undefined && format !== null && typeof format !== 'string') {
        throw new LibraryWorkError('El formato de la obra no es válido.', 400, 'INVALID_WORK_FORMAT');
    }
    const normalizedFormat = format?.trim() || null;
    if (normalizedFormat && normalizedFormat.length > 64) {
        throw new LibraryWorkError('El formato de la obra no es válido.', 400, 'INVALID_WORK_FORMAT');
    }

    await connection.execute('INSERT INTO works (work_type, format) VALUES (?, ?)', [workType, normalizedFormat]);
    const [candidateRows] = await connection.execute<(RowDataPacket & { id: string })[]>(
        'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id'
    );
    const candidateId = candidateRows[0]?.id;
    if (!candidateId) throw new Error('MySQL did not return the inserted work identity.');

    await connection.execute(
        `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE work_id = LAST_INSERT_ID(work_id)`,
        [candidateId, externalId.provider, externalId.contentType, externalId.value]
    );

    const [identities] = await connection.execute<(RowDataPacket & { work_id: string; work_type: WorkType })[]>(
        `SELECT CAST(e.work_id AS CHAR) AS work_id, w.work_type
         FROM work_external_ids e JOIN works w ON w.id = e.work_id
         WHERE e.provider = ? AND e.content_type = ? AND e.external_id = ? LIMIT 1 FOR UPDATE`,
        [externalId.provider, externalId.contentType, externalId.value]
    );
    const identity = identities[0];
    if (!identity || identity.work_type !== workType) {
        throw new LibraryWorkError('No se pudo resolver la identidad externa de forma consistente.', 409, 'IDENTITY_RESOLUTION_CONFLICT');
    }

    if (identity.work_id !== candidateId) {
        await connection.execute(
            `DELETE FROM works WHERE id = ?
             AND NOT EXISTS (SELECT 1 FROM work_external_ids WHERE work_id = ?)
             AND NOT EXISTS (SELECT 1 FROM library_entries WHERE work_id = ?)`,
            [candidateId, candidateId, candidateId]
        );
    }
    return identity.work_id;
}

export async function resolveWorkIdentity(
    connection: Pick<PoolConnection, 'execute'>,
    externalId: ExternalId,
    format?: string | null
): Promise<string> {
    return resolveWorkIdentityInternal(connection, externalId, format);
}

const selectLibraryEntries = `
    SELECT CAST(le.id AS CHAR) AS id, le.anime_id, CAST(le.work_id AS CHAR) AS work_id,
           w.work_type, w.format,
           e.provider AS external_provider, e.content_type AS external_content_type, e.external_id,
           le.title, le.image_url, le.status, le.is_favorite, le.progress_count, le.volumes_read, le.personal_score,
           le.created_at, le.updated_at
    FROM library_entries le
    LEFT JOIN works w ON w.id = le.work_id
    LEFT JOIN work_external_ids e ON e.work_id = le.work_id
`;

async function readEntry(
    executor: Pick<PoolConnection, 'execute'>,
    userId: string,
    entryId: string
): Promise<LibraryWorkEntry | null> {
    const [rows] = await executor.execute<Row[]>(
        `${selectLibraryEntries} WHERE le.user_id = ? AND le.id = ? ORDER BY e.id ASC`, [userId, entryId]
    );
    return mapRows(rows)[0] ?? null;
}

function validateStatus(status: string): status is LibraryStatus {
    return (LIBRARY_STATUSES as readonly string[]).includes(status);
}

export function createLibraryWorkService(pool: LibraryWorkPool, options: LibraryWorkServiceOptions = {}) {
    const supportedTypes = options.supportedTypes ?? DEFAULT_SUPPORTED_TYPES;
    const providerId = options.providerId;
    const legacyAnimeProviderId = options.legacyAnimeProviderId ?? providerId;

    function legacyAnimeProjection(externalId: ExternalId): string | null {
        if (externalId.contentType !== 'ANIME' || !legacyAnimeProviderId || externalId.provider !== legacyAnimeProviderId
            || !/^\d+$/.test(externalId.value)) return null;
        const numericId = BigInt(externalId.value);
        return numericId > 0n && numericId <= 4294967295n ? numericId.toString() : null;
    }

    return {
        async add(userId: string, input: AddLibraryWorkInput): Promise<LibraryWorkEntry> {
            const type = validateExternalId(input.externalId);
            if (providerId && input.externalId.provider !== providerId) {
                throw new LibraryWorkError('El proveedor de la identidad no coincide con el proveedor activo.', 400, 'PROVIDER_MISMATCH');
            }
            if (!supportedTypes.has(type)) {
                throw new LibraryWorkError(`El proveedor activo no admite guardar obras de tipo ${type}.`, 501, 'CONTENT_TYPE_NOT_READY');
            }
            if (typeof input.title !== 'string' || !input.title.trim()
                || typeof input.image !== 'string' || !input.image.trim()) {
                throw new LibraryWorkError('El título y la portada son obligatorios.', 400, 'INVALID_WORK_SNAPSHOT');
            }
            if (!validateStatus(input.status)) throw new LibraryWorkError('El estado solicitado no es válido.', 400, 'INVALID_LIBRARY_STATUS');

            const animeId = legacyAnimeProjection(input.externalId);
            return withLibraryTransaction(pool, async connection => {
                await assertIdentitySchema(connection);
                const workId = await resolveWorkIdentityInternal(connection, input.externalId, input.format);
                const [existingRows] = await connection.execute<(RowDataPacket & { id: string })[]>(
                    `SELECT CAST(id AS CHAR) AS id FROM library_entries
                     WHERE user_id = ? AND work_id = ? LIMIT 1 FOR UPDATE`, [userId, workId]
                );

                let entryId = existingRows[0]?.id ?? null;
                if (entryId) {
                    await connection.execute(
                        `UPDATE library_entries SET title = ?, image_url = ?, status = ?
                         WHERE id = ? AND user_id = ?`,
                        [input.title.trim(), input.image.trim(), input.status, entryId, userId]
                    );
                } else {
                    await connection.execute(
                        `INSERT INTO library_entries (user_id, anime_id, work_id, title, image_url, status, is_favorite)
                         VALUES (?, ?, ?, ?, ?, ?, FALSE)
                         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
                        [userId, animeId, workId, input.title.trim(), input.image.trim(), input.status]
                    );
                    const [resolvedRows] = await connection.execute<(RowDataPacket & { id: string })[]>(
                        `SELECT CAST(id AS CHAR) AS id FROM library_entries
                         WHERE user_id = ? AND work_id = ? LIMIT 1 FOR UPDATE`, [userId, workId]
                    );
                    if (!resolvedRows[0]) {
                        const [legacyCollisionRows] = await connection.execute<(RowDataPacket & { work_id: string | null })[]>(
                            `SELECT CAST(work_id AS CHAR) AS work_id FROM library_entries
                             WHERE user_id = ? AND anime_id = ? LIMIT 1 FOR UPDATE`, [userId, animeId]
                        );
                        if (legacyCollisionRows[0]?.work_id) {
                            throw new LibraryWorkError(
                                'El anime_id legacy ya pertenece a otra identidad de proveedor; no se fusionaron las obras.',
                                409,
                                'LEGACY_IDENTITY_COLLISION'
                            );
                        }
                        throw new LibraryWorkError(
                            'El anime coincide con una entrada legacy cuya procedencia no está resuelta; se conserva sin modificar.',
                            409,
                            'LEGACY_IDENTITY_UNRESOLVED'
                        );
                    }
                    entryId = resolvedRows[0].id;
                    await connection.execute(
                        `UPDATE library_entries SET title = ?, image_url = ?, status = ?
                         WHERE id = ? AND user_id = ?`,
                        [input.title.trim(), input.image.trim(), input.status, entryId, userId]
                    );
                }

                if (!entryId) throw new Error('Library entry insert did not produce an ID.');
                const entry = await readEntry(connection, userId, entryId);
                if (!entry) throw new Error('Library entry disappeared before commit.');
                return entry;
            });
        },

        async list(userId: string, filters: LibraryWorkFilters = {}): Promise<LibraryWorkEntry[]> {
            await assertIdentitySchema(pool as unknown as Pick<PoolConnection, 'execute'>);
            const clauses = ['le.user_id = ?'];
            const values: Array<string | number> = [userId];
            if (filters.type === 'UNKNOWN') {
                clauses.push('(le.work_id IS NULL OR w.work_type = ?)');
                values.push(filters.type);
            } else if (filters.type) {
                clauses.push('w.work_type = ?');
                values.push(filters.type);
            }
            if (filters.format) { clauses.push('w.format = ?'); values.push(filters.format); }
            if (filters.status) { clauses.push('le.status = ?'); values.push(filters.status); }
            if (filters.favorite !== undefined) { clauses.push('le.is_favorite = ?'); values.push(filters.favorite ? 1 : 0); }
            const sortColumn = filters.sort === 'createdAt' ? 'le.created_at' : 'le.updated_at';
            const sortOrder = filters.order === 'asc' ? 'ASC' : 'DESC';
            const [rows] = await pool.execute<Row[]>(
                `${selectLibraryEntries} WHERE ${clauses.join(' AND ')} ORDER BY ${sortColumn} ${sortOrder}, le.id ${sortOrder}, e.id ASC`,
                values
            );
            return mapRows(rows);
        },

        async get(userId: string, entryId: string): Promise<LibraryWorkEntry | null> {
            const executor = pool as unknown as Pick<PoolConnection, 'execute'>;
            await assertIdentitySchema(executor);
            return readEntry(executor, userId, entryId);
        },

        async updateStatus(userId: string, entryId: string, status: LibraryStatus): Promise<LibraryWorkEntry | null> {
            if (!validateStatus(status)) throw new LibraryWorkError('El estado solicitado no es válido.', 400, 'INVALID_LIBRARY_STATUS');
            await assertIdentitySchema(pool as unknown as Pick<PoolConnection, 'execute'>);
            await updateEntryStatus(pool, userId, entryId, status);
            return readEntry(pool as unknown as Pick<PoolConnection, 'execute'>, userId, entryId);
        },

        async updateProgress(userId: string, entryId: string, progressCount?: number, volumesRead?: number | null): Promise<LibraryWorkEntry | null> {
            if (progressCount === undefined && volumesRead === undefined) {
                throw new LibraryWorkError('Indica al menos un campo de progreso para actualizar.', 400, 'INVALID_PROGRESS');
            }
            if (progressCount !== undefined) validateProgressValue(progressCount, 'progressCount');
            if (volumesRead !== undefined && volumesRead !== null) validateProgressValue(volumesRead, 'volumesRead');
            await assertIdentitySchema(pool as unknown as Pick<PoolConnection, 'execute'>);
            const [rows] = await pool.execute<(RowDataPacket & { work_id: string | null; work_type: WorkType | null })[]>(
                'SELECT CAST(le.work_id AS CHAR) AS work_id, w.work_type FROM library_entries le LEFT JOIN works w ON w.id = le.work_id WHERE le.id = ? AND le.user_id = ?',
                [entryId, userId]
            );
            const owned = rows[0];
            if (!owned) return null;
            if (!owned.work_id) {
                throw new LibraryWorkError('No se puede actualizar el progreso hasta resolver la identidad de esta entrada.', 409, 'WORK_IDENTITY_UNRESOLVED');
            }
            if (!owned.work_type || owned.work_type === 'UNKNOWN') {
                throw new LibraryWorkError('No se puede determinar el tipo de esta obra.', 409, 'WORK_TYPE_UNRESOLVED');
            }
            if (owned.work_type !== 'ANIME' && owned.work_type !== 'MANGA') {
                throw new LibraryWorkError('El tipo de obra no admite progreso.', 409, 'WORK_TYPE_UNSUPPORTED');
            }
            if (owned.work_type === 'ANIME' && volumesRead !== undefined) {
                throw new LibraryWorkError('Los volúmenes solo se admiten para obras de lectura.', 400, 'VOLUMES_NOT_SUPPORTED');
            }
            await updateEntryProgress(pool, userId, entryId, progressCount, volumesRead);
            return readEntry(pool as unknown as Pick<PoolConnection, 'execute'>, userId, entryId);
        },

        async updateRating(userId: string, entryId: string, personalScore: number | null): Promise<LibraryWorkEntry | null> {
            if (personalScore !== null && (!Number.isInteger(personalScore) || personalScore < 1 || personalScore > 10)) {
                throw new LibraryWorkError('La puntuación debe ser un entero entre 1 y 10, o null para quitarla.', 400, 'INVALID_PERSONAL_SCORE');
            }
            await assertIdentitySchema(pool as unknown as Pick<PoolConnection, 'execute'>);
            const [rows] = await pool.execute<(RowDataPacket & { work_id: string | null; work_type: WorkType | null })[]>(
                'SELECT CAST(le.work_id AS CHAR) AS work_id, w.work_type FROM library_entries le LEFT JOIN works w ON w.id = le.work_id WHERE le.id = ? AND le.user_id = ?',
                [entryId, userId]
            );
            const owned = rows[0];
            if (!owned) return null;
            if (!owned.work_id || !owned.work_type || owned.work_type === 'UNKNOWN') {
                throw new LibraryWorkError('No se puede puntuar esta entrada hasta resolver su identidad y tipo de obra.', 409, 'WORK_IDENTITY_UNRESOLVED');
            }
            await updateEntryPersonalScore(pool, userId, entryId, personalScore);
            return readEntry(pool as unknown as Pick<PoolConnection, 'execute'>, userId, entryId);
        },

        async setFavorite(userId: string, entryId: string, favorite: boolean): Promise<LibraryWorkEntry | null> {
            await assertIdentitySchema(pool as unknown as Pick<PoolConnection, 'execute'>);
            await setEntryFavorite(pool, userId, entryId, favorite);
            return readEntry(pool as unknown as Pick<PoolConnection, 'execute'>, userId, entryId);
        },

        async remove(userId: string, entryId: string): Promise<boolean> {
            await assertIdentitySchema(pool as unknown as Pick<PoolConnection, 'execute'>);
            return deleteLibraryEntry(pool, userId, entryId);
        }
    };
}

export type LibraryWorkService = ReturnType<typeof createLibraryWorkService>;
