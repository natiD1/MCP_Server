import { getDatabase } from '../db/database.js';
import { logger } from '../utils/logger.js';
export const databaseTools = [
    {
        name: 'db_query',
        description: 'Execute a SELECT query on the SQLite database. Returns results as a formatted table.',
        inputSchema: {
            type: 'object',
            properties: {
                sql: { type: 'string', description: 'SQL SELECT statement' },
                params: { type: 'array', description: 'Query parameters (for ? placeholders)', items: {} },
                format: { type: 'string', enum: ['table', 'json', 'csv'], default: 'table', description: 'Output format' },
                limit: { type: 'number', description: 'Max rows to return (default 100)', default: 100 },
            },
            required: ['sql'],
        },
    },
    {
        name: 'db_execute',
        description: 'Execute an INSERT, UPDATE, DELETE, or DDL statement on the SQLite database.',
        inputSchema: {
            type: 'object',
            properties: {
                sql: { type: 'string', description: 'SQL statement (INSERT/UPDATE/DELETE/CREATE/DROP/ALTER)' },
                params: { type: 'array', description: 'Query parameters (for ? placeholders)', items: {} },
            },
            required: ['sql'],
        },
    },
    {
        name: 'db_tables',
        description: 'List all tables in the database with row counts and size info.',
        inputSchema: {
            type: 'object',
            properties: {},
        },
    },
    {
        name: 'db_schema',
        description: 'Get the schema (columns, types, constraints) for a table.',
        inputSchema: {
            type: 'object',
            properties: {
                table: { type: 'string', description: 'Table name (omit to get all tables)' },
            },
        },
    },
    {
        name: 'db_transaction',
        description: 'Execute multiple SQL statements in a single atomic transaction.',
        inputSchema: {
            type: 'object',
            properties: {
                statements: {
                    type: 'array',
                    description: 'Array of SQL statement objects',
                    items: {
                        type: 'object',
                        properties: {
                            sql: { type: 'string' },
                            params: { type: 'array', items: {} },
                        },
                        required: ['sql'],
                    },
                },
            },
            required: ['statements'],
        },
    },
];
function text(s) {
    return [{ type: 'text', text: s }];
}
function err(s) {
    return { content: text(`Error: ${s}`), isError: true };
}
export async function handleDatabaseTool(name, args) {
    try {
        switch (name) {
            case 'db_query': return dbQueryTool(args);
            case 'db_execute': return dbExecuteTool(args);
            case 'db_tables': return dbTablesTool();
            case 'db_schema': return dbSchemaTool(args);
            case 'db_transaction': return dbTransactionTool(args);
            default: return err(`Unknown database tool: ${name}`);
        }
    }
    catch (e) {
        logger.error(`Database tool error [${name}]:`, e);
        return err(e instanceof Error ? e.message : String(e));
    }
}
// ─── Implementations ─────────────────────────────────────────────────────────
function dbQueryTool(args) {
    const sql = String(args.sql);
    const params = args.params ?? [];
    const format = String(args.format ?? 'table');
    const limit = args.limit ?? 100;
    // Safety: only allow read operations
    const normalized = sql.trim().toLowerCase();
    if (!normalized.startsWith('select') &&
        !normalized.startsWith('with') &&
        !normalized.startsWith('explain') &&
        !normalized.startsWith('pragma')) {
        return err('db_query only allows SELECT/WITH/EXPLAIN/PRAGMA. Use db_execute for modifications.');
    }
    const db = getDatabase();
    const rows = db.prepare(sql).all(...params);
    const limited = rows.slice(0, limit);
    const truncated = rows.length > limit;
    if (limited.length === 0) {
        return { content: text(`Query returned 0 rows.\nSQL: ${sql}`) };
    }
    let output;
    if (format === 'json') {
        output = JSON.stringify(limited, null, 2);
    }
    else if (format === 'csv') {
        const cols = Object.keys(limited[0]);
        const csvRows = [
            cols.join(','),
            ...limited.map(r => cols.map(c => csvEscape(String(r[c] ?? ''))).join(',')),
        ];
        output = csvRows.join('\n');
    }
    else {
        // Table format
        output = formatTable(limited);
    }
    const suffix = truncated ? `\n\n[Showing ${limit} of ${rows.length} rows]` : `\n\n[${limited.length} row(s)]`;
    return { content: text(`SQL: ${sql}\n\n${output}${suffix}`) };
}
function dbExecuteTool(args) {
    const sql = String(args.sql);
    const params = args.params ?? [];
    // Block dangerous operations
    const normalized = sql.trim().toLowerCase();
    if (normalized.startsWith('select') || normalized.startsWith('pragma')) {
        return err('Use db_query for SELECT statements.');
    }
    const db = getDatabase();
    const stmt = db.prepare(sql);
    const info = stmt.run(...params);
    const result = {
        changes: info.changes,
        lastInsertId: info.lastInsertRowid,
        sql,
    };
    return { content: text(`Executed successfully.\n${JSON.stringify(result, null, 2)}`) };
}
function dbTablesTool() {
    const db = getDatabase();
    const tables = db.prepare(`
    SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all();
    const rows = tables.map(({ name }) => {
        const { count } = db.prepare(`SELECT COUNT(*) as count FROM "${name}"`).get();
        const info = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name=?`).get(name);
        return { table: name, rows: Number(count), sql_preview: (info?.sql?.substring(0, 80) ?? '') + '...' };
    });
    return { content: text(`Tables in database (${tables.length}):\n\n${formatTable(rows)}`) };
}
function dbSchemaTool(args) {
    const db = getDatabase();
    const table = args.table;
    if (table) {
        const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
        const fks = db.prepare(`PRAGMA foreign_key_list("${table}")`).all();
        const idxs = db.prepare(`PRAGMA index_list("${table}")`).all();
        const parts = [
            `Schema for table: ${table}`,
            '',
            '--- Columns ---',
            formatTable(cols),
        ];
        if (fks.length > 0) {
            parts.push('', '--- Foreign Keys ---', formatTable(fks));
        }
        if (idxs.length > 0) {
            parts.push('', '--- Indexes ---', formatTable(idxs));
        }
        const createSql = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name=?`).get(table)?.sql;
        if (createSql)
            parts.push('', '--- CREATE Statement ---', createSql);
        return { content: text(parts.join('\n')) };
    }
    // All tables schema
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all();
    const parts = [];
    for (const { name } of tables) {
        const cols = db.prepare(`PRAGMA table_info("${name}")`).all();
        const sql = db.prepare(`SELECT sql FROM sqlite_master WHERE name=?`).get(name)?.sql ?? '';
        parts.push(`\n=== ${name} ===\n${sql}\n`);
        parts.push(formatTable(cols), '');
    }
    return { content: text(`Full Database Schema:\n${parts.join('\n')}`) };
}
function dbTransactionTool(args) {
    const statements = args.statements;
    if (!Array.isArray(statements) || statements.length === 0) {
        return err('statements must be a non-empty array');
    }
    const db = getDatabase();
    const results = [];
    db.exec('BEGIN');
    try {
        for (const { sql, params = [] } of statements) {
            const stmt = db.prepare(sql);
            const p = params;
            const normalized = sql.trim().toLowerCase();
            if (normalized.startsWith('select') || normalized.startsWith('with')) {
                const rows = stmt.all(...p);
                results.push({ sql, rows, type: 'select' });
            }
            else {
                const info = stmt.run(...p);
                results.push({ sql, changes: info.changes, lastInsertId: info.lastInsertRowid, type: 'execute' });
            }
        }
        db.exec('COMMIT');
    }
    catch (e) {
        db.exec('ROLLBACK');
        throw e;
    }
    return { content: text(`Transaction completed (${statements.length} statements):\n\n${JSON.stringify(results, null, 2)}`) };
}
// ─── Helpers ──────────────────────────────────────────────────────────────────
function formatTable(rows) {
    if (rows.length === 0)
        return '(empty)';
    const cols = Object.keys(rows[0]);
    const widths = cols.map(c => Math.max(c.length, ...rows.map(r => String(r[c] ?? '').length)));
    const sep = widths.map(w => '─'.repeat(w + 2)).join('┼');
    const head = cols.map((c, i) => ` ${c.padEnd(widths[i])} `).join('│');
    const body = rows.map(r => cols.map((c, i) => ` ${String(r[c] ?? '').padEnd(widths[i])} `).join('│'));
    return [`┌${sep}┐`, `│${head}│`, `├${sep}┤`, ...body.map(l => `│${l}│`), `└${sep}┘`].join('\n');
}
function csvEscape(value) {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
        return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
}
//# sourceMappingURL=database.js.map