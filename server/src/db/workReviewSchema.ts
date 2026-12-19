import { MigrationConnection } from './migrationRunner';

type ColumnRow = { column_name: string; column_type: string; is_nullable: string };
type IndexRow = { index_name: string; column_name: string; non_unique: number; seq_in_index: number };
type ForeignKeyRow = { constraint_name: string; column_name: string; referenced_table_name: string; referenced_column_name: string; delete_rule: string };

export async function inspectWorkReviewSchema(connection: MigrationConnection) {
    const problems: string[] = [];
    const [columnsResult] = await connection.query(`
        SELECT column_name, column_type, is_nullable FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'work_reviews'
    `);
    const columns = new Map((columnsResult as ColumnRow[]).map(row => [row.column_name, row]));
    const expectedColumns: Array<[string, string, string]> = [
        ['id', 'bigint unsigned', 'NO'], ['user_id', 'char(36)', 'NO'], ['work_id', 'bigint unsigned', 'NO'],
        ['body', 'text', 'NO'], ['contains_spoilers', 'tinyint(1)', 'NO']
    ];
    for (const [name, type, nullable] of expectedColumns) {
        const column = columns.get(name);
        if (!column || column.column_type.toLowerCase() !== type || column.is_nullable !== nullable) {
            problems.push(`${name} has an unexpected definition`);
        }
    }
    for (const name of ['created_at', 'updated_at']) {
        const column = columns.get(name);
        if (!column || column.column_type.toLowerCase() !== 'timestamp(3)' || column.is_nullable !== 'NO') {
            problems.push(`${name} must be a non-null timestamp with millisecond precision`);
        }
    }

    const [indexesResult] = await connection.query(`
        SELECT index_name, column_name, non_unique, seq_in_index FROM information_schema.statistics
        WHERE table_schema = DATABASE() AND table_name = 'work_reviews'
        ORDER BY index_name, seq_in_index
    `);
    const indexes = indexesResult as IndexRow[];
    const uniqueColumns = indexes.filter(row => row.index_name === 'uq_work_reviews_user_work').map(row => row.column_name);
    if (uniqueColumns.join(',') !== 'user_id,work_id' || indexes.find(row => row.index_name === 'uq_work_reviews_user_work')?.non_unique !== 0) {
        problems.push('unique user/work identity constraint is missing');
    }
    if (!indexes.some(row => row.index_name === 'idx_work_reviews_work' && row.column_name === 'work_id' && row.non_unique === 1)) {
        problems.push('work lookup index is missing');
    }

    const [foreignKeysResult] = await connection.query(`
        SELECT k.constraint_name, k.column_name, k.referenced_table_name, k.referenced_column_name, r.delete_rule
        FROM information_schema.key_column_usage k
        JOIN information_schema.referential_constraints r
          ON r.constraint_schema = k.constraint_schema AND r.table_name = k.table_name AND r.constraint_name = k.constraint_name
        WHERE k.constraint_schema = DATABASE() AND k.table_name = 'work_reviews'
        ORDER BY k.constraint_name, k.ordinal_position
    `);
    const foreignKeys = foreignKeysResult as ForeignKeyRow[];
    const expectedForeignKeys: Array<[string, string, string, string, string]> = [
        ['fk_work_reviews_user', 'user_id', 'users', 'id', 'CASCADE'],
        ['fk_work_reviews_work', 'work_id', 'works', 'id', 'RESTRICT']
    ];
    for (const [name, column, table, refColumn, deleteRule] of expectedForeignKeys) {
        const fk = foreignKeys.find(row => row.constraint_name === name);
        if (!fk || fk.column_name !== column || fk.referenced_table_name !== table || fk.referenced_column_name !== refColumn || fk.delete_rule !== deleteRule) {
            problems.push(`${name} has an unexpected definition`);
        }
    }
    return { valid: problems.length === 0, problems };
}

export async function workReviewsMigrationApplied(connection: MigrationConnection) {
    return (await inspectWorkReviewSchema(connection)).valid;
}
