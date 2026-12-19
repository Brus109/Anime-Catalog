export type LibrarySource = {
    provider: string;
    contentType: 'ANIME';
    externalId: string;
};

export type LegacyLibraryEntry = {
    id: string;
    animeId: number;
    workId: string | null;
};

export type WorkIdentity = {
    workId: string;
    workType: string;
    provider: string;
    contentType: string;
    externalId: string;
};

export type AuditOutcome = 'MIGRATED' | 'ALREADY_MIGRATED' | 'PENDING_UNKNOWN_SOURCE' | 'INCONSISTENT';

export interface LibraryBackfillRepository {
    beginBatch(readOnly: boolean): Promise<void>;
    commitBatch(): Promise<void>;
    rollbackBatch(): Promise<void>;
    countUsers(): Promise<number>;
    countEntries(): Promise<number>;
    countDistinctLegacyIds(): Promise<number>;
    readBatch(afterId: string, limit: number, forUpdate: boolean): Promise<LegacyLibraryEntry[]>;
    inspectWork(workId: string): Promise<WorkIdentity[]>;
    findExternal(provider: string, contentType: string, externalId: string): Promise<WorkIdentity | null>;
    createWork(workType: 'ANIME'): Promise<string>;
    ensureExternal(workId: string, source: LibrarySource): Promise<string>;
    assignWork(entryId: string, workId: string): Promise<boolean>;
    recordAudit(entryId: string, workId: string | null, source: LibrarySource | null, outcome: AuditOutcome, detail: string | null): Promise<void>;
    beginRun(runId: string): Promise<void>;
    finishRun(runId: string, status: 'COMPLETED' | 'FAILED', summary: unknown, error?: string): Promise<void>;
    validation(): Promise<BackfillValidation>;
}

export type BackfillValidation = {
    users: number;
    entries: number;
    byStatus: Record<string, number>;
    legacyDataFingerprint: string;
    nullWorkIds: number;
    orphanWorkIds: number;
    mismatchedWorkTypes: number;
    duplicateExternalIds: number;
};

export type BackfillSummary = {
    runId: string | null;
    dryRun: boolean;
    totalUsers: number;
    totalEntries: number;
    distinctLegacyIds: number;
    migratableRecords: number;
    newIdentitiesNeeded: number;
    existingIdentitiesReusable: number;
    alreadyMigrated: number;
    unknownProvider: number;
    verifiedProviderRecords: number;
    possibleProviderCollisions: number;
    inconsistencies: number;
    pending: number;
    manifestEntriesWithoutRecord: number;
    pendingEntryIds: string[];
    inconsistencyEntryIds: string[];
    integrityPassed: boolean;
    validationBefore: BackfillValidation;
    validation: BackfillValidation;
};

export class LibraryBackfillError extends Error {}

function identityKey(source: LibrarySource) {
    return `${source.provider}\u0000${source.contentType}\u0000${source.externalId}`;
}

export async function runLibraryBackfill(
    repository: LibraryBackfillRepository,
    manifest: Map<string, LibrarySource>,
    options: { dryRun: boolean; batchSize?: number; runId?: string }
): Promise<BackfillSummary> {
    const batchSize = options.batchSize ?? 250;
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 2000) {
        throw new LibraryBackfillError('Batch size must be between 1 and 2000.');
    }

    const runId = options.dryRun ? null : options.runId || null;
    let dryRunTransaction = false;
    if (options.dryRun) {
        await repository.beginBatch(true);
        dryRunTransaction = true;
    }
    const summary: BackfillSummary = {
        runId,
        dryRun: options.dryRun,
        totalUsers: await repository.countUsers(),
        totalEntries: await repository.countEntries(),
        distinctLegacyIds: await repository.countDistinctLegacyIds(),
        migratableRecords: 0,
        newIdentitiesNeeded: 0,
        existingIdentitiesReusable: 0,
        alreadyMigrated: 0,
        unknownProvider: 0,
        verifiedProviderRecords: 0,
        possibleProviderCollisions: 0,
        inconsistencies: 0,
        pending: 0,
        manifestEntriesWithoutRecord: 0,
        pendingEntryIds: [],
        inconsistencyEntryIds: [],
        integrityPassed: false,
        validationBefore: {
            users: 0, entries: 0, byStatus: {}, legacyDataFingerprint: '',
            nullWorkIds: 0, orphanWorkIds: 0, mismatchedWorkTypes: 0, duplicateExternalIds: 0
        },
        validation: {
            users: 0, entries: 0, byStatus: {}, legacyDataFingerprint: '',
            nullWorkIds: 0, orphanWorkIds: 0, mismatchedWorkTypes: 0, duplicateExternalIds: 0
        }
    };
    const providersByNumericId = new Map<string, Set<string>>();
    for (const source of manifest.values()) {
        const providers = providersByNumericId.get(source.externalId) || new Set<string>();
        providers.add(source.provider);
        providersByNumericId.set(source.externalId, providers);
    }
    summary.possibleProviderCollisions = [...providersByNumericId.values()].filter(providers => providers.size > 1).length;
    summary.validationBefore = await repository.validation();
    const seenIdentityKeys = new Set<string>();
    const createdIdentityKeys = new Set<string>();
    const encounteredEntryIds = new Set<string>();
    let afterId = '0';
    let runCreated = false;

    try {
        if (!options.dryRun && runId) {
            await repository.beginRun(runId);
            runCreated = true;
        }

        while (true) {
            if (!options.dryRun) await repository.beginBatch(false);
            let rows: LegacyLibraryEntry[];
            try {
                rows = await repository.readBatch(afterId, batchSize, !options.dryRun);
                for (const entry of rows) {
                    afterId = entry.id;
                    encounteredEntryIds.add(entry.id);
                    const source = manifest.get(entry.id) || null;

                    if (entry.workId !== null) {
                        const linkedIdentities = await repository.inspectWork(entry.workId);
                        const typeIsValid = linkedIdentities.length > 0
                            && linkedIdentities.every(identity => identity.workType === 'ANIME'
                                && identity.contentType === 'ANIME');
                        const matchesManifest = !source || linkedIdentities.some(identity =>
                            identity.provider === source.provider
                            && identity.contentType === source.contentType
                            && identity.externalId === source.externalId
                        );
                        if (!typeIsValid || !matchesManifest) {
                            summary.inconsistencies++;
                            summary.pending++;
                            if (summary.inconsistencyEntryIds.length < 50) summary.inconsistencyEntryIds.push(entry.id);
                            if (runId) await repository.recordAudit(entry.id, entry.workId, source, 'INCONSISTENT', 'Existing work_id does not match a valid anime external identity.');
                        } else {
                            if (source) summary.verifiedProviderRecords++;
                            summary.alreadyMigrated++;
                            if (runId) await repository.recordAudit(entry.id, entry.workId, source, 'ALREADY_MIGRATED', null);
                        }
                        continue;
                    }

                    if (!source) {
                        summary.unknownProvider++;
                        summary.pending++;
                        if (summary.pendingEntryIds.length < 50) summary.pendingEntryIds.push(entry.id);
                        if (runId) await repository.recordAudit(entry.id, null, null, 'PENDING_UNKNOWN_SOURCE', 'Provider provenance is not verified.');
                        continue;
                    }

                    if (source.contentType !== 'ANIME' || !/^\d+$/.test(source.externalId)
                        || source.externalId !== String(entry.animeId)) {
                        summary.inconsistencies++;
                        summary.pending++;
                        if (summary.inconsistencyEntryIds.length < 50) summary.inconsistencyEntryIds.push(entry.id);
                        if (runId) await repository.recordAudit(entry.id, null, source, 'INCONSISTENT', 'Manifest content type or external ID does not exactly match legacy anime_id.');
                        continue;
                    }

                    const key = identityKey(source);
                    summary.verifiedProviderRecords++;
                    const knownIdentity = await repository.findExternal(source.provider, source.contentType, source.externalId);
                    if (knownIdentity && (knownIdentity.workType !== 'ANIME' || knownIdentity.contentType !== 'ANIME')) {
                        summary.inconsistencies++;
                        summary.pending++;
                        if (summary.inconsistencyEntryIds.length < 50) summary.inconsistencyEntryIds.push(entry.id);
                        if (runId) await repository.recordAudit(entry.id, null, source, 'INCONSISTENT', 'External identity is linked to a non-anime work.');
                        continue;
                    }

                    if (knownIdentity) {
                        if (!createdIdentityKeys.has(key) && !seenIdentityKeys.has(key)) {
                            summary.existingIdentitiesReusable++;
                        }
                        seenIdentityKeys.add(key);
                    } else if (!seenIdentityKeys.has(key)) {
                        summary.newIdentitiesNeeded++;
                        seenIdentityKeys.add(key);
                        createdIdentityKeys.add(key);
                    }

                    summary.migratableRecords++;
                    if (!options.dryRun) {
                        let workId = knownIdentity?.workId;
                        if (!workId) {
                            const candidateId = await repository.createWork('ANIME');
                            workId = await repository.ensureExternal(candidateId, source);
                        }
                        if (!(await repository.assignWork(entry.id, workId))) {
                            throw new LibraryBackfillError(`Library entry ${entry.id} changed while backfill was running.`);
                        }
                        await repository.recordAudit(entry.id, workId, source, 'MIGRATED', null);
                    }
                }
                if (!options.dryRun) await repository.commitBatch();
            } catch (error) {
                if (!options.dryRun) await repository.rollbackBatch();
                throw error;
            }
            if (rows.length < batchSize) break;
        }

        summary.manifestEntriesWithoutRecord = [...manifest.keys()].filter(id => !encounteredEntryIds.has(id)).length;
        summary.inconsistencies += summary.manifestEntriesWithoutRecord;

        summary.validation = await repository.validation();
        const personalDataPreserved = summary.validation.users === summary.validationBefore.users
            && summary.validation.entries === summary.validationBefore.entries
            && JSON.stringify(summary.validation.byStatus) === JSON.stringify(summary.validationBefore.byStatus)
            && summary.validation.legacyDataFingerprint === summary.validationBefore.legacyDataFingerprint;
        summary.integrityPassed = personalDataPreserved
            && summary.validation.orphanWorkIds === 0
            && summary.validation.mismatchedWorkTypes === 0
            && summary.validation.duplicateExternalIds === 0;
        if (dryRunTransaction) {
            await repository.commitBatch();
            dryRunTransaction = false;
        }
        if (runId) {
            await repository.finishRun(
                runId,
                summary.integrityPassed ? 'COMPLETED' : 'FAILED',
                summary,
                summary.integrityPassed ? undefined : 'Integrity checks failed; inspect the returned validation summary.'
            );
        }
        return summary;
    } catch (error) {
        if (dryRunTransaction) {
            await repository.rollbackBatch();
            dryRunTransaction = false;
        }
        if (runId && runCreated) {
            try {
                await repository.finishRun(runId, 'FAILED', summary, error instanceof Error ? error.message : String(error));
            } catch {
                // Preserve the original backfill error; the RUNNING audit row signals a hard interruption.
            }
        }
        throw error;
    }
}
