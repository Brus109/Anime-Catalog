ALTER TABLE library_entries
    ADD COLUMN work_id BIGINT UNSIGNED NULL,
    ADD INDEX idx_library_work_id (work_id),
    ADD CONSTRAINT fk_library_entries_work
        FOREIGN KEY (work_id) REFERENCES works(id) ON DELETE SET NULL;
