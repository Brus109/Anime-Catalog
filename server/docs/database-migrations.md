# MySQL migrations and work identity

## Active schema

The active runtime uses `MYSQL_DATABASE` (defaults to `anime_catalog`) through the `mysql2` pool in `src/services/authService.ts`. Its current tables are defined by `sql/schema.sql`:

- `users`: UUID `CHAR(36)` primary key and unique email.
- `library_entries`: `BIGINT UNSIGNED` primary key, `user_id CHAR(36)` foreign key to `users(id)` with `ON DELETE CASCADE`, `anime_id INT UNSIGNED`, title/image snapshots, and the four existing anime library statuses. `(user_id, anime_id)` is unique; indexes cover `(user_id, status)` and `updated_at`.

`src/services/libraryService.ts` retains its anime-only HTTP response contract, keyed by `user_id` and `anime_id`. It detects whether identity columns/tables exist so the legacy API also works against the original schema. After migrations 001–009, new legacy anime writes use the active provider's explicit namespace and the shared identity resolver; existing rows are never attributed from `anime_id` alone. The unified API remains independently gated. `supabase/schema.sql` is a legacy Supabase/PostgreSQL artifact and is not used by the active MySQL runtime.

## Migration behavior

`npm run db:migrate` loads numbered SQL files from `sql/migrations`, sorts them, acquires a connection-scoped MySQL advisory lock, and records each filename and SHA-256 checksum in `schema_migrations`. It is a manual command and is not imported or run by `src/index.ts`. A repeated run skips matching checksums; editing an already applied file fails and requires a new migration instead. The runner releases its lock and connection on success or failure.

MySQL DDL can implicitly commit. The runner does not claim transactional rollback. Migrations are split into small steps and use `CREATE TABLE IF NOT EXISTS` so a rerun after a DDL succeeded but before its ledger insert can recover. Review any partially created object before rerunning after an error. Never edit an applied migration; add a later migration.

## Fresh installation

Create a database and a dedicated application user using your normal MySQL administration process. Select the intended database in the server `.env`. Then initialize the unchanged account/library baseline and apply the new identity migrations:

```powershell
cd server
cmd /c "mysql -u root -p anime_catalog < sql/schema.sql"
npm run db:migrate
```

The SQL baseline creates the database if absent and creates `users` and `library_entries`. The migration runner connects to the configured database; it does not create databases or alter credentials. Migration `012_create_work_reviews.sql` adds private user reviews keyed by the exact provider/type/external ID identity. It does not alter the library or rating schema. User deletion cascades to reviews; work deletion is restricted while a review refers to that identity. The table has no foreign key to `library_entries`, so removing a library entry preserves its review. The isolated development verifier expects migrations 001–012 and validates the `work_reviews` schema.

## Existing installation and backup

1. Confirm `MYSQL_DATABASE` points to the intended database and inspect `SELECT DATABASE();`.
2. Stop writes to the app or schedule a maintenance window.
3. Take and verify a restorable backup before migration:

```powershell
cmd /c "mysqldump --single-transaction --routines --triggers anime_catalog > anime_catalog-before-works.sql"
```

4. Run `npm run db:migrate` from `server` and inspect the output and `schema_migrations`.
5. Verify existing users and library row counts, then resume writes.

To rehearse a restore without overwriting the source, create a separate local database and load the dump (the backup command above omits `--databases`, so it will not issue `USE anime_catalog`):

```powershell
mysql -u root -p -e 'CREATE DATABASE anime_catalog_restore_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
cmd /c "mysql -u root -p anime_catalog_restore_test < anime_catalog-before-works.sql"
```

Then compare `SELECT COUNT(*) FROM users;`, the library total/status counts, and spot-check user/library foreign keys on the restored copy. Store backups securely; they contain credentials hashes and personal library data. For full recovery, stop writes and restore the verified dump according to your MySQL version and backup procedure. DDL may already have implicitly committed, while backfill DML commits per batch. Dropping newly created tables is not an automatic rollback and is intentionally not part of this process.

## Resulting tables

`works` contains only AnimeRep's internal numeric identity, a general type (`ANIME`, `MANGA`, `UNKNOWN`), optional format, and timestamps. It intentionally has no provider synopsis, title, image, score, or other catalog metadata.

`work_external_ids` links a work to provider-scoped identifiers. Its unique constraint is `(provider, content_type, external_id)`, so the same external string is valid under another provider or another content type. Provider names use a case-sensitive ASCII collation; normalize provider keys (for example `anilist`) before inserting. External IDs use a binary collation to preserve case. The foreign key cascades identifier deletion when an internal work is deleted; it does not affect the legacy library.

## Phase 11.2: library identity expansion and backfill

The additive migrations `003` through `005` add nullable `library_entries.work_id` with an index and `ON DELETE SET NULL`, plus run-level and row-level backfill audit tables. Migrations `006` and `007` add a composite parent key and enforce that `work_external_ids.content_type` matches `works.work_type`. Migration `008` makes the legacy `anime_id` nullable, adds unique `(user_id, work_id)`, and requires at least one of those identifiers. The existing `(user_id, anime_id)` uniqueness and anime column remain intact. Its replacement work foreign key is restrictive (the MySQL default), so deleting a work referenced by any library entry fails rather than silently orphaning personal data. This also avoids invalidating a manga-only entry whose legacy ID is null. Provider external-ID rows remain cascade-deleted with a work.

The historical source is mixed and cannot be resolved from the existing schema. `git show 6eb9313:server/src/services/jikanService.ts` shows the earlier Jikan v4 source mapping `anime.mal_id` into the library ID, so those numbers belong to the MyAnimeList ID namespace even though Jikan supplied them. `git show 6d94a76:server/src/services/animeService.ts` shows the later AniList GraphQL source, whose `Media.id` is used by the library flow. The library table stores only a numeric `anime_id` and no provider or creation provenance. Existing rows therefore must not all be labeled AniList or MyAnimeList. Records absent from the verified manifest remain `work_id = NULL` with a `PENDING_UNKNOWN_SOURCE` audit outcome. Titles are never used to resolve identities.

### Verified source manifest

Create a private JSON manifest outside version control. `provider` identifies the external ID namespace, not necessarily the API that originally supplied it. For a row independently proven to have come from the old Jikan adapter, that adapter exposed MyAnimeList IDs, so use `myanimelist` only if retention is permitted and the source is verified. For a row proven to come from the AniList adapter, use `anilist`. Include a row only when evidence establishes the exact entry's namespace. `externalId` must exactly equal that row's legacy `anime_id`; the CLI rejects mismatches and duplicate entry IDs. This records identifiers only; it does not activate or call the MyAnimeList API.

```json
{
  "entries": [
    { "libraryEntryId": "123", "provider": "myanimelist", "contentType": "ANIME", "externalId": "5114" },
    { "libraryEntryId": "124", "provider": "anilist", "contentType": "ANIME", "externalId": "212888" }
  ]
}
```

These values are examples only; do not copy them as real source attributions. Provider keys must be lowercase. Mapping remains per library entry because different users may have saved the same numeric ID from different providers.

### Dry run and apply

Point `MYSQL_DATABASE` to the explicitly isolated database, then run `npm run db:migrate` there to apply and checksum-verify migrations 001–009. The anime-only backfill validates the identity prerequisites 001–008 and must not be run after manga-only library entries are introduced. After that, use a read-only dry run:

```powershell
cd server
npm run db:library-backfill -- --dry-run --manifest .\private\verified-library-sources.json --batch-size 250
```

Dry-run opens a consistent read-only MySQL snapshot, performs no writes, and prints JSON with user/entry totals, migratable entries, unique identities to create or reuse, already migrated entries, unknown providers, inconsistencies, unresolved counts, status totals, and integrity checks. Omit `--manifest` to measure what remains unresolved when no provenance evidence is available.

Apply is deliberately gated. First back up the database using the procedure above and stop all application processes that can write library entries for the entire run. The advisory lock serializes backfills with schema migrations and other backfills, but does not block application writes. Then, only with explicit operational approval:

```powershell
npm run db:library-backfill -- --apply --acknowledge-library-write-pause --manifest .\private\verified-library-sources.json --batch-size 250
```

The process reads batches by library primary key and commits each batch transactionally. Each identity lookup is scoped by provider, type, and external ID. Duplicate users' entries for the same verified identity share one `works` row. Each batch writes entry links and audit outcomes together. If a batch fails, it rolls back; the run is marked failed when possible. If the process is killed, its run remains `RUNNING`; the next locked run marks that run interrupted and starts again from the beginning. Existing links and unique identity constraints make reruns idempotent. Every run and per-entry result is retained in `library_identity_backfill_runs` and `library_identity_backfill_entries`.

The process will not update legacy title/image/status fields or `anime_id`, and does not contact any provider. It remains anime-only: do not run it once manga-only library rows have been introduced unless a separate, reviewed manga-aware backfill has been implemented. Unknown-source rows, manifest mismatches, existing identity conflicts, and absent manifest entry IDs are reported; inconsistent rows are not deleted or automatically repaired. Review completed run JSON and audit rows before resuming application writes.

### Integrity and recovery

Before/after JSON includes user count, library count, status counts, NULL work references, orphan work references, work/external content-type mismatches, and duplicate scoped external IDs. The process fails if user or library counts change or structural integrity checks fail. It intentionally permits unresolved NULL `work_id` values.

DDL changes are separate from the transactional backfill. Migrations `003`, `006`, `007`, and `008` verify their postconditions if DDL completed but the schema ledger insert did not. Migration `007` can fail if existing provider/content types disagree; inspect first with `SELECT e.id, e.work_id, e.provider, e.content_type, w.work_type FROM work_external_ids e JOIN works w ON w.id = e.work_id WHERE e.content_type <> w.work_type;` and resolve only with reviewed evidence. Migration `008` preflights duplicate `(user_id, work_id)` pairs and entries with neither identity; it stops with row details and never merges/deletes data. If MySQL leaves partial objects, stop and inspect `information_schema`; do not edit an applied migration or drop existing data. Backfill recovery is to stop writers, preserve the backup and audit tables, fix only reviewed manifest/integrity issues, and rerun with a new audit run. Restoring the full backup remains the rollback option; do not remove `work_id` or identity tables as an automatic rollback.

MySQL integration tests remain opt-in and require a test-prefixed database, an explicit loopback host, and dedicated `MYSQL_TEST_USER` credentials. They never fall back to the application's MYSQL_HOST/PORT/USER/PASSWORD. For test setup see the Tests section below. They exercise `work_id`, shared identities, personal-field preservation, dry-run, scoped IDs, type constraints, advisory-lock contention and recovery after DDL succeeds but ledger recording fails. No production or habitual database is used by the test suite.

The identity tables are used by the unified library API and, after the complete schema is detected, by new legacy anime additions through a compatibility adapter. Do not link historical records by title similarity or numeric equality alone. Insert multiple provider IDs for one internal work only with verifiable evidence and after confirming the relevant provider terms permit retaining those identifiers. `format` is nullable and should only be populated when retention is permitted.

## Tests

Run `npm test` and `npm run build` from `server`. Unit tests exercise ordering, checksums, repeat runs, lock failures, and DDL errors using a fake connection. SQL contract tests assert the identity constraints and additive nature.

Optional MySQL integration tests require a separately created database and a dedicated test login. Start an already installed MySQL service from Windows Services (or install/configure it yourself using the official MySQL Windows guide; no service is started by AnimeRep). From an administrative MySQL shell, create `anime_catalog_test` and a user limited to that database, then import the baseline into that selected database:

```sql
CREATE DATABASE anime_catalog_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'anime_catalog_test_user'@'localhost' IDENTIFIED BY 'choose-a-local-test-password';
GRANT ALL PRIVILEGES ON anime_catalog_test.* TO 'anime_catalog_test_user'@'localhost';
```

After those statements, run `USE anime_catalog_test;` and `SOURCE C:/absolute/path/to/catalog/server/sql/test-baseline.sql;`, then `exit`. The test baseline does not create or switch databases. In a new PowerShell session from `server`, set only test-specific values, then run:

```powershell
$env:MYSQL_TEST_DATABASE = 'anime_catalog_test'
$env:MYSQL_TEST_HOST = '127.0.0.1'
$env:MYSQL_TEST_PORT = '3306'
$env:MYSQL_TEST_USER = 'anime_catalog_test_user'
$secure = Read-Host 'Test database password' -AsSecureString
$env:MYSQL_TEST_PASSWORD = [System.Net.NetworkCredential]::new('', $secure).Password
npm test
```

The integration test refuses database names outside `anime_catalog_test` / `anime_catalog_test_*` and hosts outside `localhost`, `127.0.0.1`, or `::1`; it requires `MYSQL_TEST_USER`. It never inherits any application DB host, port, user or password. It drops only a uniquely named DDL-recovery probe table and deletes its own seeded rows, and only after those guards pass. Never set these test variables to your habitual database.

### `caching_sha2_password` RSA key for MySQL tests

The project currently uses `mysql2` 3.26.6. Version 3.26.0 introduced the fail-closed `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` behavior: without TLS, the client no longer accepts an unverified RSA key from the server by default. GHSA-cc6q-ch5m-cffx describes how an active MITM could substitute that key and recover the password; 3.26.0+ is fixed by requiring TLS, a pinned key, or an explicit risk opt-in. Keep the dependency current; do not downgrade it.

Preferred for this local-only test: pin the MySQL server's RSA public key. In PowerShell, query the running server's configured data directory and public-key filename as an administrator (the MySQL CLI prompts for the password):

```powershell
$rsaSettings = & mysql -h 127.0.0.1 -P 3306 -u root -p --batch --skip-column-names -e "SELECT @@datadir, @@global.caching_sha2_password_public_key_path"
$rsaParts = ($rsaSettings -join "`n").Trim() -split "`t"
$mysqlDataDir = $rsaParts[0].Trim()
$rsaFile = $rsaParts[1].Trim()
$env:MYSQL_TEST_SERVER_PUBLIC_KEY_PATH = if ([System.IO.Path]::IsPathRooted($rsaFile)) { $rsaFile } else { Join-Path $mysqlDataDir $rsaFile }
Test-Path -LiteralPath $env:MYSQL_TEST_SERVER_PUBLIC_KEY_PATH
Get-Content -LiteralPath $env:MYSQL_TEST_SERVER_PUBLIC_KEY_PATH -TotalCount 1
```

The last line should identify a public PEM key (normally `-----BEGIN PUBLIC KEY-----`). MySQL 8.0 defaults the filename to `public_key.pem` relative to `@@datadir`, unless configured otherwise. The test config reads this file and passes its parsed RSA public key to mysql2 as `serverPublicKey`; the path and key contents are never logged. This changes neither MySQL configuration nor the application connection. Keep `MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL` unset or `false`, then run `npm test` in the same PowerShell session. Clear the test-only key path afterward with `Remove-Item Env:MYSQL_TEST_SERVER_PUBLIC_KEY_PATH`.

Secondary fallback only if key pinning is unavailable: set `$env:MYSQL_TEST_ALLOW_PUBLIC_KEY_RETRIEVAL = 'true'` for the test process. This option is accepted only after the test database prefix, loopback host, and explicit test user checks have passed; it is never used by application pools and is off by default. It allows the client to trust whichever RSA key the server presents, so an attacker on the local machine/network path could substitute a key. Do not use it outside this isolated loopback test; unset it immediately afterward. Do not set both the pinned key and this opt-in.

The migration integration test applies migrations 001–010 using the isolated test connection. To run the CLI separately against the same test database (never leave these overrides in a shell aimed at the normal database), map only the test values for that command session:

```powershell
$env:MYSQL_DATABASE = $env:MYSQL_TEST_DATABASE
$env:MYSQL_HOST = $env:MYSQL_TEST_HOST
$env:MYSQL_PORT = $env:MYSQL_TEST_PORT
$env:MYSQL_USER = $env:MYSQL_TEST_USER
$env:MYSQL_PASSWORD = $env:MYSQL_TEST_PASSWORD
npm run db:migrate
npm run db:library-backfill -- --dry-run --batch-size 250
```

### Historical inventory (manual, authorized run only)

Do not run these queries against the habitual database until explicitly authorized. First use an approved backup or restored isolated copy. Baseline counts before linking identities:

```sql
SELECT COUNT(*) AS users FROM users;
SELECT COUNT(*) AS library_entries,
       COUNT(DISTINCT anime_id) AS distinct_legacy_anime_ids
FROM library_entries;
SELECT status, COUNT(*) AS entries
FROM library_entries GROUP BY status ORDER BY status;
```

No source/provenance column exists in the legacy table. Therefore the exact number of verified versus unknown provider rows can only be reported after comparing `library_entries.id` values against a reviewed, per-entry provenance manifest; the CLI reports `verifiedProviderRecords`, `unknownProvider`, and entries not found in the manifest. It also reports `possibleProviderCollisions`, meaning a numeric ID appears under multiple explicitly attributed namespaces. Equal numbers are not treated as the same work. A dry run does not reconcile by title or contact a provider.

After an authorized apply, inspect `library_identity_backfill_runs` and `library_identity_backfill_entries` by `run_id` for outcomes (`MIGRATED`, `ALREADY_MIGRATED`, `PENDING_UNKNOWN_SOURCE`, `INCONSISTENT`) and compare the before/after counts and fingerprint in the run summary. Inconsistent and unknown rows must be reviewed manually; never delete them to make counts match.

## Phase 12.1: unified library schema foundation

Migration `008_library_work_identity.sql` is additive to the existing identity migration chain and does not backfill historical rows: their `work_id` remains null unless a prior, reviewed backfill already linked it. It adds no `favorite` field because the MySQL library schema has no favorites concept today. Existing status, title/image snapshots, and timestamps are preserved. No public manga-write route or frontend behavior is enabled by this schema migration.

The migration preflight aborts on duplicate `(user_id, work_id)` rows or any row with both identity columns null; investigate and resolve only using reviewed, backed-up data before retrying. A referenced `works` row cannot be deleted until personal library entries referencing it are removed intentionally. The legacy anime list filters `anime_id IS NOT NULL`; anime endpoints and writes remain anime-only. The backfill CLI continues to accept only verified numeric anime identifiers and requires migrations 001–008; do not run it after manga-only entries are created.

Apply this schema only through the migration runner after reviewing the target database and taking an approved backup. This phase has not authorized or executed the migration against any database. Its MySQL integration test must pass on the explicitly isolated test database before calling the migration validated.

## Phase 12.2: favorites

Migration `009_add_library_favorites.sql` adds `library_entries.is_favorite BOOLEAN NOT NULL DEFAULT FALSE`. It does not infer favorite state for historical rows; there was no prior favorites field in the MySQL schema. The migration runner verifies the column's type, nullability, and false default. Do not modify migrations 001–008.

Migration `010_add_library_progress.sql` adds `progress_count INT UNSIGNED NOT NULL DEFAULT 0` and nullable `volumes_read INT UNSIGNED`; historical entries retain all existing values and receive progress zero/volumes null from the defaults. The `chk_library_volumes_require_work_identity` check prevents volume progress on unresolved legacy rows. The API additionally verifies the resolved work type, rejects volumes for anime, and treats the main counter as episodes for anime or chapters for reading. It does not infer total counts or change status/favorite. The migration runner and isolated verifier validate the new columns and check constraint. To validate against the isolated development schema only, see `isolated-development-library.md`; do not point those commands to `anime_catalog`.

The unified authenticated API and its legacy compatibility behavior are documented in `docs/library-api.md`. Manga entries are structurally supported by the unified service but writes remain unavailable with the active AniList provider, which declares anime-only support. The identity feature flag remains disabled by default. This runtime does not apply migrations automatically.

## Phase 12.3: API coexistence

Legacy operations remain compatible with the original schema and response shape. The legacy service checks schema capabilities before using identity joins. On the complete migrated schema, new legacy adds pass through the active provider's scoped identity resolver; old unverified rows remain pending and a conflicting add returns a conflict without changing the row. Both APIs share owner-scoped field mutations for status/favorite/delete. Status and favorite writes are independent, and deletes affect only personal entries, not works or provider identifiers. Legacy routes do not operate on manga-only entries without a valid anime projection.
