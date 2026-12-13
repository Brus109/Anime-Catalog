import { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { dbPool } from "./authService";

export const LIBRARY_STATUSES = ["want_to_watch", "watched", "watching", "dropped"] as const;
export type LibraryStatus = typeof LIBRARY_STATUSES[number];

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

export async function listLibrary(userId: string) {
    const [rows] = await dbPool.execute<LibraryRow[]>(
        `SELECT id, anime_id, title, image_url, status, created_at, updated_at
         FROM library_entries
         WHERE user_id = ?
         ORDER BY updated_at DESC`,
        [userId]
    );

    return rows.map(mapEntry);
}

export async function addToLibrary(
    userId: string,
    anime: { animeId: number; title: string; image: string; status: LibraryStatus }
) {
    await dbPool.execute<ResultSetHeader>(
        `INSERT INTO library_entries (user_id, anime_id, title, image_url, status)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            title = VALUES(title), image_url = VALUES(image_url), status = VALUES(status)`,
        [userId, anime.animeId, anime.title, anime.image, anime.status]
    );

    const [rows] = await dbPool.execute<LibraryRow[]>(
        `SELECT id, anime_id, title, image_url, status, created_at, updated_at
         FROM library_entries WHERE user_id = ? AND anime_id = ? LIMIT 1`,
        [userId, anime.animeId]
    );

    return rows[0] ? mapEntry(rows[0]) : null;
}

export async function updateLibraryStatus(userId: string, animeId: number, status: LibraryStatus) {
    const [result] = await dbPool.execute<ResultSetHeader>(
        "UPDATE library_entries SET status = ? WHERE user_id = ? AND anime_id = ?",
        [status, userId, animeId]
    );

    if (result.affectedRows === 0) {
        return null;
    }

    const [rows] = await dbPool.execute<LibraryRow[]>(
        `SELECT id, anime_id, title, image_url, status, created_at, updated_at
         FROM library_entries WHERE user_id = ? AND anime_id = ? LIMIT 1`,
        [userId, animeId]
    );

    return rows[0] ? mapEntry(rows[0]) : null;
}

export async function removeFromLibrary(userId: string, animeId: number) {
    const [result] = await dbPool.execute<ResultSetHeader>(
        "DELETE FROM library_entries WHERE user_id = ? AND anime_id = ?",
        [userId, animeId]
    );

    return result.affectedRows > 0;
}
