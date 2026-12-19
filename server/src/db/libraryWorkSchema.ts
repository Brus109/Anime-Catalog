export interface LibraryWorkSchemaQuery {
    query(sql: string): Promise<[unknown, unknown]>;
}

type ColumnMetadata = { column_name: unknown; is_nullable: unknown; column_type: unknown };
type IndexMetadata = {
    index_name: unknown;
    non_unique: unknown;
    seq_in_index: unknown;
    column_name: unknown;
    sub_part: unknown;
};
type ForeignKeyMetadata = {
    constraint_name: unknown;
    column_name: unknown;
    referenced_table_name: unknown;
    referenced_column_name: unknown;
    delete_rule: unknown;
    update_rule: unknown;
    engine: unknown;
};
type CheckMetadata = { check_clause: unknown };

export type LibraryWorkSchemaStatus = { valid: boolean; problems: string[] };

function rowsFrom<T>(result: unknown): T[] {
    return Array.isArray(result) ? result as T[] : [];
}

function strictInteger(value: unknown): number | null {
    if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
    if (typeof value === 'bigint') {
        return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
    }
    if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) {
        const parsed = BigInt(value);
        return parsed <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(parsed) : null;
    }
    return null;
}

function normalizeCheckClause(value: unknown): string {
    return typeof value === 'string' ? value.toLowerCase().replace(/[\s`()]/g, '') : '';
}

function validateIndex(rows: IndexMetadata[], name: string, expectedColumns: string[]): boolean {
    const entries = rows.filter(row => row.index_name === name);
    if (entries.length !== expectedColumns.length) return false;

    const ordered = [...entries].sort((left, right) => {
        const leftSequence = strictInteger(left.seq_in_index);
        const rightSequence = strictInteger(right.seq_in_index);
        return (leftSequence ?? Number.MAX_SAFE_INTEGER) - (rightSequence ?? Number.MAX_SAFE_INTEGER);
    });

    return ordered.every((row, index) =>
        strictInteger(row.non_unique) === 0
        && strictInteger(row.seq_in_index) === index + 1
        && row.column_name === expectedColumns[index]
        && row.sub_part === null
    );
}

export async function inspectLibraryWorkSchema(connection: LibraryWorkSchemaQuery): Promise<LibraryWorkSchemaStatus> {
    const problems: string[] = [];
    const [columnResult] = await connection.query(`
        SELECT column_name AS column_name, is_nullable AS is_nullable, column_type AS column_type
        FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'library_entries'
          AND column_name IN ('anime_id', 'work_id')
    `);
    const columns = rowsFrom<ColumnMetadata>(columnResult);
    const animeId = columns.filter(column => column.column_name === 'anime_id');
    const workId = columns.filter(column => column.column_name === 'work_id');
    if (animeId.length !== 1 || animeId[0]?.is_nullable !== 'YES' || animeId[0]?.column_type !== 'int unsigned') {
        problems.push('anime_id must be INT UNSIGNED NULL');
    }
    if (workId.length !== 1 || workId[0]?.is_nullable !== 'YES' || workId[0]?.column_type !== 'bigint unsigned') {
        problems.push('work_id must be BIGINT UNSIGNED NULL');
    }

    const [indexResult] = await connection.query(`
        SELECT index_name AS index_name, non_unique AS non_unique,
               seq_in_index AS seq_in_index, column_name AS column_name,
               sub_part AS sub_part
        FROM information_schema.statistics
        WHERE table_schema = DATABASE() AND table_name = 'library_entries'
          AND index_name IN ('uq_library_user_anime', 'uq_library_user_work')
    `);
    const indexes = rowsFrom<IndexMetadata>(indexResult);
    if (!validateIndex(indexes, 'uq_library_user_anime', ['user_id', 'anime_id'])) {
        problems.push('unique index uq_library_user_anime(user_id, anime_id) is missing or incorrect');
    }
    if (!validateIndex(indexes, 'uq_library_user_work', ['user_id', 'work_id'])) {
        problems.push('unique index uq_library_user_work(user_id, work_id) is missing or incorrect');
    }

    const [foreignKeyResult] = await connection.query(`
        SELECT child.constraint_name AS constraint_name,
               child.column_name AS column_name,
               child.referenced_table_name AS referenced_table_name,
               child.referenced_column_name AS referenced_column_name,
               rc.delete_rule AS delete_rule,
               rc.update_rule AS update_rule,
               table_info.engine AS engine
        FROM information_schema.key_column_usage AS child
        JOIN information_schema.referential_constraints AS rc
          ON rc.constraint_schema = child.constraint_schema
         AND rc.constraint_name = child.constraint_name
         AND rc.table_name = child.table_name
        JOIN information_schema.tables AS table_info
          ON table_info.table_schema = child.constraint_schema
         AND table_info.table_name = child.table_name
        WHERE child.constraint_schema = DATABASE()
          AND child.table_name = 'library_entries'
          AND child.constraint_name = 'fk_library_entries_work_identity'
        ORDER BY child.ordinal_position
    `);
    const foreignKeys = rowsFrom<ForeignKeyMetadata>(foreignKeyResult);
    const foreignKeyIsRestrictive = foreignKeys.length === 1
        && foreignKeys[0]?.constraint_name === 'fk_library_entries_work_identity'
        && foreignKeys[0]?.column_name === 'work_id'
        && foreignKeys[0]?.referenced_table_name === 'works'
        && foreignKeys[0]?.referenced_column_name === 'id'
        && foreignKeys[0]?.engine === 'InnoDB'
        && ['RESTRICT', 'NO ACTION'].includes(String(foreignKeys[0]?.delete_rule).toUpperCase())
        && ['RESTRICT', 'NO ACTION'].includes(String(foreignKeys[0]?.update_rule).toUpperCase());
    if (!foreignKeyIsRestrictive) {
        problems.push('fk_library_entries_work_identity(work_id -> works.id) must be restrictive on InnoDB');
    }

    const [checkResult] = await connection.query(`
        SELECT check_clause AS check_clause
        FROM information_schema.check_constraints
        WHERE constraint_schema = DATABASE()
          AND constraint_name = 'chk_library_entry_has_identity'
        LIMIT 1
    `);
    const check = rowsFrom<CheckMetadata>(checkResult)[0]?.check_clause;
    if (normalizeCheckClause(check) !== 'anime_idisnotnullorwork_idisnotnull') {
        problems.push('chk_library_entry_has_identity must require anime_id IS NOT NULL OR work_id IS NOT NULL');
    }

    return { valid: problems.length === 0, problems };
}

export async function inspectLibraryFavoritesSchema(connection: LibraryWorkSchemaQuery): Promise<LibraryWorkSchemaStatus> {
    const [result] = await connection.query(`
        SELECT column_name AS column_name, column_type AS column_type,
               is_nullable AS is_nullable, column_default AS column_default
        FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'library_entries'
          AND column_name = 'is_favorite'
    `);
    const column = rowsFrom<{ column_name: unknown; column_type: unknown; is_nullable: unknown; column_default: unknown }>(result)[0];
    const defaultValue = typeof column?.column_default === 'string'
        ? column.column_default.toLowerCase()
        : column?.column_default;
    const valid = column?.column_name === 'is_favorite'
        && column.column_type === 'tinyint(1)'
        && column.is_nullable === 'NO'
        && (defaultValue === '0' || defaultValue === "b'0'" || defaultValue === 0);
    return {
        valid: Boolean(valid),
        problems: valid ? [] : ['is_favorite must be BOOLEAN NOT NULL DEFAULT FALSE']
    };
}

export async function inspectLibraryProgressSchema(connection: LibraryWorkSchemaQuery): Promise<LibraryWorkSchemaStatus> {
    const problems: string[] = [];
    const [columnResult] = await connection.query(`
        SELECT column_name AS column_name, column_type AS column_type,
               is_nullable AS is_nullable, column_default AS column_default
        FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'library_entries'
          AND column_name IN ('progress_count', 'volumes_read')
    `);
    const columns = rowsFrom<{ column_name: unknown; column_type: unknown; is_nullable: unknown; column_default: unknown }>(columnResult);
    const progress = columns.filter(column => column.column_name === 'progress_count');
    const volumes = columns.filter(column => column.column_name === 'volumes_read');
    const progressDefault = progress[0]?.column_default;
    if (progress.length !== 1 || progress[0]?.column_type !== 'int unsigned'
        || progress[0]?.is_nullable !== 'NO' || !(progressDefault === 0 || progressDefault === '0')) {
        problems.push('progress_count must be INT UNSIGNED NOT NULL DEFAULT 0');
    }
    if (volumes.length !== 1 || volumes[0]?.column_type !== 'int unsigned'
        || volumes[0]?.is_nullable !== 'YES' || volumes[0]?.column_default !== null) {
        problems.push('volumes_read must be INT UNSIGNED NULL DEFAULT NULL');
    }

    const [checkResult] = await connection.query(`
        SELECT check_clause AS check_clause
        FROM information_schema.check_constraints
        WHERE constraint_schema = DATABASE()
          AND constraint_name = 'chk_library_volumes_require_work_identity'
        LIMIT 1
    `);
    const clause = rowsFrom<CheckMetadata>(checkResult)[0]?.check_clause;
    if (normalizeCheckClause(clause) !== 'volumes_readisnullorwork_idisnotnull') {
        problems.push('chk_library_volumes_require_work_identity must require a work identity for volume progress');
    }
    return { valid: problems.length === 0, problems };
}

export async function inspectLibraryPersonalScoreSchema(connection: LibraryWorkSchemaQuery): Promise<LibraryWorkSchemaStatus> {
    const problems: string[] = [];
    const [columnResult] = await connection.query(`
        SELECT column_name AS column_name, column_type AS column_type,
               is_nullable AS is_nullable, column_default AS column_default
        FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'library_entries'
          AND column_name = 'personal_score'
    `);
    const column = rowsFrom<{ column_name: unknown; column_type: unknown; is_nullable: unknown; column_default: unknown }>(columnResult)[0];
    if (column?.column_name !== 'personal_score' || column.column_type !== 'tinyint unsigned'
        || column.is_nullable !== 'YES' || column.column_default !== null) {
        problems.push('personal_score must be TINYINT UNSIGNED NULL DEFAULT NULL');
    }
    const [checkResult] = await connection.query(`
        SELECT check_clause AS check_clause
        FROM information_schema.check_constraints
        WHERE constraint_schema = DATABASE()
          AND constraint_name = 'chk_library_personal_score_range'
        LIMIT 1
    `);
    const clause = rowsFrom<CheckMetadata>(checkResult)[0]?.check_clause;
    if (normalizeCheckClause(clause) !== 'personal_scoreisnullorpersonal_scorebetween1and10') {
        problems.push('chk_library_personal_score_range must allow NULL or scores from 1 through 10');
    }
    return { valid: problems.length === 0, problems };
}
