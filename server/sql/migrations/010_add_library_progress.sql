ALTER TABLE library_entries
    ADD COLUMN progress_count INT UNSIGNED NOT NULL DEFAULT 0,
    ADD COLUMN volumes_read INT UNSIGNED NULL DEFAULT NULL,
    ADD CONSTRAINT chk_library_volumes_require_work_identity
        CHECK (volumes_read IS NULL OR work_id IS NOT NULL);
