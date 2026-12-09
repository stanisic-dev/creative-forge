import type { DatabaseSync } from 'node:sqlite';

export class BudgetExceeded extends Error {
  constructor(
    readonly spentUsd: number,
    readonly capUsd: number,
    readonly neededUsd: number,
  ) {
    super(
      `daily cap of $${capUsd.toFixed(2)} reached ($${spentUsd.toFixed(4)} used, $${neededUsd.toFixed(4)} needed)`,
    );
    this.name = 'BudgetExceeded';
  }
}

const toMicros = (usd: number) => Math.round(usd * 1_000_000);
export const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/**
 * Per-user daily spend. A call first reserves its worst-case estimate (so parallel jobs cannot
 * overshoot the cap together), then settles to the real cost or releases on failure.
 */
export class CostLedger {
  constructor(
    private readonly db: DatabaseSync,
    private readonly capUsd: (userId: string) => number,
  ) {}

  spent(userId: string, now: number): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(micros),0) AS m FROM ledger WHERE user_id=? AND day=? AND state IN ('reserved','settled')`,
      )
      .get(userId, utcDay(now)) as { m: number };
    return row.m / 1_000_000;
  }

  /** Atomically checks the cap and reserves. Returns the reservation id. */
  reserve(userId: string, usd: number, now: number, jobId?: string): number {
    const cap = this.capUsd(userId);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const spent = this.spent(userId, now);
      if (toMicros(spent) + toMicros(usd) > toMicros(cap)) throw new BudgetExceeded(spent, cap, usd);
      const r = this.db
        .prepare(
          `INSERT INTO ledger (user_id, day, micros, state, job_id, created_at) VALUES (?,?,?,'reserved',?,?)`,
        )
        .run(userId, utcDay(now), toMicros(usd), jobId ?? null, now);
      this.db.exec('COMMIT');
      return Number(r.lastInsertRowid);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  settle(reservation: number, actualUsd: number): void {
    this.db
      .prepare(`UPDATE ledger SET micros=?, state='settled' WHERE id=? AND state='reserved'`)
      .run(toMicros(actualUsd), reservation);
  }

  release(reservation: number): void {
    this.db.prepare(`UPDATE ledger SET state='released' WHERE id=? AND state='reserved'`).run(reservation);
  }

  usage(
    userId: string,
    now: number,
  ): { day: string; spentUsd: number; capUsd: number; remainingUsd: number } {
    const spentUsd = this.spent(userId, now);
    const capUsd = this.capUsd(userId);
    return { day: utcDay(now), spentUsd, capUsd, remainingUsd: Math.max(0, capUsd - spentUsd) };
  }
}
