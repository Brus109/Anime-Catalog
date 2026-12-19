CREATE TABLE IF NOT EXISTS library_identity_backfill_runs (
    id CHAR(36) NOT NULL PRIMARY KEY,
    status ENUM('RUNNING', 'COMPLETED', 'FAILED') NOT NULL,
    started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP NULL,
    summary_json JSON NULL,
    error_message VARCHAR(1000) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
