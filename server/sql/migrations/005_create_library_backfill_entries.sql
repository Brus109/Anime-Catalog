CREATE TABLE IF NOT EXISTS library_identity_backfill_entries (
    run_id CHAR(36) NOT NULL,
    library_entry_id BIGINT UNSIGNED NOT NULL,
    work_id BIGINT UNSIGNED NULL,
    provider VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
    content_type ENUM('ANIME', 'MANGA', 'UNKNOWN') NULL,
    external_id VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
    outcome ENUM('MIGRATED', 'ALREADY_MIGRATED', 'PENDING_UNKNOWN_SOURCE', 'INCONSISTENT') NOT NULL,
    detail VARCHAR(500) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (run_id, library_entry_id),
    CONSTRAINT fk_library_identity_audit_run
        FOREIGN KEY (run_id) REFERENCES library_identity_backfill_runs(id) ON DELETE CASCADE,
    CONSTRAINT fk_library_identity_audit_entry
        FOREIGN KEY (library_entry_id) REFERENCES library_entries(id) ON DELETE CASCADE,
    CONSTRAINT fk_library_identity_audit_work
        FOREIGN KEY (work_id) REFERENCES works(id) ON DELETE SET NULL,
    INDEX idx_library_identity_audit_entry (library_entry_id),
    INDEX idx_library_identity_audit_outcome (run_id, outcome)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
