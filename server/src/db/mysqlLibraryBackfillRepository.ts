import { createHash } from 'crypto';
import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import {
    AuditOutcome,
    BackfillValidation,
    LibraryBackfillRepository,
    LibrarySource,
    LegacyLibraryEntry,
    WorkIdentity
} from './libraryBackfill';

type CountRow = RowDataPacket & { count: number | string };
type IdentityRow = RowDataPacket & {
    work_id: string | number;
    work_type: string;
    provider: string;
    content_type: string;
    external_id: string;
};

export class MysqlLibraryBackfillRepository implements LibraryBackfillRepository {
    constructor(private readonly connection: PoolConnection, private readonly runId: string) {}

    async beginBatch(readOnly: boolean) {
        await this.connection.query(readOnly
            ? 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY'
            : 'START TRANSACTION'
        );
    }

    async commitBatch() { await this.connection.commit(); }
    async rollbackBatch() { await this.connection.rollback(); }

    async countUsers() {
        const [rows] = await this.connection.query<CountRow[]>('SELECT COUNT(*) AS count FROM users');
        return Number(rows[0]?.count || 0);
    }

    async countEntries() {
        const [rows] = await this.connection.query<CountRow[]>('SELECT COUNT(*) AS count FROM library_entries');
        return Number(rows[0]?.count || 0);
    }

    async countDistinctLegacyIds() {
        const [rows] = await this.connection.query<CountRow[]>(
            'SELECT COUNT(DISTINCT anime_id) AS count FROM library_entries'
        );
        return Number(rows[0]?.count || 0);
    }

    async readBatch(afterId: string, limit: number, forUpdate: boolean): Promise<LegacyLibraryEntry[]> {
        const [rows] = await this.connection.execute<(RowDataPacket & {
            id: string | number;
            anime_id: number;
            work_id: string | number | null;
        })[]>(
            `SELECT id, anime_id, work_id FROM library_entries
             WHERE id > ? ORDER BY id LIMIT ?${forUpdate ? ' FOR UPDATE' : ''}`,
            [afterId, limit]
        );
        return rows.map(row => ({
            id: String(row.id),
            animeId: Number(row.anime_id),
            workId: row.work_id === null ? null : String(row.work_id)
        }));
    }

    async inspectWork(workId: string): Promise<WorkIdentity[]> {
        const [rows] = await this.connection.execute<IdentityRow[]>(
            `SELECT w.id AS work_id, w.work_type, e.provider, e.content_type, e.external_id
             FROM works w LEFT JOIN work_external_ids e ON e.work_id = w.id WHERE w.id = ?`,
            [workId]
        );
        return rows.filter(row => row.provider !== null).map(row => ({
            workId: String(row.work_id),
            workType: row.work_type,
            provider: row.provider,
            contentType: row.content_type,
            externalId: row.external_id
        }));
    }

    async findExternal(provider: string, contentType: string, externalId: string): Promise<WorkIdentity | null> {
        const [rows] = await this.connection.execute<IdentityRow[]>(
            `SELECT w.id AS work_id, w.work_type, e.provider, e.content_type, e.external_id
             FROM work_external_ids e JOIN works w ON w.id = e.work_id
             WHERE e.provider = ? AND e.content_type = ? AND e.external_id = ? LIMIT 1`,
            [provider, contentType, externalId]
        );
        const row = rows[0];
        return row ? {
            workId: String(row.work_id),
            workType: row.work_type,
            provider: row.provider,
            contentType: row.content_type,
            externalId: row.external_id
        } : null;
    }

    async createWork(workType: 'ANIME') {
        const [result] = await this.connection.execute<ResultSetHeader>(
            "INSERT INTO works (work_type, format) VALUES (?, NULL)", [workType]
        );
        return String(result.insertId);
    }

    async ensureExternal(workId: string, source: LibrarySource) {
        await this.connection.execute(
            `INSERT INTO work_external_ids (work_id, provider, content_type, external_id)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE external_id = VALUES(external_id)`,
            [workId, source.provider, source.contentType, source.externalId]
        );
        const identity = await this.findExternal(source.provider, source.contentType, source.externalId);
        if (!identity) throw new Error('External identity insert did not produce a resolvable record.');

        if (identity.workId !== workId) {
            await this.connection.execute(
                `DELETE FROM works WHERE id = ?
                 AND NOT EXISTS (SELECT 1 FROM work_external_ids WHERE work_id = ?)
                 AND NOT EXISTS (SELECT 1 FROM library_entries WHERE work_id = ?)`,
                [workId, workId, workId]
            );
        }
        return identity.workId;
    }

    async assignWork(entryId: string, workId: string) {
        const [result] = await this.connection.execute<ResultSetHeader>(
            'UPDATE library_entries SET work_id = ?, updated_at = updated_at WHERE id = ? AND work_id IS NULL',
            [workId, entryId]
        );
        return result.affectedRows === 1;
    }

    async recordAudit(entryId: string, workId: string | null, source: LibrarySource | null, outcome: AuditOutcome, detail: string | null) {
        await this.connection.execute(
            `INSERT INTO library_identity_backfill_entries
                (run_id, library_entry_id, work_id, provider, content_type, external_id, outcome, detail)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)` ,
            [this.runId, entryId, workId, source?.provider ?? null, source?.contentType ?? null,
                source?.externalId ?? null, outcome, detail]
        );
    }

    async beginRun(runId: string) {
        await this.connection.execute(
            `UPDATE library_identity_backfill_runs
             SET status = 'FAILED', completed_at = CURRENT_TIMESTAMP,
                 error_message = 'Marked interrupted by a subsequent run.'
             WHERE status = 'RUNNING'`
        );
        await this.connection.execute(
            'INSERT INTO library_identity_backfill_runs (id, status) VALUES (?, \'RUNNING\')', [runId]
        );
    }

    async finishRun(runId: string, status: 'COMPLETED' | 'FAILED', summary: unknown, error?: string) {
        await this.connection.execute(
            `UPDATE library_identity_backfill_runs
             SET status = ?, completed_at = CURRENT_TIMESTAMP, summary_json = ?, error_message = ?
             WHERE id = ?`,
            [status, JSON.stringify(summary), error ?? null, runId]
        );
    }

    async validation(): Promise<BackfillValidation> {
        const [totals] = await this.connection.query<(RowDataPacket & {
            users: number | string;
            entries: number | string;
            null_work_ids: number | string;
            orphan_work_ids: number | string;
            mismatched_work_types: number | string;
            duplicate_external_ids: number | string;
        })[]>(`
            SELECT
                (SELECT COUNT(*) FROM users) AS users,
                (SELECT COUNT(*) FROM library_entries) AS entries,
                (SELECT COUNT(*) FROM library_entries WHERE work_id IS NULL) AS null_work_ids,
                (SELECT COUNT(*) FROM library_entries le LEFT JOIN works w ON w.id = le.work_id
                 WHERE le.work_id IS NOT NULL AND w.id IS NULL) AS orphan_work_ids,
                (SELECT COUNT(*) FROM library_entries le JOIN works w ON w.id = le.work_id
                 WHERE w.work_type <> 'ANIME' OR NOT EXISTS (
                    SELECT 1 FROM work_external_ids e
                    WHERE e.work_id = w.id AND e.content_type = w.work_type
                 )) AS mismatched_work_types,
                (SELECT COUNT(*) FROM (
                    SELECT provider, content_type, external_id FROM work_external_ids
                    GROUP BY provider, content_type, external_id HAVING COUNT(*) > 1
                 ) duplicates) AS duplicate_external_ids
        `);
        const [statuses] = await this.connection.query<(RowDataPacket & { status: string; count: number | string })[]>(
            'SELECT status, COUNT(*) AS count FROM library_entries GROUP BY status ORDER BY status'
        );
        const legacyDataFingerprint = await this.legacyDataFingerprint();
        const totalsRow = totals[0]!;
        return {
            users: Number(totalsRow.users),
            entries: Number(totalsRow.entries),
            byStatus: Object.fromEntries(statuses.map(row => [row.status, Number(row.count)])),
            legacyDataFingerprint,
            nullWorkIds: Number(totalsRow.null_work_ids),
            orphanWorkIds: Number(totalsRow.orphan_work_ids),
            mismatchedWorkTypes: Number(totalsRow.mismatched_work_types),
            duplicateExternalIds: Number(totalsRow.duplicate_external_ids)
        };
    }

    private async legacyDataFingerprint() {
        const hash = createHash('sha256');
        let afterId = '0';
        while (true) {
            const [rows] = await this.connection.execute<(RowDataPacket & {
                id: string | number;
                user_id: string;
                anime_id: number;
                title: string;
                image_url: string;
                status: string;
                created_at: Date | string;
                updated_at: Date | string;
            })[]>(
                `SELECT id, user_id, anime_id, title, image_url, status, created_at, updated_at
                 FROM library_entries WHERE id > ? ORDER BY id LIMIT 500`, [afterId]
            );
            for (const row of rows) {
                const createdAt = row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at;
                const updatedAt = row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at;
                hash.update(JSON.stringify([
                    String(row.id), row.user_id, Number(row.anime_id), row.title, row.image_url,
                    row.status, createdAt, updatedAt
                ]));
                hash.update('\n');
                afterId = String(row.id);
            }
            if (rows.length < 500) break;
        }
        return hash.digest('hex');
    }
}
