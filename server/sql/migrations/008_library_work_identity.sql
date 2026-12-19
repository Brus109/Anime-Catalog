ALTER TABLE library_entries
    MODIFY COLUMN anime_id INT UNSIGNED NULL,
    ADD UNIQUE INDEX uq_library_user_work (user_id, work_id),
    DROP FOREIGN KEY fk_library_entries_work,
    ADD CONSTRAINT fk_library_entries_work_identity
        FOREIGN KEY (work_id) REFERENCES works(id),
    ADD CONSTRAINT chk_library_entry_has_identity
        CHECK (anime_id IS NOT NULL OR work_id IS NOT NULL);
