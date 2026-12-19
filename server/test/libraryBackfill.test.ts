import assert from 'node:assert/strict';
import test from 'node:test';
import {
    AuditOutcome,
    BackfillValidation,
    LibraryBackfillRepository,
    LibrarySource,
    LegacyLibraryEntry,
    runLibraryBackfill,
    WorkIdentity
} from '../src/db/libraryBackfill';

type FakeState = {
    entries: LegacyLibraryEntry[];
    works: Map<string, string>;
    identities: WorkIdentity[];
    audit: Array<{ entryId: string; outcome: AuditOutcome; source: LibrarySource | null; workId: string | null }>;
    nextWorkId: number;
};

class FakeRepository implements LibraryBackfillRepository {
    state: FakeState;
    users: number;
    failureEntryId: string | null = null;
    private snapshot: FakeState | null = null;
    private rollbackCount = 0;
    private runStatus = '';

    constructor(entries: LegacyLibraryEntry[] = [], users = 0, identities: WorkIdentity[] = [], works: Map<string, string> = new Map()) {
        this.state = { entries, users, works, identities, audit: [], nextWorkId: 100 } as FakeState;
        this.users = users;
    }

    async beginBatch(readOnly: boolean) {
        this.snapshot = structuredClone(this.state);
        if (readOnly) this.rollbackCount++;
    }
    async commitBatch() { this.snapshot = null; }
    async rollbackBatch() { if (this.snapshot) this.state = this.snapshot; this.snapshot = null; }
    async countUsers() { return this.users; }
    async countEntries() { return this.state.entries.length; }
    async countDistinctLegacyIds() { return new Set(this.state.entries.map(entry => entry.animeId)).size; }
    async readBatch(afterId: string, limit: number): Promise<LegacyLibraryEntry[]> {
        return this.state.entries.filter(entry => BigInt(entry.id) > BigInt(afterId)).sort((a, b) => Number(BigInt(a.id) - BigInt(b.id))).slice(0, limit);
    }
    async inspectWork(workId: string) { return this.state.identities.filter(identity => identity.workId === workId); }
    async findExternal(provider: string, contentType: string, externalId: string) {
        return this.state.identities.find(identity => identity.provider === provider && identity.contentType === contentType && identity.externalId === externalId) || null;
    }
    async createWork(workType: 'ANIME') {
        const id = String(this.state.nextWorkId++);
        this.state.works.set(id, workType);
        return id;
    }
    async ensureExternal(workId: string, source: LibrarySource) {
        const existing = await this.findExternal(source.provider, source.contentType, source.externalId);
        if (existing) return existing.workId;
        this.state.identities.push({ workId, workType: 'ANIME', ...source });
        return workId;
    }
    async assignWork(entryId: string, workId: string) {
        if (entryId === this.failureEntryId) throw new Error('injected assignment failure');
        const entry = this.state.entries.find(item => item.id === entryId);
        if (!entry || entry.workId !== null) return false;
        entry.workId = workId;
        return true;
    }
    async recordAudit(entryId: string, workId: string | null, source: LibrarySource | null, outcome: AuditOutcome) {
        this.state.audit.push({ entryId, workId, source, outcome });
    }
    async beginRun() { this.runStatus = 'RUNNING'; }
    async finishRun(_runId: string, status: 'COMPLETED' | 'FAILED') { this.runStatus = status; }
    async validation(): Promise<BackfillValidation> {
        return {
            users: this.users,
            entries: this.state.entries.length,
            byStatus: { want_to_watch: this.state.entries.length },
            legacyDataFingerprint: JSON.stringify(this.state.entries.map(entry => [entry.id, entry.animeId, 'want_to_watch'])),
            nullWorkIds: this.state.entries.filter(entry => entry.workId === null).length,
            orphanWorkIds: this.state.entries.filter(entry => entry.workId !== null && !this.state.works.has(entry.workId)).length,
            mismatchedWorkTypes: this.state.entries.filter(entry => entry.workId !== null && this.state.works.get(entry.workId) !== 'ANIME').length,
            duplicateExternalIds: 0
        };
    }
    serialize() { return JSON.stringify(this.state); }
    get rolledBack() { return this.rollbackCount; }
    get status() { return this.runStatus; }
}

const src = (provider: string, externalId: string): LibrarySource => ({ provider, contentType: 'ANIME', externalId });

test('empty library completes without creating identities', async () => {
    const repo = new FakeRepository([], 2);
    const result = await runLibraryBackfill(repo, new Map(), { dryRun: false, runId: 'run-empty' });
    assert.equal(result.totalEntries, 0);
    assert.equal(result.newIdentitiesNeeded, 0);
    assert.equal(repo.status, 'COMPLETED');
});

test('reuses one identity for the same anime saved by multiple users and preserves legacy IDs', async () => {
    const repo = new FakeRepository([
        { id: '1', animeId: 5114, workId: null },
        { id: '2', animeId: 5114, workId: null }
    ], 2);
    const manifest = new Map([['1', src('jikan', '5114')], ['2', src('jikan', '5114')]]);

    const result = await runLibraryBackfill(repo, manifest, { dryRun: false, runId: 'run-shared', batchSize: 1 });
    assert.equal(result.newIdentitiesNeeded, 1);
    assert.equal(result.existingIdentitiesReusable, 0);
    assert.deepEqual(repo.state.entries.map(entry => [entry.animeId, entry.workId]), [[5114, '100'], [5114, '100']]);
    assert.equal(repo.state.identities.length, 1);
    assert.equal(result.validation.entries, 2);
});

test('reuses a registered identity and keeps provider and content type scoped', async () => {
    const known: WorkIdentity = { workId: '20', workType: 'ANIME', provider: 'anilist', contentType: 'ANIME', externalId: '42' };
    const otherProvider: WorkIdentity = { ...known, provider: 'jikan' };
    const repo = new FakeRepository([{ id: '3', animeId: 42, workId: null }], 1, [known, otherProvider], new Map([['20', 'ANIME']]));
    const result = await runLibraryBackfill(repo, new Map([['3', src('anilist', '42')]]), { dryRun: false, runId: 'run-reuse' });
    assert.equal(result.existingIdentitiesReusable, 1);
    assert.equal(result.newIdentitiesNeeded, 0);
    assert.equal(repo.state.entries[0]!.workId, '20');
});

test('same numeric ID from two providers remains two identities and is reported as a possible collision', async () => {
    const known: WorkIdentity = { workId: '40', workType: 'ANIME', provider: 'anilist', contentType: 'ANIME', externalId: '42' };
    const repo = new FakeRepository([
        { id: '31', animeId: 42, workId: null },
        { id: '32', animeId: 42, workId: null }
    ], 2, [known], new Map([['40', 'ANIME']]));
    const result = await runLibraryBackfill(repo, new Map([
        ['31', src('anilist', '42')], ['32', src('myanimelist', '42')]
    ]), { dryRun: false, runId: 'run-collision' });

    assert.equal(result.distinctLegacyIds, 1);
    assert.equal(result.verifiedProviderRecords, 2);
    assert.equal(result.possibleProviderCollisions, 1);
    assert.equal(result.existingIdentitiesReusable, 1);
    assert.equal(result.newIdentitiesNeeded, 1);
    assert.notEqual(repo.state.entries[0]!.workId, repo.state.entries[1]!.workId);
});

test('unknown provenance remains pending and creates no identity', async () => {
    const repo = new FakeRepository([{ id: '4', animeId: 99, workId: null }], 1);
    const result = await runLibraryBackfill(repo, new Map(), { dryRun: false, runId: 'run-unknown' });
    assert.equal(result.unknownProvider, 1);
    assert.equal(result.pending, 1);
    assert.equal(repo.state.entries[0]!.workId, null);
    assert.equal(repo.state.identities.length, 0);
    assert.equal(repo.state.audit[0]!.outcome, 'PENDING_UNKNOWN_SOURCE');
});

test('dry-run is read-only while reporting existing, new, and unknown source records', async () => {
    const known: WorkIdentity = { workId: '7', workType: 'ANIME', provider: 'anilist', contentType: 'ANIME', externalId: '7' };
    const repo = new FakeRepository([
        { id: '5', animeId: 7, workId: null },
        { id: '6', animeId: 8, workId: null },
        { id: '7', animeId: 9, workId: '7' }
    ], 3, [known], new Map([['7', 'ANIME']]));
    const before = repo.serialize();
    const result = await runLibraryBackfill(repo, new Map([
        ['5', src('anilist', '7')], ['6', src('jikan', '8')]
    ]), { dryRun: true, batchSize: 2 });

    assert.equal(repo.serialize(), before);
    assert.equal(result.newIdentitiesNeeded, 1);
    assert.equal(result.alreadyMigrated, 1);
    assert.equal(result.unknownProvider, 0);
    assert.equal(result.migratableRecords, 2);
    assert.equal(repo.rolledBack, 1);
});

test('repeat runs are idempotent and an interrupted batch can be rerun safely', async () => {
    const repo = new FakeRepository([{ id: '8', animeId: 12, workId: null }], 1);
    const manifest = new Map([['8', src('jikan', '12')]]);
    repo.failureEntryId = '8';
    await assert.rejects(runLibraryBackfill(repo, manifest, { dryRun: false, runId: 'run-failed' }), /injected assignment failure/);
    assert.equal(repo.state.entries[0]!.workId, null);

    repo.failureEntryId = null;
    await runLibraryBackfill(repo, manifest, { dryRun: false, runId: 'run-resumed' });
    const serialized = repo.serialize();
    const second = await runLibraryBackfill(repo, manifest, { dryRun: false, runId: 'run-repeat' });
    assert.equal(second.alreadyMigrated, 1);
    assert.equal(repo.state.identities.length, 1);
    assert.equal(repo.state.entries[0]!.animeId, 12);
    assert.notEqual(repo.serialize(), serialized); // Per-run audit rows are intentionally append-only.
});

test('manifest mismatch and cross-type identity conflicts are retained as inconsistencies', async () => {
    const conflict: WorkIdentity = { workId: '30', workType: 'MANGA', provider: 'same', contentType: 'ANIME', externalId: '77' };
    const repo = new FakeRepository([
        { id: '9', animeId: 77, workId: null },
        { id: '10', animeId: 78, workId: null }
    ], 1, [conflict], new Map([['30', 'MANGA']]));
    const manifest = new Map([['9', src('same', '77')], ['10', src('anilist', '79')]]);
    const result = await runLibraryBackfill(repo, manifest, { dryRun: false, runId: 'run-conflicts' });
    assert.equal(result.inconsistencies, 2);
    assert.equal(result.pending, 2);
    assert.deepEqual(repo.state.entries.map(entry => entry.workId), [null, null]);
});
