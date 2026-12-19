ALTER TABLE library_entries
    ADD COLUMN personal_score TINYINT UNSIGNED NULL DEFAULT NULL,
    ADD CONSTRAINT chk_library_personal_score_range
        CHECK (personal_score IS NULL OR personal_score BETWEEN 1 AND 10);
