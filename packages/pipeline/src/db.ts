import { DatabaseSync } from 'node:sqlite';

/** One SQLite file holds jobs, the cost ledger and webhook deliveries. WAL keeps readers off the writer. */
export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      idem_key TEXT,
      request_hash TEXT NOT NULL,
      operation TEXT NOT NULL,
      request TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      result TEXT,
      error TEXT,
      webhook_url TEXT,
      webhook_status TEXT,
      lease_until INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS jobs_idem ON jobs(user_id, idem_key) WHERE idem_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS jobs_queue ON jobs(status, created_at);
    CREATE TABLE IF NOT EXISTS ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      micros INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('reserved','settled','released')),
      job_id TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ledger_day ON ledger(user_id, day);
  `);
  return db;
}
