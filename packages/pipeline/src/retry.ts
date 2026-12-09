export interface RetryPolicy {
  /** Attempts per provider, including the first. */
  attempts: number;
  baseMs: number;
  maxMs: number;
}

export const DEFAULT_RETRY: RetryPolicy = { attempts: 3, baseMs: 400, maxMs: 8000 };

/** Exponential backoff with full jitter: random(0, min(max, base·2^n)). */
export function backoff(attempt: number, policy: RetryPolicy, random: () => number = Math.random): number {
  const cap = Math.min(policy.maxMs, policy.baseMs * 2 ** attempt);
  return Math.floor(random() * cap);
}
