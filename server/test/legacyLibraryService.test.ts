import assert from 'node:assert/strict';
import test from 'node:test';
import { LegacyLibraryPool, createLegacyLibraryService } from '../src/services/libraryService';

test('legacy library uses only original-schema columns before identity migrations', async () => {
    const statements: string[] = [];
    const rows = new Map<string, Record<string, unknown>>();
    let nextId = 1;
    const pool = {
        async execute(sql: string, values: unknown[] = []) {
            statements.push(sql);
            if (sql.includes('INFORMATION_SCHEMA.COLUMNS') || sql.includes('INFORMATION_SCHEMA.TABLES')) {
                return [[], undefined];
            }
            if (sql.startsWith('INSERT INTO library_entries')) {
                const id = String(nextId++);
                const [userId, animeId, title, image, status] = values;
                rows.set(`${userId}:${animeId}`, {
                    id: Number(id), anime_id: Number(animeId), title, image_url: image, status,
                    created_at: new Date('2026-01-01T00:00:00.000Z'), updated_at: new Date('2026-01-01T00:00:00.000Z')
                });
                return [{ affectedRows: 1 }, undefined];
            }
            if (sql.includes('SELECT id, anime_id, title, image_url, status')) {
                if (sql.includes('ORDER BY updated_at')) {
                    return [[...rows.entries()].filter(([key]) => key.startsWith(`${values[0]}:`)).map(([, row]) => row), undefined];
                }
                if (sql.includes('AND id = ?')) {
                    const found = [...rows.values()].find(row => row.id === Number(values[1]));
                    return [[...(found ? [found] : [])], undefined];
                }
                const found = rows.get(`${values[0]}:${values[1]}`);
                return [[...(found ? [found] : [])], undefined];
            }
            if (sql.startsWith('SELECT id FROM library_entries')) {
                const found = [...rows.values()].find(row => row.anime_id === Number(values[1]));
                return [[...(found ? [{ id: found.id }] : [])], undefined];
            }
            if (sql.startsWith('UPDATE library_entries SET status')) {
                const found = [...rows.values()].find(row => row.id === Number(values[1]));
                if (found) found.status = values[0];
                return [{ affectedRows: found ? 1 : 0 }, undefined];
            }
            if (sql.startsWith('DELETE FROM library_entries')) {
                const found = [...rows.entries()].find(([, row]) => row.id === Number(values[0]));
                if (found) rows.delete(found[0]);
                return [{ affectedRows: found ? 1 : 0 }, undefined];
            }
            return [[], undefined];
        },
        async getConnection() { throw new Error('The original-schema legacy path must not open an identity transaction.'); }
    } as unknown as LegacyLibraryPool;
    const service = createLegacyLibraryService(pool, { id: 'anilist', supportedTypes: new Set(['ANIME']) });

    const created = await service.addToLibrary('user-a', {
        animeId: 5114, title: 'Legacy anime', image: 'legacy-cover', status: 'watching'
    });
    assert.equal(created?.animeId, 5114);
    assert.equal((await service.listLibrary('user-a')).length, 1);
    const updated = await service.updateLibraryStatus('user-a', 5114, 'watched');
    assert.equal(updated?.status, 'watched');
    assert.equal(await service.removeFromLibrary('user-a', 5114), true);
    assert.ok(statements.some(sql => sql.startsWith('SELECT id, anime_id')));
    assert.ok(statements.filter(sql => !/INFORMATION_SCHEMA/i.test(sql)).every(sql => !/\bworks\b|work_id|is_favorite/i.test(sql)),
        'The legacy API must not require identity/favorite schema before migrations.');
});
