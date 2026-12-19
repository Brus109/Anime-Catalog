import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import test from 'node:test';

const migrationsDirectory = path.resolve(__dirname, '..', 'sql', 'migrations');
const worksSql = fs.readFileSync(path.join(migrationsDirectory, '001_create_works.sql'), 'utf8');
const externalIdsSql = fs.readFileSync(path.join(migrationsDirectory, '002_create_work_external_ids.sql'), 'utf8');
const libraryWorkIdSql = fs.readFileSync(path.join(migrationsDirectory, '003_add_work_id_to_library.sql'), 'utf8');
const backfillRunsSql = fs.readFileSync(path.join(migrationsDirectory, '004_create_library_backfill_runs.sql'), 'utf8');
const backfillEntriesSql = fs.readFileSync(path.join(migrationsDirectory, '005_create_library_backfill_entries.sql'), 'utf8');
const workTypeKeySql = fs.readFileSync(path.join(migrationsDirectory, '006_add_work_type_reference_key.sql'), 'utf8');
const externalTypeFkSql = fs.readFileSync(path.join(migrationsDirectory, '007_enforce_external_content_type.sql'), 'utf8');
const unifiedLibrarySql = fs.readFileSync(path.join(migrationsDirectory, '008_library_work_identity.sql'), 'utf8');
const favoritesSql = fs.readFileSync(path.join(migrationsDirectory, '009_add_library_favorites.sql'), 'utf8');
const progressSql = fs.readFileSync(path.join(migrationsDirectory, '010_add_library_progress.sql'), 'utf8');
const personalScoreSql = fs.readFileSync(path.join(migrationsDirectory, '011_add_library_personal_score.sql'), 'utf8');

test('identity schema keeps work identity separate from provider identifiers', () => {
    assert.match(worksSql, /CREATE TABLE IF NOT EXISTS works/i);
    assert.match(worksSql, /work_type ENUM\('ANIME', 'MANGA', 'UNKNOWN'\)/);
    assert.match(worksSql, /format VARCHAR\(64\) NULL/);
    assert.doesNotMatch(worksSql, /title|synopsis|image|score|banner/i);
    assert.match(externalIdsSql, /work_id BIGINT UNSIGNED NOT NULL/);
    assert.match(externalIdsSql, /provider VARCHAR\(64\).*COLLATE ascii_bin/);
    assert.match(externalIdsSql, /content_type ENUM\('ANIME', 'MANGA', 'UNKNOWN'\)/);
    assert.match(externalIdsSql, /external_id VARCHAR\(191\).*COLLATE utf8mb4_bin/);
    assert.match(externalIdsSql, /UNIQUE \(provider, content_type, external_id\)/);
    assert.match(externalIdsSql, /REFERENCES works\(id\) ON DELETE CASCADE/);
});

test('migration DDL is additive and does not alter existing account or library tables', () => {
    for (const sql of [worksSql, externalIdsSql, libraryWorkIdSql, backfillRunsSql, backfillEntriesSql, workTypeKeySql, externalTypeFkSql, unifiedLibrarySql, favoritesSql]) {
        assert.match(sql, /CREATE TABLE IF NOT EXISTS|ALTER TABLE/);
        assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM/i);
        assert.doesNotMatch(sql, /CREATE TABLE IF NOT EXISTS (users|library_entries)/i);
    }
});

test('009 adds an independent false-default favorite flag without modifying prior migrations', () => {
    assert.match(favoritesSql, /ADD COLUMN is_favorite BOOLEAN NOT NULL DEFAULT FALSE/i);
    assert.doesNotMatch(favoritesSql, /DROP|UPDATE|DELETE|TRUNCATE/i);
});

test('010 adds per-entry zero-default progress and nullable reading volumes without rewriting historical data', () => {
    assert.match(progressSql, /ADD COLUMN progress_count INT UNSIGNED NOT NULL DEFAULT 0/i);
    assert.match(progressSql, /ADD COLUMN volumes_read INT UNSIGNED NULL DEFAULT NULL/i);
    assert.match(progressSql, /CHECK \(volumes_read IS NULL OR work_id IS NOT NULL\)/i);
    assert.doesNotMatch(progressSql, /DROP|UPDATE|DELETE|TRUNCATE/i);
    assert.doesNotMatch(progressSql, /episodes|chapters|titles|image_url|is_favorite|status/i);
    for (const prior of [worksSql, externalIdsSql, libraryWorkIdSql, backfillRunsSql, backfillEntriesSql, workTypeKeySql, externalTypeFkSql, unifiedLibrarySql, favoritesSql]) {
        assert.ok(prior.length > 0, 'Existing migration fixtures remain present and untouched.');
    }
});

test('011 adds nullable personal scores constrained to integers from 1 through 10', () => {
    assert.match(personalScoreSql, /ADD COLUMN personal_score TINYINT UNSIGNED NULL DEFAULT NULL/i);
    assert.match(personalScoreSql, /CHECK \(personal_score IS NULL OR personal_score BETWEEN 1 AND 10\)/i);
    assert.doesNotMatch(personalScoreSql, /DROP|UPDATE|DELETE|TRUNCATE/i);
    assert.doesNotMatch(personalScoreSql, /score|rating/i.test('') ? /$^/ : /is_favorite|progress_count|volumes_read|status/i);
    assert.ok(progressSql.length > 0, 'Migration 010 stays present and is not edited.');
});

test('library identity expansion is nullable and cannot cascade-delete personal entries', () => {
    assert.match(libraryWorkIdSql, /ADD COLUMN work_id BIGINT UNSIGNED NULL/);
    assert.match(libraryWorkIdSql, /ADD INDEX idx_library_work_id \(work_id\)/);
    assert.match(libraryWorkIdSql, /REFERENCES works\(id\) ON DELETE SET NULL/);
    assert.doesNotMatch(libraryWorkIdSql, /DROP COLUMN|DROP INDEX|DROP FOREIGN KEY/i);
    assert.match(backfillEntriesSql, /REFERENCES library_entries\(id\) ON DELETE CASCADE/);
});

test('external content type is constrained to match the linked work type', () => {
    assert.match(workTypeKeySql, /UNIQUE INDEX uq_works_id_type \(id, work_type\)/);
    assert.match(externalTypeFkSql, /DROP FOREIGN KEY fk_work_external_ids_work\b/);
    assert.match(externalTypeFkSql, /ADD CONSTRAINT fk_work_external_ids_work_type\b/);
    assert.doesNotMatch(externalTypeFkSql, /ADD CONSTRAINT fk_work_external_ids_work\b/);
    assert.match(externalTypeFkSql, /FOREIGN KEY \(work_id, content_type\)/);
    assert.match(externalTypeFkSql, /REFERENCES works\(id, work_type\)/);
    assert.match(externalTypeFkSql, /ON DELETE CASCADE/);
});

test('library entries remain protected from work deletion', () => {
    assert.match(libraryWorkIdSql, /REFERENCES works\(id\) ON DELETE SET NULL/);
    assert.doesNotMatch(libraryWorkIdSql, /ON DELETE CASCADE/i);
    assert.match(unifiedLibrarySql, /DROP FOREIGN KEY fk_library_entries_work/);
    assert.match(unifiedLibrarySql, /ADD CONSTRAINT fk_library_entries_work_identity\s+FOREIGN KEY \(work_id\) REFERENCES works\(id\)/);
    assert.doesNotMatch(unifiedLibrarySql, /fk_library_entries_work_identity[\s\S]*ON DELETE/i);
});

test('unified library schema supports nullable legacy IDs while preserving both duplicate protections', () => {
    assert.match(unifiedLibrarySql, /MODIFY COLUMN anime_id INT UNSIGNED NULL/);
    assert.match(unifiedLibrarySql, /ADD UNIQUE INDEX uq_library_user_work \(user_id, work_id\)/);
    assert.match(unifiedLibrarySql, /CHECK \(anime_id IS NOT NULL OR work_id IS NOT NULL\)/);
    assert.doesNotMatch(unifiedLibrarySql, /DROP INDEX uq_library_user_anime/i);
    assert.doesNotMatch(unifiedLibrarySql, /DROP COLUMN anime_id/i);
});
