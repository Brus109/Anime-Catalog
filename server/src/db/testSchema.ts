import { RowDataPacket } from 'mysql2/promise';

export interface TestSchemaConnection {
    query<T>(sql: string, values?: unknown[]): Promise<[T, unknown]>;
}

type TableNameRow = RowDataPacket & { table_name: string };

export async function getRequiredTestSchemaTables(
    connection: TestSchemaConnection,
    database: string
): Promise<Set<string>> {
    const [rows] = await connection.query<TableNameRow[]>(
        `SELECT table_name AS table_name FROM information_schema.tables
         WHERE table_schema = ? AND table_name IN ('users', 'library_entries')`,
        [database]
    );
    return new Set(rows.map(row => row.table_name));
}
