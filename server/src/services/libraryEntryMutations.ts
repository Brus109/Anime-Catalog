import { ResultSetHeader, Pool } from 'mysql2/promise';

export interface LibraryMutationExecutor {
    execute: Pool['execute'];
}

export async function updateEntryStatus(
    executor: LibraryMutationExecutor,
    userId: string,
    entryId: string | number,
    status: string
): Promise<boolean> {
    const [result] = await executor.execute<ResultSetHeader>(
        'UPDATE library_entries SET status = ? WHERE id = ? AND user_id = ?',
        [status, entryId, userId]
    );
    return result.affectedRows > 0;
}

export async function updateEntryProgress(
    executor: LibraryMutationExecutor,
    userId: string,
    entryId: string | number,
    progressCount: number | undefined,
    volumesRead?: number | null
): Promise<boolean> {
    if (progressCount === undefined && volumesRead === undefined) {
        throw new Error('At least one library progress field must be provided.');
    }
    const [result] = progressCount !== undefined && volumesRead !== undefined
        ? await executor.execute<ResultSetHeader>(
            'UPDATE library_entries SET progress_count = ?, volumes_read = ? WHERE id = ? AND user_id = ?',
            [progressCount, volumesRead, entryId, userId]
        )
        : progressCount !== undefined
            ? await executor.execute<ResultSetHeader>(
                'UPDATE library_entries SET progress_count = ? WHERE id = ? AND user_id = ?',
                [progressCount, entryId, userId]
            )
            : await executor.execute<ResultSetHeader>(
                'UPDATE library_entries SET volumes_read = ? WHERE id = ? AND user_id = ?',
                [volumesRead ?? null, entryId, userId]
            );
    return result.affectedRows > 0;
}

export async function updateEntryPersonalScore(
    executor: LibraryMutationExecutor,
    userId: string,
    entryId: string | number,
    personalScore: number | null
): Promise<boolean> {
    const [result] = await executor.execute<ResultSetHeader>(
        'UPDATE library_entries SET personal_score = ? WHERE id = ? AND user_id = ?',
        [personalScore, entryId, userId]
    );
    return result.affectedRows > 0;
}

export async function setEntryFavorite(
    executor: LibraryMutationExecutor,
    userId: string,
    entryId: string | number,
    favorite: boolean
): Promise<boolean> {
    const [result] = await executor.execute<ResultSetHeader>(
        'UPDATE library_entries SET is_favorite = ? WHERE id = ? AND user_id = ?',
        [favorite ? 1 : 0, entryId, userId]
    );
    return result.affectedRows > 0;
}

export async function deleteLibraryEntry(
    executor: LibraryMutationExecutor,
    userId: string,
    entryId: string | number
): Promise<boolean> {
    const [result] = await executor.execute<ResultSetHeader>(
        'DELETE FROM library_entries WHERE id = ? AND user_id = ?',
        [entryId, userId]
    );
    return result.affectedRows > 0;
}
