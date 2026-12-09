import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { JobRequest, Operation } from './types.ts';

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export interface JobResult {
  key: string;
  url: string;
  mime: string;
  bytes: number;
  provider: string;
  costUsd: number;
  attempts: Array<{ provider: string; attempt: number; ok: boolean; error?: string }>;
}

export interface Job {
  id: string;
  userId: string;
  operation: Operation;
  request: JobRequest;
  status: JobStatus;
  attempts: number;
  result?: JobResult;
  error?: string;
  webhookUrl?: string;
  webhookStatus?: 'pending' | 'delivered' | 'failed';
  createdAt: number;
  updatedAt: number;
}

export class IdempotencyConflict extends Error {
  constructor(readonly existing: Job) {
    super('this Idempotency-Key was already used with a different request');
    this.name = 'IdempotencyConflict';
  }
}

interface Row {
  id: string;
  user_id: string;
  operation: string;
  request: string;
  status: string;
  attempts: number;
  result: string | null;
  error: string | null;
  webhook_url: string | null;
  webhook_status: string | null;
  created_at: number;
  updated_at: number;
  request_hash: string;
}

const fromRow = (r: Row): Job => ({
  id: r.id,
  userId: r.user_id,
  operation: r.operation as Operation,
  request: JSON.parse(r.request) as JobRequest,
  status: r.status as JobStatus,
  attempts: r.attempts,
  ...(r.result ? { result: JSON.parse(r.result) as JobResult } : {}),
  ...(r.error ? { error: r.error } : {}),
  ...(r.webhook_url ? { webhookUrl: r.webhook_url } : {}),
  ...(r.webhook_status ? { webhookStatus: r.webhook_status as Job['webhookStatus'] } : {}),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Stable hash of a request: key order does not matter. */
export function requestHash(req: JobRequest): string {
  const sorted = (v: unknown): unknown =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
        )
      : v;
  return createHash('sha256')
    .update(JSON.stringify(sorted(req)))
    .digest('hex');
}

/** SQLite-backed job queue with leases, so a crashed worker's jobs are picked up again. */
export class JobQueue {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Creates a job, or returns the existing one when the same user repeats an Idempotency-Key
   * with an identical request. The same key with a different request is a conflict.
   */
  enqueue(input: { userId: string; request: JobRequest; idempotencyKey?: string; webhookUrl?: string }): {
    job: Job;
    created: boolean;
  } {
    const hash = requestHash(input.request);
    const t = this.now();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (input.idempotencyKey) {
        const prev = this.db
          .prepare('SELECT * FROM jobs WHERE user_id=? AND idem_key=?')
          .get(input.userId, input.idempotencyKey) as Row | undefined;
        if (prev) {
          this.db.exec('COMMIT');
          if (prev.request_hash !== hash) throw new IdempotencyConflict(fromRow(prev));
          return { job: fromRow(prev), created: false };
        }
      }
      const id = `job_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
      this.db
        .prepare(
          `INSERT INTO jobs (id,user_id,idem_key,request_hash,operation,request,status,webhook_url,webhook_status,created_at,updated_at)
           VALUES (?,?,?,?,?,?,'queued',?,?,?,?)`,
        )
        .run(
          id,
          input.userId,
          input.idempotencyKey ?? null,
          hash,
          input.request.operation,
          JSON.stringify(input.request),
          input.webhookUrl ?? null,
          input.webhookUrl ? 'pending' : null,
          t,
          t,
        );
      this.db.exec('COMMIT');
      return { job: this.get(id) as Job, created: true };
    } catch (err) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      throw err;
    }
  }

  get(id: string, userId?: string): Job | undefined {
    const row = (
      userId
        ? this.db.prepare('SELECT * FROM jobs WHERE id=? AND user_id=?').get(id, userId)
        : this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id)
    ) as Row | undefined;
    return row ? fromRow(row) : undefined;
  }

  list(userId: string, limit = 20): Job[] {
    return (
      this.db
        .prepare('SELECT * FROM jobs WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT ?')
        .all(userId, limit) as unknown as Row[]
    ).map(fromRow);
  }

  /** Oldest queued job, or a running job whose lease expired. */
  claim(leaseMs = 120_000): Job | undefined {
    const t = this.now();
    const row = this.db
      .prepare(
        `UPDATE jobs SET status='running', attempts=attempts+1, lease_until=?, updated_at=?
         WHERE id = (SELECT id FROM jobs WHERE status='queued' OR (status='running' AND lease_until < ?)
                     ORDER BY created_at, id LIMIT 1)
         RETURNING *`,
      )
      .get(t + leaseMs, t, t) as Row | undefined;
    return row ? fromRow(row) : undefined;
  }

  complete(id: string, result: JobResult): void {
    this.db
      .prepare(
        `UPDATE jobs SET status='succeeded', result=?, error=NULL, lease_until=NULL, updated_at=? WHERE id=?`,
      )
      .run(JSON.stringify(result), this.now(), id);
  }

  fail(id: string, error: string): void {
    this.db
      .prepare(`UPDATE jobs SET status='failed', error=?, lease_until=NULL, updated_at=? WHERE id=?`)
      .run(error, this.now(), id);
  }

  setWebhookStatus(id: string, status: 'delivered' | 'failed'): void {
    this.db.prepare('UPDATE jobs SET webhook_status=?, updated_at=? WHERE id=?').run(status, this.now(), id);
  }

  counts(): Record<JobStatus, number> {
    const out: Record<JobStatus, number> = { queued: 0, running: 0, succeeded: 0, failed: 0 };
    for (const r of this.db.prepare('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status').all() as Array<{
      status: JobStatus;
      n: number;
    }>)
      out[r.status] = r.n;
    return out;
  }
}
