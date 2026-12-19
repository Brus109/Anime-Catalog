ALTER TABLE work_external_ids
    DROP FOREIGN KEY fk_work_external_ids_work,
    ADD CONSTRAINT fk_work_external_ids_work_type
        FOREIGN KEY (work_id, content_type)
        REFERENCES works(id, work_type)
        ON DELETE CASCADE;
