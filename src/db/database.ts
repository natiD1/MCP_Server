import { DatabaseSync } from 'node:sqlite';
import { join, dirname }  from 'path';
import { fileURLToPath }  from 'url';
import { mkdirSync, existsSync } from 'fs';
import { logger } from '../utils/logger.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = join(__dirname, '../../data');
export const DB_PATH  = join(DATA_DIR, 'server.db');

let _db: DatabaseSync | null = null;

export function getDatabase(): DatabaseSync {
  if (_db) return _db;

  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });

  _db = new DatabaseSync(DB_PATH);
  _db.exec('PRAGMA journal_mode = WAL');
  _db.exec('PRAGMA foreign_keys = ON');

  initializeSchema(_db);
  logger.info(`Database ready: ${DB_PATH}`);
  return _db;
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      email      TEXT UNIQUE NOT NULL,
      role       TEXT DEFAULT 'user' CHECK(role IN ('admin','user','moderator')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS posts (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title      TEXT NOT NULL,
      content    TEXT DEFAULT '',
      status     TEXT DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
      views      INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS tags (
      id    INTEGER PRIMARY KEY AUTOINCREMENT,
      name  TEXT UNIQUE NOT NULL,
      color TEXT DEFAULT '#6b7280'
    );

    CREATE TABLE IF NOT EXISTS post_tags (
      post_id INTEGER REFERENCES posts(id)  ON DELETE CASCADE,
      tag_id  INTEGER REFERENCES tags(id)   ON DELETE CASCADE,
      PRIMARY KEY (post_id, tag_id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key         TEXT PRIMARY KEY,
      value       TEXT,
      description TEXT,
      updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS logs (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      level      TEXT NOT NULL,
      message    TEXT NOT NULL,
      meta       TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_posts_user_id ON posts(user_id);
    CREATE INDEX IF NOT EXISTS idx_posts_status  ON posts(status);
    CREATE INDEX IF NOT EXISTS idx_logs_level    ON logs(level);
  `);

  const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number | bigint };
  if (Number(row.count) > 0) return;

  db.exec(`
    INSERT INTO users (name, email, role) VALUES
      ('Alice Admin',  'alice@example.com',   'admin'),
      ('Bob Builder',  'bob@example.com',     'user'),
      ('Charlie Mod',  'charlie@example.com', 'moderator'),
      ('Diana Dev',    'diana@example.com',   'user');

    INSERT INTO posts (user_id, title, content, status, views) VALUES
      (1, 'Getting Started with MCP',
          'The Model Context Protocol (MCP) lets AI models communicate with external tools and data sources.',
          'published', 342),
      (1, 'Advanced MCP Patterns',
          'Deep dive into resource templates, sampling, and tool composition for building powerful MCP servers.',
          'published', 156),
      (2, 'My Draft Post', 'Work in progress...', 'draft', 0),
      (3, 'Community Guidelines', 'Please read our community guidelines before posting.', 'published', 89),
      (4, 'Hello World!', 'This is my first post!', 'published', 23),
      (1, 'MCP Security Best Practices',
          'How to safely expose tools and resources through MCP without security vulnerabilities.',
          'published', 201);

    INSERT INTO tags (name, color) VALUES
      ('mcp',          '#3b82f6'),
      ('ai',           '#8b5cf6'),
      ('tutorial',     '#10b981'),
      ('announcement', '#ef4444'),
      ('security',     '#f59e0b');

    INSERT INTO post_tags VALUES (1,1),(1,2),(1,3),(2,1),(2,2),(3,3),(6,1),(6,5);

    INSERT INTO settings (key, value, description) VALUES
      ('app_name',         'Advanced MCP Demo', 'Application display name'),
      ('max_per_page',     '10',                'Default pagination size'),
      ('maintenance_mode', 'false',             'Toggle maintenance mode'),
      ('version',          '1.0.0',             'Application version');

    INSERT INTO logs (level, message, meta) VALUES
      ('info',  'Server started',         '{"pid":1}'),
      ('info',  'Database initialized',   '{"tables":6}'),
      ('warn',  'Slow query detected',    '{"duration_ms":450}');
  `);

  logger.info('Sample data seeded into database');
}
