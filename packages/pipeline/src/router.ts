import { backoff, DEFAULT_RETRY, type RetryPolicy } from './retry.ts';
import { ProviderError, type JobRequest, type Provider, type ProviderOutput } from './types.ts';

export interface Attempt {
  provider: string;
  attempt: number;
  ok: boolean;
  error?: string;
  kind?: 'retryable' | 'fatal';
  waitMs?: number;
}

export interface RouteResult {
  output: ProviderOutput;
  provider: string;
  attempts: Attempt[];
}

export class AllProvidersFailed extends Error {
  constructor(readonly attempts: Attempt[]) {
    super(
      attempts.length
        ? `all providers failed: ${attempts.map((a) => `${a.provider}#${a.attempt} ${a.error}`).join('; ')}`
        : 'no provider is available for this operation',
    );
    this.name = 'AllProvidersFailed';
  }
}

export interface RouteOptions {
  retry?: RetryPolicy;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  signal?: AbortSignal;
}

/** Providers that can serve the request, in preference order. */
export function eligible(providers: Provider[], req: JobRequest): Provider[] {
  return providers.filter((p) => p.available() && p.supports(req.operation));
}

/**
 * Tries each eligible provider in order. Retryable failures are retried with backoff;
 * a fatal failure or an exhausted budget of attempts moves on to the next provider.
 */
export async function route(
  providers: Provider[],
  req: JobRequest,
  opts: RouteOptions = {},
): Promise<RouteResult> {
  const policy = opts.retry ?? DEFAULT_RETRY;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts: Attempt[] = [];
  for (const p of eligible(providers, req)) {
    for (let n = 1; n <= policy.attempts; n++) {
      if (opts.signal?.aborted) throw new Error('aborted');
      try {
        const output = await p.run(req, opts.signal ? { signal: opts.signal } : {});
        attempts.push({ provider: p.id, attempt: n, ok: true });
        return { output, provider: p.id, attempts };
      } catch (err) {
        const kind = err instanceof ProviderError ? err.kind : 'retryable';
        const a: Attempt = { provider: p.id, attempt: n, ok: false, error: (err as Error).message, kind };
        attempts.push(a);
        if (kind === 'fatal' || n === policy.attempts) break;
        a.waitMs = backoff(n - 1, policy, opts.random);
        await sleep(a.waitMs);
      }
    }
  }
  throw new AllProvidersFailed(attempts);
}
