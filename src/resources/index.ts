import { readFile, stat, readdir } from 'fs/promises';
import { join, extname } from 'path';
import { cpus, totalmem, freemem, uptime, platform } from 'os';
import type { Resource } from '@modelcontextprotocol/sdk/types.js';
import { getDatabase, DB_PATH } from '../db/database.js';
import { allTools } from '../tools/index.js';
import { logger } from '../utils/logger.js';

// ─── Static resources ────────────────────────────────────────────────────────
// These are listed upfront to give the client a quick overview.

export function getStaticResources(): Resource[] {
  return [
    {
      uri:         'system://info',
      name:        'System Information',
      description: 'Live system info: OS, CPU, memory, Node.js version',
      mimeType:    'application/json',
    },
    {
      uri:         'system://env',
      name:        'Environment Variables',
      description: 'Safe environment variables (no secrets)',
      mimeType:    'application/json',
    },
    {
      uri:         'db://schema',
      name:        'Database Schema',
      description: 'Full schema of all tables in the SQLite database',
      mimeType:    'text/plain',
    },
    {
      uri:         'db://stats',
      name:        'Database Statistics',
      description: 'Row counts, table sizes, and database file info',
      mimeType:    'application/json',
    },
    {
      uri:         `file://${DB_PATH.replace(/\\/g, '/')}`,
      name:        'SQLite Database File',
      description: 'The raw SQLite database file',
      mimeType:    'application/octet-stream',
    },
    {
      uri:         'server://config',
      name:        'Server Configuration',
      description: 'MCP server capabilities and registered tools/prompts',
      mimeType:    'application/json',
    },
  ];
}

// ─── Resource templates (dynamic) ────────────────────────────────────────────
// Clients can construct URIs from these templates.

export function getResourceTemplates() {
  return [
    {
      uriTemplate: 'file://{path}',
      name:        'Local File',
      description: 'Access any local file by absolute path. E.g. file:///c:/xampp/htdocs/mcp/package.json',
      mimeType:    'text/plain',
    },
    {
      uriTemplate: 'dir://{path}',
      name:        'Directory Listing',
      description: 'List files in a directory. E.g. dir:///c:/xampp/htdocs/mcp/src',
      mimeType:    'text/plain',
    },
    {
      uriTemplate: 'db://table/{name}',
      name:        'Database Table',
      description: 'Read all rows from a database table. E.g. db://table/users',
      mimeType:    'application/json',
    },
    {
      uriTemplate: 'db://query/{sql}',
      name:        'Database Query Result',
      description: 'Execute a read-only SQL query (URL-encoded). E.g. db://query/SELECT%20*%20FROM%20users',
      mimeType:    'application/json',
    },
  ];
}

// ─── Resource reader ──────────────────────────────────────────────────────────

export async function readResource(uri: string) {
  logger.debug(`Reading resource: ${uri}`);

  try {
    // system:// resources
    if (uri === 'system://info')    return systemInfoResource();
    if (uri === 'system://env')     return systemEnvResource();
    if (uri === 'server://config')  return serverConfigResource();

    // db:// resources
    if (uri === 'db://schema')      return dbSchemaResource();
    if (uri === 'db://stats')       return dbStatsResource();
    if (uri.startsWith('db://table/')) return dbTableResource(uri.replace('db://table/', ''));
    if (uri.startsWith('db://query/')) return dbQueryResource(decodeURIComponent(uri.replace('db://query/', '')));

    // file:// resources
    if (uri.startsWith('file://'))  return fileResource(uriToPath(uri));

    // dir:// resources
    if (uri.startsWith('dir://'))   return dirResource(uriToPath(uri.replace('dir://', 'file://')));

    return errorResource(uri, `Unknown resource URI scheme: ${uri}`);
  } catch (e) {
    logger.error(`Resource read error [${uri}]:`, e);
    return errorResource(uri, e instanceof Error ? e.message : String(e));
  }
}

// ─── Resource implementations ─────────────────────────────────────────────────

function systemInfoResource() {
  const info = {
    os:       { platform: platform(), arch: process.arch },
    cpu:      { model: cpus()[0]?.model, cores: cpus().length, speed_mhz: cpus()[0]?.speed },
    memory:   { total_mb: Math.round(totalmem() / 1024 / 1024), free_mb: Math.round(freemem() / 1024 / 1024) },
    node:     { version: process.version, pid: process.pid },
    uptime_s: Math.floor(uptime()),
    cwd:      process.cwd(),
    timestamp: new Date().toISOString(),
  };

  return textContent('system://info', 'application/json', JSON.stringify(info, null, 2));
}

function systemEnvResource() {
  const SAFE_KEYS = ['PATH', 'HOME', 'USER', 'USERPROFILE', 'USERNAME', 'COMPUTERNAME',
    'NODE_ENV', 'OS', 'PROCESSOR_ARCHITECTURE', 'TEMP', 'TMP', 'APPDATA'];

  const safeEnv = Object.fromEntries(
    Object.entries(process.env)
      .filter(([k]) => SAFE_KEYS.some(s => k.toUpperCase().includes(s)))
  );
  return textContent('system://env', 'application/json', JSON.stringify(safeEnv, null, 2));
}

function serverConfigResource() {
  const config = {
    server:     { name: 'advanced-mcp-server', version: '1.0.0' },
    capabilities: ['tools', 'resources', 'prompts', 'sampling'],
    tools:        (allTools as { name: string; description: string }[]).map(t => ({ name: t.name, description: t.description })),
  };
  return textContent('server://config', 'application/json', JSON.stringify(config, null, 2));
}

function dbSchemaResource() {
  const db = getDatabase();
  const tables = db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
  ).all() as { name: string }[];

  const parts: string[] = ['=== SQLite Database Schema ===\n'];

  for (const { name } of tables) {
    const sql   = (db.prepare(`SELECT sql FROM sqlite_master WHERE name=?`).get(name) as { sql?: string })?.sql ?? '';
    const cols  = db.prepare(`PRAGMA table_info("${name}")`).all() as Record<string, unknown>[];
    parts.push(`\n-- Table: ${name} --`);
    parts.push(sql);
    parts.push(`-- Columns: ${cols.map((c: Record<string, unknown>) => `${c.name} ${c.type}`).join(', ')}\n`);
  }

  return textContent('db://schema', 'text/plain', parts.join('\n'));
}

function dbStatsResource() {
  const db = getDatabase();
  const tables = db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
  ).all() as { name: string }[];

  const stats: Record<string, unknown>[] = tables.map(({ name }) => {
    const { count } = db.prepare(`SELECT COUNT(*) as count FROM "${name}"`).get() as { count: number };
    return { table: name, rows: count };
  });

  const pageSize    = Number((db.prepare('PRAGMA page_size').get()    as { page_size:    number })?.page_size    ?? 4096);
  const pageCount   = Number((db.prepare('PRAGMA page_count').get()   as { page_count:   number })?.page_count   ?? 0);
  const cacheSize   = Number((db.prepare('PRAGMA cache_size').get()   as { cache_size:   number })?.cache_size   ?? 0);
  const journalMode = String((db.prepare('PRAGMA journal_mode').get() as { journal_mode: string })?.journal_mode ?? 'delete');

  const result = {
    database: {
      path:          DB_PATH,
      size_bytes:    pageSize * pageCount,
      page_size:     pageSize,
      page_count:    pageCount,
      cache_size:    cacheSize,
      journal_mode:  journalMode,
    },
    tables: stats,
    generated_at: new Date().toISOString(),
  };

  return textContent('db://stats', 'application/json', JSON.stringify(result, null, 2));
}

function dbTableResource(tableName: string) {
  const db   = getDatabase();
  const rows = db.prepare(`SELECT * FROM "${tableName}" LIMIT 500`).all();
  return textContent(`db://table/${tableName}`, 'application/json', JSON.stringify(rows, null, 2));
}

function dbQueryResource(sql: string) {
  const db = getDatabase();

  const normalized = sql.trim().toLowerCase();
  if (!normalized.startsWith('select') && !normalized.startsWith('with')) {
    return errorResource(`db://query/${sql}`, 'Only SELECT queries are allowed via resource URIs');
  }

  const rows = db.prepare(sql).all();
  return textContent(`db://query/${sql}`, 'application/json', JSON.stringify(rows, null, 2));
}

async function fileResource(filePath: string) {
  const s = await stat(filePath);

  if (s.isDirectory()) {
    // Fall back to directory listing
    return dirResource(filePath);
  }

  if (s.size > 2 * 1024 * 1024) {
    return errorResource(`file://${filePath}`, `File too large: ${(s.size / 1024 / 1024).toFixed(1)} MB (limit 2 MB)`);
  }

  const buf  = await readFile(filePath);
  const ext  = extname(filePath).toLowerCase();
  const mime = getMimeType(ext);

  if (isTextMime(mime)) {
    return textContent(`file://${filePath}`, mime, buf.toString('utf-8'));
  } else {
    return blobContent(`file://${filePath}`, mime, buf.toString('base64'));
  }
}

async function dirResource(dirPath: string) {
  const items = await readdir(dirPath, { withFileTypes: true });

  const entries = await Promise.all(
    items.map(async item => {
      const fp = join(dirPath, item.name);
      const s  = await stat(fp).catch(() => null);
      return {
        name:     item.name,
        type:     item.isDirectory() ? 'directory' : item.isSymbolicLink() ? 'symlink' : 'file',
        size:     s?.size,
        modified: s?.mtime.toISOString(),
      };
    })
  );

  entries.sort((a, b) => {
    if (a.type === 'directory' && b.type !== 'directory') return -1;
    if (a.type !== 'directory' && b.type === 'directory') return 1;
    return a.name.localeCompare(b.name);
  });

  return textContent(
    `dir://${dirPath}`,
    'application/json',
    JSON.stringify({ path: dirPath, entries, count: entries.length }, null, 2)
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function textContent(uri: string, mimeType: string, text: string) {
  return { contents: [{ uri, mimeType, text }] };
}

function blobContent(uri: string, mimeType: string, blob: string) {
  return { contents: [{ uri, mimeType, blob }] };
}

function errorResource(uri: string, message: string) {
  return { contents: [{ uri, mimeType: 'text/plain', text: `Error: ${message}` }] };
}

function uriToPath(uri: string): string {
  // file:///c:/xampp/... -> c:/xampp/...
  return uri.replace(/^file:\/\/\/?/, '').replace(/\//g, process.platform === 'win32' ? '\\' : '/');
}

function getMimeType(ext: string): string {
  const map: Record<string, string> = {
    '.ts': 'text/plain', '.tsx': 'text/plain', '.js': 'application/javascript',
    '.jsx': 'application/javascript', '.json': 'application/json',
    '.html': 'text/html', '.css': 'text/css', '.md': 'text/markdown',
    '.txt': 'text/plain', '.xml': 'application/xml', '.yaml': 'application/yaml',
    '.yml': 'application/yaml', '.sh': 'text/x-sh', '.py': 'text/x-python',
    '.php': 'text/x-php', '.sql': 'text/x-sql', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
  };
  return map[ext] ?? 'application/octet-stream';
}

function isTextMime(mime: string): boolean {
  return mime.startsWith('text/') || mime.includes('json') || mime.includes('javascript') ||
    mime.includes('xml') || mime.includes('yaml') || mime.includes('sql') ||
    mime.includes('python') || mime.includes('php');
}
