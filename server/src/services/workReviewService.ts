import { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { ExternalId, WorkType } from '../types/work';
import { SaveWorkReviewInput, WorkReview } from '../types/review';
import { LibraryWorkError, resolveWorkIdentity } from './libraryWorkService';

export class WorkReviewError extends Error {
    constructor(message: string, readonly statusCode: number, readonly code: string) {
        super(message);
        this.name = 'WorkReviewError';
    }
}

export interface WorkReviewService {
    get(userId: string, externalId: ExternalId): Promise<WorkReview | null>;
    save(userId: string, externalId: ExternalId, input: SaveWorkReviewInput): Promise<WorkReview>;
    remove(userId: string, externalId: ExternalId): Promise<boolean>;
}

type ReviewRow = RowDataPacket & {
    id: string; provider: string; content_type: WorkType; external_id: string; body: string;
    contains_spoilers: number; created_at: Date | string; updated_at: Date | string;
};
type IdentityRow = RowDataPacket & { work_id: string; work_type: WorkType };

function mapReview(row: ReviewRow): WorkReview {
    return {
        id: String(row.id),
        externalId: { provider: row.provider, contentType: row.content_type, value: row.external_id },
        body: row.body,
        containsSpoilers: Boolean(row.contains_spoilers),
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString()
    };
}

export function validateReviewIdentity(externalId: ExternalId, allowedProvider: string, supportedTypes: ReadonlySet<WorkType>): void {
    if (!externalId || typeof externalId.provider !== 'string' || externalId.provider !== allowedProvider
        || !/^[a-z0-9_-]{1,64}$/.test(externalId.provider)) {
        throw new WorkReviewError('La fuente de esta obra no está disponible para reseñas.', 404, 'PROVIDER_NOT_AVAILABLE');
    }
    if ((externalId.contentType !== 'ANIME' && externalId.contentType !== 'MANGA') || !supportedTypes.has(externalId.contentType)) {
        throw new WorkReviewError('El tipo de obra no está disponible para reseñas.', 400, 'INVALID_CONTENT_TYPE');
    }
    if (typeof externalId.value !== 'string' || !externalId.value.trim() || externalId.value.length > 128 || externalId.value !== externalId.value.trim()) {
        throw new WorkReviewError('El identificador externo no es válido.', 400, 'INVALID_EXTERNAL_ID');
    }
}

export function validateReviewInput(input: unknown): SaveWorkReviewInput {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new WorkReviewError('El contenido de la reseña no es válido.', 400, 'INVALID_REVIEW');
    }
    const candidate = input as Record<string, unknown>;
    if (Object.keys(candidate).some(key => key !== 'body' && key !== 'containsSpoilers')) {
        throw new WorkReviewError('La solicitud contiene campos no admitidos.', 400, 'INVALID_REVIEW');
    }
    if (typeof candidate.body !== 'string') {
        throw new WorkReviewError('La reseña debe ser texto.', 400, 'INVALID_REVIEW_BODY');
    }
    const body = candidate.body.trim();
    if (!body || Array.from(body).length > 5000) {
        throw new WorkReviewError('La reseña debe tener entre 1 y 5000 caracteres.', 400, 'INVALID_REVIEW_BODY');
    }
    if (typeof candidate.containsSpoilers !== 'boolean') {
        throw new WorkReviewError('Indica si la reseña contiene spoilers.', 400, 'INVALID_SPOILER_FLAG');
    }
    return { body, containsSpoilers: candidate.containsSpoilers };
}

export function createWorkReviewService(
    pool: Pick<Pool, 'getConnection'>,
    options: { providerId: string; supportedTypes: ReadonlySet<WorkType> }
): WorkReviewService {
    async function resolveExisting(connection: PoolConnection, externalId: ExternalId): Promise<string | null> {
        const [rows] = await connection.execute<IdentityRow[]>(
            `SELECT CAST(e.work_id AS CHAR) AS work_id, w.work_type
             FROM work_external_ids e JOIN works w ON w.id = e.work_id
             WHERE e.provider = ? AND e.content_type = ? AND e.external_id = ? LIMIT 1`,
            [externalId.provider, externalId.contentType, externalId.value]
        );
        const row = rows[0];
        if (!row) return null;
        if (row.work_type !== externalId.contentType) {
            throw new WorkReviewError('La identidad externa está asociada a un tipo de obra incompatible.', 409, 'IDENTITY_TYPE_CONFLICT');
        }
        return row.work_id;
    }

    async function find(userId: string, externalId: ExternalId): Promise<WorkReview | null> {
        const connection = await pool.getConnection();
        try {
            const workId = await resolveExisting(connection, externalId);
            if (!workId) return null;
            const [rows] = await connection.execute<ReviewRow[]>(
                `SELECT CAST(r.id AS CHAR) AS id, e.provider, e.content_type, e.external_id,
                        r.body, r.contains_spoilers, r.created_at, r.updated_at
                 FROM work_reviews r
                 JOIN work_external_ids e ON e.work_id = r.work_id
                 WHERE r.user_id = ? AND r.work_id = ?
                   AND e.provider = ? AND e.content_type = ? AND e.external_id = ? LIMIT 1`,
                [userId, workId, externalId.provider, externalId.contentType, externalId.value]
            );
            return rows[0] ? mapReview(rows[0]) : null;
        } finally {
            connection.release();
        }
    }

    return {
        async get(userId, externalId) {
            validateReviewIdentity(externalId, options.providerId, options.supportedTypes);
            return find(userId, externalId);
        },
        async save(userId, externalId, input) {
            validateReviewIdentity(externalId, options.providerId, options.supportedTypes);
            const validInput = validateReviewInput(input);
            const connection = await pool.getConnection();
            try {
                await connection.beginTransaction();
                // This reuses the existing provider/type/ID resolver; no provider metadata is fetched or stored.
                const workId = await resolveWorkIdentity(connection, externalId, null);
                await connection.execute(
                    `INSERT INTO work_reviews (user_id, work_id, body, contains_spoilers)
                     VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE body = VALUES(body), contains_spoilers = VALUES(contains_spoilers), updated_at = CURRENT_TIMESTAMP(3)`,
                    [userId, workId, validInput.body, validInput.containsSpoilers]
                );
                const [rows] = await connection.execute<ReviewRow[]>(
                    `SELECT CAST(r.id AS CHAR) AS id, e.provider, e.content_type, e.external_id,
                            r.body, r.contains_spoilers, r.created_at, r.updated_at
                     FROM work_reviews r JOIN work_external_ids e ON e.work_id = r.work_id
                     WHERE r.user_id = ? AND r.work_id = ?
                       AND e.provider = ? AND e.content_type = ? AND e.external_id = ? LIMIT 1`,
                    [userId, workId, externalId.provider, externalId.contentType, externalId.value]
                );
                if (!rows[0]) throw new Error('Review upsert completed without returning the saved review.');
                await connection.commit();
                return mapReview(rows[0]);
            } catch (error) {
                await connection.rollback();
                if (error instanceof LibraryWorkError) {
                    throw new WorkReviewError(error.message, error.statusCode, error.code);
                }
                throw error;
            } finally {
                connection.release();
            }
        },
        async remove(userId, externalId) {
            validateReviewIdentity(externalId, options.providerId, options.supportedTypes);
            const connection = await pool.getConnection();
            try {
                const workId = await resolveExisting(connection, externalId);
                if (!workId) return false;
                const [result] = await connection.execute(
                    'DELETE FROM work_reviews WHERE user_id = ? AND work_id = ?', [userId, workId]
                );
                return (result as { affectedRows?: number }).affectedRows === 1;
            } finally {
                connection.release();
            }
        }
    };
}
