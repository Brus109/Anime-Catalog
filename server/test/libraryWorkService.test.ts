import assert from 'node:assert/strict';
import test from 'node:test';
import { PoolConnection } from 'mysql2/promise';
import { createLibraryWorkService, LibraryWorkPool, resolveWorkIdentity } from '../src/services/libraryWorkService';

type FakeEntry = { id: string; userId: string; animeId: number | null; workId: string | null; title: string; image: string; status: string; favorite: number; progressCount: number; volumesRead: number | null; personalScore: number | null };

class IdentityConnection {
    nextWorkId = 100;
    nextEntryId = 1;
    lastInsertId = 0;
    works = new Map<string, string>();
    external = new Map<string, string>();
    entries = new Map<string, FakeEntry>();
    formats = new Map<string, string | null>();
    statements: string[] = [];
    began = 0;
    committed = 0;
    rolledBack = 0;
    released = 0;
    failLibraryInsert = false;
    identitySchemaReady = true;
    deadlockOnExternalInsert: Error | null = null;
    private snapshot: { works: Map<string, string>; external: Map<string, string>; entries: Map<string, FakeEntry>; formats: Map<string, string | null> } | null = null;

    private key(provider: string, type: string, id: string) { return `${provider}\0${type}\0${id}`; }

    async beginTransaction() {
        this.began++;
        this.snapshot = { works: new Map(this.works), external: new Map(this.external), entries: new Map(this.entries), formats: new Map(this.formats) };
    }
    async commit() { this.committed++; this.snapshot = null; }
    async rollback() {
        this.rolledBack++;
        if (this.snapshot) {
            this.works = this.snapshot.works;
            this.external = this.snapshot.external;
            this.entries = this.snapshot.entries;
            this.formats = this.snapshot.formats;
        }
        this.snapshot = null;
    }
    release() { this.released++; }

    async execute<T>(sql: string, values: unknown[] = []): Promise<[T, unknown]> {
        this.statements.push(sql);
        if (sql.includes("column_name = 'personal_score'")) return [[{
            column_name: 'personal_score', column_type: 'tinyint unsigned', is_nullable: 'YES', column_default: null
        }] as T, undefined];
        if (sql.includes("column_name = 'is_favorite'")) return [[{
            column_name: 'is_favorite', column_type: 'tinyint(1)', is_nullable: 'NO', column_default: '0'
        }] as T, undefined];
        if (sql.includes("column_name IN ('progress_count', 'volumes_read')")) return [[
            { column_name: 'progress_count', column_type: 'int unsigned', is_nullable: 'NO', column_default: '0' },
            { column_name: 'volumes_read', column_type: 'int unsigned', is_nullable: 'YES', column_default: null }
        ] as T, undefined];
        if (sql.includes('information_schema.columns')) return [[
            { column_name: 'anime_id', is_nullable: this.identitySchemaReady ? 'YES' : 'NO', column_type: 'int unsigned' },
            { column_name: 'work_id', is_nullable: 'YES', column_type: 'bigint unsigned' }
        ] as T, undefined];
        if (sql.includes('information_schema.statistics')) return [[
            { index_name: 'uq_library_user_anime', non_unique: 0, seq_in_index: 1, column_name: 'user_id', sub_part: null },
            { index_name: 'uq_library_user_anime', non_unique: 0, seq_in_index: 2, column_name: 'anime_id', sub_part: null },
            { index_name: 'uq_library_user_work', non_unique: 0, seq_in_index: 1, column_name: 'user_id', sub_part: null },
            { index_name: 'uq_library_user_work', non_unique: 0, seq_in_index: 2, column_name: 'work_id', sub_part: null }
        ] as T, undefined];
        if (sql.includes('information_schema.key_column_usage')) return [[{
            constraint_name: 'fk_library_entries_work_identity', column_name: 'work_id',
            referenced_table_name: 'works', referenced_column_name: 'id',
            delete_rule: 'RESTRICT', update_rule: 'NO ACTION', engine: 'InnoDB'
        }] as T, undefined];
        if (sql.includes('information_schema.check_constraints')) return [[{
            check_clause: sql.includes('chk_library_personal_score_range')
                ? '((`personal_score` is null) or (`personal_score` between 1 and 10))'
                : sql.includes('chk_library_volumes_require_work_identity')
                ? '(`volumes_read` is null or `work_id` is not null)'
                : '((`anime_id` is not null) or (`work_id` is not null))'
        }] as T, undefined];
        if (sql.startsWith('INSERT INTO works')) {
            const id = this.nextWorkId++;
            this.lastInsertId = id;
            this.works.set(String(id), String(values[0]));
            this.formats.set(String(id), values[1] === null ? null : String(values[1]));
            return [{ insertId: id } as T, undefined];
        }
        if (sql.includes('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id')) {
            return [[{ id: String(this.lastInsertId) }] as T, undefined];
        }
        if (sql.includes('INSERT INTO work_external_ids')) {
            if (this.deadlockOnExternalInsert) {
                const deadlock = this.deadlockOnExternalInsert;
                this.deadlockOnExternalInsert = null;
                throw deadlock;
            }
            const [workId, provider, contentType, externalId] = values.map(String);
            const key = this.key(provider!, contentType!, externalId!);
            if (!this.external.has(key)) this.external.set(key, workId!);
            return [{} as T, undefined];
        }
        if (sql.includes('FROM work_external_ids e JOIN works w')) {
            const [provider, type, id] = values.map(String);
            const workId = this.external.get(this.key(provider!, type!, id!));
            return [[...(workId ? [{ work_id: workId, work_type: this.works.get(workId) }] : [])] as T, undefined];
        }
        if (sql.startsWith('DELETE FROM works')) {
            const workId = String(values[0]);
            this.works.delete(workId);
            return [{} as T, undefined];
        }
        if (sql.includes('SELECT CAST(id AS CHAR) AS id FROM library_entries')) {
            const entry = [...this.entries.values()].find(row => row.userId === String(values[0]) && row.workId === String(values[1]));
            return [[...(entry ? [{ id: entry.id }] : [])] as T, undefined];
        }
        if (sql.includes('SELECT CAST(work_id AS CHAR) AS work_id FROM library_entries')) {
            const entry = [...this.entries.values()].find(row => row.userId === String(values[0]) && row.animeId === Number(values[1]));
            return [[...(entry ? [{ work_id: entry.workId }] : [])] as T, undefined];
        }
        if (sql.startsWith('INSERT INTO library_entries') && this.failLibraryInsert) {
            throw new Error('simulated library insert failure');
        }
        if (sql.startsWith('INSERT INTO library_entries')) {
            const [userId, animeId, workId, title, image, status] = values;
            let entry = [...this.entries.values()].find(row => row.userId === String(userId) && row.workId === String(workId));
            if (!entry) {
                entry = {
                    id: String(this.nextEntryId++), userId: String(userId), animeId: animeId === null ? null : Number(animeId),
                    workId: String(workId), title: String(title), image: String(image), status: String(status), favorite: 0, progressCount: 0, volumesRead: null, personalScore: null
                };
                this.entries.set(entry.id, entry);
            }
            return [{ insertId: Number(entry.id) } as T, undefined];
        }
        if (sql.startsWith('UPDATE library_entries SET title =')) {
            const entry = this.entries.get(String(values[3]));
            if (entry && entry.userId === String(values[4])) {
                entry.title = String(values[0]); entry.image = String(values[1]); entry.status = String(values[2]);
            }
            return [{} as T, undefined];
        }
        if (sql.startsWith('UPDATE library_entries SET status =')) {
            const entry = this.entries.get(String(values[1]));
            if (entry && entry.userId === String(values[2])) entry.status = String(values[0]);
            return [{ affectedRows: entry && entry.userId === String(values[2]) ? 1 : 0 } as T, undefined];
        }
        if (sql.startsWith('UPDATE library_entries SET is_favorite =')) {
            const entry = this.entries.get(String(values[1]));
            if (entry && entry.userId === String(values[2])) entry.favorite = Number(values[0]);
            return [{ affectedRows: entry && entry.userId === String(values[2]) ? 1 : 0 } as T, undefined];
        }
        if (sql.startsWith('UPDATE library_entries SET progress_count = ?, volumes_read = ?')) {
            const entry = this.entries.get(String(values[2]));
            if (entry && entry.userId === String(values[3])) {
                entry.progressCount = Number(values[0]); entry.volumesRead = values[1] === null ? null : Number(values[1]);
            }
            return [{ affectedRows: entry && entry.userId === String(values[3]) ? 1 : 0 } as T, undefined];
        }
        if (sql.startsWith('UPDATE library_entries SET progress_count = ?')) {
            const entry = this.entries.get(String(values[1]));
            if (entry && entry.userId === String(values[2])) entry.progressCount = Number(values[0]);
            return [{ affectedRows: entry && entry.userId === String(values[2]) ? 1 : 0 } as T, undefined];
        }
        if (sql.startsWith('UPDATE library_entries SET volumes_read = ?')) {
            const entry = this.entries.get(String(values[1]));
            if (entry && entry.userId === String(values[2])) entry.volumesRead = values[0] === null ? null : Number(values[0]);
            return [{ affectedRows: entry && entry.userId === String(values[2]) ? 1 : 0 } as T, undefined];
        }
        if (sql.startsWith('UPDATE library_entries SET personal_score = ?')) {
            const entry = this.entries.get(String(values[1]));
            if (entry && entry.userId === String(values[2])) entry.personalScore = values[0] === null ? null : Number(values[0]);
            return [{ affectedRows: entry && entry.userId === String(values[2]) ? 1 : 0 } as T, undefined];
        }
        if (sql.startsWith('SELECT CAST(le.work_id AS CHAR) AS work_id')) {
            const entry = this.entries.get(String(values[0]));
            return [[...(entry?.userId === String(values[1]) ? [{ work_id: entry.workId, work_type: entry.workId ? this.works.get(entry.workId) : null }] : [])] as T, undefined];
        }
        if (sql.startsWith('DELETE FROM library_entries')) {
            const entry = this.entries.get(String(values[0]));
            const removed = entry?.userId === String(values[1]);
            if (removed) this.entries.delete(entry!.id);
            return [{ affectedRows: removed ? 1 : 0 } as T, undefined];
        }
        if (sql.includes('FROM library_entries le')) {
            const found = sql.includes('le.id = ?')
                ? [...this.entries.values()].filter(row => row.id === String(values[1]) && row.userId === String(values[0]))
                : [...this.entries.values()].filter(row => row.userId === String(values[0]));
            return [found.map(entry => ({
                id: entry.id, anime_id: entry.animeId, work_id: entry.workId,
                work_type: entry.workId ? this.works.get(entry.workId) : null,
                format: entry.workId ? this.formats.get(entry.workId) ?? null : null,
                external_provider: entry.workId ? 'anilist' : null,
                external_content_type: entry.workId ? this.works.get(entry.workId) : null,
                external_id: entry.workId ? '42' : null,
                title: entry.title, image_url: entry.image, status: entry.status, is_favorite: entry.favorite,
                progress_count: entry.progressCount, volumes_read: entry.volumesRead, personal_score: entry.personalScore,
                created_at: new Date('2026-01-01T00:00:00Z'), updated_at: new Date('2026-01-02T00:00:00Z')
            })) as T, undefined];
        }
        return [{} as T, undefined];
    }
}

function external(provider: string, contentType: 'ANIME' | 'MANGA', value: string) {
    return { provider, contentType, value } as const;
}

test('identity resolution scopes IDs by provider and content type and reuses exact identities', async () => {
    const connection = new IdentityConnection();
    const animeAnilist = await resolveWorkIdentity(connection as unknown as PoolConnection, external('anilist', 'ANIME', '42'));
    const sameAnime = await resolveWorkIdentity(connection as unknown as PoolConnection, external('anilist', 'ANIME', '42'));
    const otherProvider = await resolveWorkIdentity(connection as unknown as PoolConnection, external('myanimelist', 'ANIME', '42'));
    const manga = await resolveWorkIdentity(connection as unknown as PoolConnection, external('anilist', 'MANGA', '42'));

    assert.equal(sameAnime, animeAnilist);
    assert.notEqual(otherProvider, animeAnilist);
    assert.notEqual(manga, animeAnilist);
    assert.equal(connection.external.size, 3);
    assert.equal(connection.works.size, 3);
    assert.ok(connection.statements.some(sql => /LIMIT 1 FOR UPDATE/i.test(sql)),
        'Identity recovery must use a current locking read after the unique-key upsert.');
});

test('library writes commit identity and entry atomically and release the transaction connection', async () => {
    const connection = new IdentityConnection();
    const pool = {
        getConnection: async () => connection
    } as unknown as LibraryWorkPool;
    const service = createLibraryWorkService(pool);

    const entry = await service.add('user-a', {
        externalId: external('anilist', 'ANIME', '5114'),
        title: 'Fixture title',
        image: 'https://fixture.test/cover.jpg',
        status: 'watching'
    });

    assert.equal(entry.workId, '100');
    assert.equal(connection.began, 1);
    assert.equal(connection.committed, 1);
    assert.equal(connection.rolledBack, 0);
    assert.equal(connection.released, 1);
});

test('a library write failure rolls back the newly-created identity and always releases its connection', async () => {
    const connection = new IdentityConnection();
    connection.failLibraryInsert = true;
    const service = createLibraryWorkService({ getConnection: async () => connection } as unknown as LibraryWorkPool);

    await assert.rejects(service.add('user-a', {
        externalId: external('anilist', 'ANIME', '5114'),
        title: 'Fixture title',
        image: 'https://fixture.test/cover.jpg',
        status: 'want_to_watch'
    }), /simulated library insert failure/);
    assert.equal(connection.rolledBack, 1);
    assert.equal(connection.committed, 0);
    assert.equal(connection.released, 1);
    assert.equal(connection.works.size, 0);
    assert.equal(connection.external.size, 0);
});

test('manga identity resolution is representable but legacy library writes reject it explicitly', async () => {
    const connection = new IdentityConnection();
    const service = createLibraryWorkService({ getConnection: async () => connection } as unknown as LibraryWorkPool);
    await assert.rejects(service.add('user-a', {
        externalId: external('anilist', 'MANGA', '987'),
        title: 'Manga fixture', image: 'https://fixture.test/manga.jpg', status: 'want_to_watch'
    }), (error: unknown) => error instanceof Error && 'code' in error && error.code === 'CONTENT_TYPE_NOT_READY');
    assert.equal(connection.began, 0);
});

test('unified writes save manga without legacy IDs and keep same-number provider identities separate', async () => {
    const connection = new IdentityConnection();
    const pool = {
        getConnection: async () => connection,
        execute: connection.execute.bind(connection)
    } as unknown as LibraryWorkPool;
    const options = { supportedTypes: new Set(['ANIME', 'MANGA'] as const) };
    const providerA = createLibraryWorkService(pool, { ...options, providerId: 'provider-a', legacyAnimeProviderId: 'provider-a' });
    const providerB = createLibraryWorkService(pool, { ...options, providerId: 'provider-b', legacyAnimeProviderId: 'provider-b' });

    const first = await providerA.add('user-a', {
        externalId: external('provider-a', 'MANGA', '42'), title: 'Manhwa fixture',
        image: 'https://fixture.test/manhwa.jpg', status: 'watching', format: 'MANHWA'
    });
    const second = await providerB.add('user-a', {
        externalId: external('provider-b', 'MANGA', '42'), title: 'Another manhwa',
        image: 'https://fixture.test/other.jpg', status: 'want_to_watch', format: 'MANHWA'
    });

    assert.equal(first.animeId, null);
    assert.equal(first.type, 'MANGA');
    assert.equal(first.format, 'MANHWA');
    assert.equal(first.resolutionStatus, 'resolved');
    assert.notEqual(first.workId, second.workId, 'Equal external values from different providers stay distinct.');
    assert.equal(connection.entries.size, 2);
});

test('favorite operations are explicit and idempotent, independent of status, and delete only the personal entry', async () => {
    const connection = new IdentityConnection();
    const pool = {
        getConnection: async () => connection,
        execute: connection.execute.bind(connection)
    } as unknown as LibraryWorkPool;
    const service = createLibraryWorkService(pool, {
        providerId: 'anilist', legacyAnimeProviderId: 'anilist', supportedTypes: new Set(['ANIME', 'MANGA'])
    });
    const created = await service.add('user-a', {
        externalId: external('anilist', 'MANGA', '700'), title: 'Fixture manga',
        image: 'https://fixture.test/manga.jpg', status: 'watched'
    });

    assert.equal(created.favorite, false);
    const favoriteOnce = await service.setFavorite('user-a', created.id, true);
    const favoriteAgain = await service.setFavorite('user-a', created.id, true);
    assert.equal(favoriteOnce?.favorite, true);
    assert.equal(favoriteAgain?.favorite, true);
    const updated = await service.updateStatus('user-a', created.id, 'dropped');
    assert.equal(updated?.favorite, true);
    assert.equal(updated?.status, 'dropped');
    assert.equal(await service.get('someone-else', created.id), null);

    assert.equal(await service.remove('user-a', created.id), true);
    assert.equal(await service.remove('user-a', created.id), false);
    assert.ok(connection.works.has(created.workId!), 'Deleting a library row does not delete shared work identity.');
    assert.equal(connection.external.size, 1, 'Deleting a library row preserves provider identity mappings.');
});

test('progress updates anime episodes and reading chapters without changing status, favorite, or another user entry', async () => {
    const connection = new IdentityConnection();
    const pool = { getConnection: async () => connection, execute: connection.execute.bind(connection) } as unknown as LibraryWorkPool;
    const service = createLibraryWorkService(pool, { supportedTypes: new Set(['ANIME', 'MANGA']) });
    const anime = await service.add('user-a', {
        externalId: external('anilist', 'ANIME', 'progress-anime'), title: 'Anime', image: 'cover', status: 'watching'
    });
    const manga = await service.add('user-a', {
        externalId: external('anilist', 'MANGA', 'progress-manga'), title: 'Manga', image: 'cover', status: 'want_to_watch'
    });
    await service.setFavorite('user-a', anime.id, true);

    const updatedAnime = await service.updateProgress('user-a', anime.id, 7);
    const updatedManga = await service.updateProgress('user-a', manga.id, 24, 3);
    assert.equal(updatedAnime?.progressCount, 7);
    assert.equal(updatedAnime?.volumesRead, null);
    assert.equal(updatedAnime?.status, 'watching');
    assert.equal(updatedAnime?.favorite, true);
    assert.equal(updatedManga?.progressCount, 24);
    assert.equal(updatedManga?.volumesRead, 3);
    const chaptersOnlyUpdate = await service.updateProgress('user-a', manga.id, 25);
    assert.equal(chaptersOnlyUpdate?.progressCount, 25);
    assert.equal(chaptersOnlyUpdate?.volumesRead, 3, 'Omitting volumesRead preserves its previous personal value.');
    const volumesOnlyUpdate = await service.updateProgress('user-a', manga.id, undefined, 4);
    assert.equal(volumesOnlyUpdate?.progressCount, 25, 'A volumes-only edit leaves chapter progress untouched.');
    assert.equal(volumesOnlyUpdate?.volumesRead, 4);
    assert.equal(updatedManga?.status, 'want_to_watch');
    assert.equal(await service.updateProgress('user-b', anime.id, 99), null);
    assert.equal((await service.get('user-a', anime.id))?.progressCount, 7);
});

test('progress rejects invalid quantities, anime volumes, and unresolved historical identity', async () => {
    const connection = new IdentityConnection();
    const pool = { getConnection: async () => connection, execute: connection.execute.bind(connection) } as unknown as LibraryWorkPool;
    const service = createLibraryWorkService(pool, { supportedTypes: new Set(['ANIME', 'MANGA']) });
    await assert.rejects(service.updateProgress('user-a', 'missing', undefined, undefined), (error: unknown) =>
        typeof error === 'object' && error !== null && 'code' in error && error.code === 'INVALID_PROGRESS');
    const anime = await service.add('user-a', {
        externalId: external('anilist', 'ANIME', 'validation-anime'), title: 'Anime', image: 'cover', status: 'watching'
    });
    for (const invalid of [-1, 1.5, Number.MAX_SAFE_INTEGER, 4_294_967_296]) {
        await assert.rejects(service.updateProgress('user-a', anime.id, invalid), (error: unknown) =>
            typeof error === 'object' && error !== null && 'code' in error && error.code === 'INVALID_PROGRESS');
    }
    await assert.rejects(service.updateProgress('user-a', anime.id, 2, null), (error: unknown) =>
        typeof error === 'object' && error !== null && 'code' in error && error.code === 'VOLUMES_NOT_SUPPORTED');

    connection.entries.set('legacy', {
        id: 'legacy', userId: 'user-a', animeId: 9, workId: null, title: 'Legacy', image: 'cover',
        status: 'watched', favorite: 0, progressCount: 0, volumesRead: null, personalScore: null
    });
    await assert.rejects(service.updateProgress('user-a', 'legacy', 1), (error: unknown) =>
        typeof error === 'object' && error !== null && 'code' in error && error.code === 'WORK_IDENTITY_UNRESOLVED');
    assert.equal((await service.get('user-a', 'legacy'))?.progressCount, 0);

    const unknownType = await service.add('user-a', {
        externalId: external('anilist', 'MANGA', 'unknown-progress-type'), title: 'Unknown type', image: 'cover', status: 'watching'
    });
    connection.works.set(unknownType.workId!, 'UNKNOWN');
    await assert.rejects(service.updateProgress('user-a', unknownType.id, 1), (error: unknown) =>
        typeof error === 'object' && error !== null && 'code' in error && error.code === 'WORK_TYPE_UNRESOLVED');
});

test('personal rating validates 1-10, clears with null, and preserves other personal fields', async () => {
    const connection = new IdentityConnection();
    const pool = { getConnection: async () => connection, execute: connection.execute.bind(connection) } as unknown as LibraryWorkPool;
    const service = createLibraryWorkService(pool, { supportedTypes: new Set(['ANIME', 'MANGA']) });
    const entry = await service.add('user-a', {
        externalId: external('anilist', 'MANGA', 'rated-manga'), title: 'Manga', image: 'cover', status: 'watching'
    });
    await service.setFavorite('user-a', entry.id, true);
    await service.updateProgress('user-a', entry.id, 12, 2);

    const rated = await service.updateRating('user-a', entry.id, 9);
    assert.equal(rated?.personalScore, 9);
    assert.equal(rated?.status, 'watching');
    assert.equal(rated?.favorite, true);
    assert.equal(rated?.progressCount, 12);
    assert.equal(rated?.volumesRead, 2);
    assert.equal(await service.updateRating('other-user', entry.id, 8), null);
    assert.equal((await service.updateRating('user-a', entry.id, null))?.personalScore, null);

    for (const invalid of [-1, 0, 1.5, 11, '9' as unknown as number]) {
        await assert.rejects(service.updateRating('user-a', entry.id, invalid), (error: unknown) =>
            typeof error === 'object' && error !== null && 'code' in error && error.code === 'INVALID_PERSONAL_SCORE');
    }
    const writes = connection.statements.filter((sql) => sql.startsWith('UPDATE library_entries SET personal_score'));
    assert.equal(writes.length, 2);
    assert.ok(writes.every((sql) => !/status|is_favorite|progress_count|volumes_read/i.test(sql)));
});

test('historical entries without work_id remain visible as pending and can be deleted by entry id', async () => {
    const connection = new IdentityConnection();
    connection.entries.set('99', {
        id: '99', userId: 'legacy-user', animeId: 5114, workId: null,
        title: 'Historical title', image: 'legacy-image', status: 'watched', favorite: 0, progressCount: 0, volumesRead: null, personalScore: null
    });
    const service = createLibraryWorkService({
        getConnection: async () => connection,
        execute: connection.execute.bind(connection)
    } as unknown as LibraryWorkPool);
    const pending = await service.get('legacy-user', '99');
    assert.equal(pending?.workId, null);
    assert.equal(pending?.type, 'UNKNOWN');
    assert.equal(pending?.resolutionStatus, 'pending_resolution');
    assert.deepEqual(pending?.externalIds, []);
    assert.equal(await service.remove('legacy-user', '99'), true);
});

test('identity writes fail closed before migrations are installed', async () => {
    const connection = new IdentityConnection();
    connection.identitySchemaReady = false;
    const service = createLibraryWorkService({ getConnection: async () => connection } as unknown as LibraryWorkPool);

    await assert.rejects(service.add('user-a', {
        externalId: external('anilist', 'ANIME', '5114'),
        title: 'Fixture title', image: 'https://fixture.test/cover.jpg', status: 'watching'
    }), (error: unknown) => typeof error === 'object' && error !== null
        && 'code' in error && error.code === 'IDENTITY_SCHEMA_UNAVAILABLE');
    assert.equal(connection.works.size, 0);
    assert.equal(connection.rolledBack, 1);
    assert.equal(connection.released, 1);
});

test('deadlock retry rolls back and releases the old connection before opening a fresh transaction', async () => {
    const deadlocked = new IdentityConnection();
    deadlocked.deadlockOnExternalInsert = Object.assign(new Error('simulated deadlock'), { code: 'ER_LOCK_DEADLOCK' });
    const recovered = new IdentityConnection();
    const connections = [deadlocked, recovered];
    let acquired = 0;
    const pool = {
        getConnection: async () => connections[acquired++]!
    } as unknown as LibraryWorkPool;
    const service = createLibraryWorkService(pool);

    const result = await service.add('user-a', {
        externalId: external('anilist', 'ANIME', '5114'),
        title: 'Fixture title', image: 'https://fixture.test/cover.jpg', status: 'watching'
    });

    assert.equal(result.workId, '100');
    assert.equal(acquired, 2, 'A transient deadlock gets one bounded fresh-transaction retry.');
    assert.equal(deadlocked.rolledBack, 1);
    assert.equal(deadlocked.released, 1);
    assert.equal(deadlocked.works.size, 0);
    assert.equal(deadlocked.external.size, 0);
    assert.equal(recovered.committed, 1);
    assert.equal(recovered.released, 1);
});

test('deadlock recovery stops after the configured transaction attempt limit', async () => {
    const connections = Array.from({ length: 3 }, () => {
        const connection = new IdentityConnection();
        connection.deadlockOnExternalInsert = Object.assign(new Error('simulated deadlock'), { errno: 1213 });
        return connection;
    });
    let acquired = 0;
    const pool = { getConnection: async () => connections[acquired++]! } as unknown as LibraryWorkPool;
    const service = createLibraryWorkService(pool);

    await assert.rejects(service.add('user-a', {
        externalId: external('anilist', 'ANIME', '5114'),
        title: 'Fixture title', image: 'https://fixture.test/cover.jpg', status: 'watching'
    }), /simulated deadlock/);
    assert.equal(acquired, 3, 'Transient database conflicts must not cause an unbounded retry loop.');
    for (const connection of connections) {
        assert.equal(connection.rolledBack, 1);
        assert.equal(connection.released, 1);
        assert.equal(connection.works.size, 0);
        assert.equal(connection.external.size, 0);
    }
});
