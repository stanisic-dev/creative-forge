import { BudgetExceeded, type CostLedger } from './budget.ts';
import type { JobQueue, Job, JobResult } from './queue.ts';
import { AllProvidersFailed, eligible, route, type RouteOptions } from './router.ts';
import { EXT, type Storage } from './storage/types.ts';
import type { Provider } from './types.ts';
import { deliverWebhook, type DeliveryOptions } from './webhook.ts';

export interface WorkerDeps {
  queue: JobQueue;
  ledger: CostLedger;
  providers: Provider[];
  storage: Storage;
  route?: RouteOptions;
  webhook?: Omit<DeliveryOptions, 'secret'> & { secret: string };
  now?: () => number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

/** Event payload sent to webhooks. */
export interface JobEvent {
  type: 'job.succeeded' | 'job.failed';
  job: { id: string; operation: string; status: string; result?: JobResult; error?: string };
}

/** Takes one job from the queue and runs it to a final state. Returns the job or undefined when idle. */
export async function processNext(deps: WorkerDeps): Promise<Job | undefined> {
  const job = deps.queue.claim();
  if (!job) return undefined;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => undefined);
  const chain = eligible(deps.providers, job.request);
  // Reserve the worst case across the fallback chain: any provider in it may end up serving the call.
  const estimate = Math.max(0, ...chain.map((p) => p.estimate(job.request)));
  let reservation: number | undefined;
  try {
    reservation = deps.ledger.reserve(job.userId, estimate, now(), job.id);
    const r = await route(deps.providers, job.request, deps.route);
    const ext = EXT[r.output.mime] ?? 'bin';
    const stored = await deps.storage.put(`jobs/${job.id}.${ext}`, r.output.bytes, r.output.mime);
    deps.ledger.settle(reservation, r.output.costUsd);
    const result: JobResult = {
      key: stored.key,
      url: stored.url,
      mime: r.output.mime,
      bytes: r.output.bytes.length,
      provider: r.provider,
      costUsd: r.output.costUsd,
      attempts: r.attempts.map(({ provider, attempt, ok, error }) => ({
        provider,
        attempt,
        ok,
        ...(error ? { error } : {}),
      })),
    };
    deps.queue.complete(job.id, result);
    log('job succeeded', { id: job.id, provider: r.provider, costUsd: r.output.costUsd });
  } catch (err) {
    if (reservation !== undefined) deps.ledger.release(reservation);
    const msg =
      err instanceof BudgetExceeded || err instanceof AllProvidersFailed
        ? err.message
        : `internal error: ${(err as Error).message}`;
    deps.queue.fail(job.id, msg);
    log('job failed', { id: job.id, error: msg });
  }
  const final = deps.queue.get(job.id) as Job;
  if (final.webhookUrl && deps.webhook) {
    const event: JobEvent = {
      type: final.status === 'succeeded' ? 'job.succeeded' : 'job.failed',
      job: {
        id: final.id,
        operation: final.operation,
        status: final.status,
        ...(final.result ? { result: final.result } : {}),
        ...(final.error ? { error: final.error } : {}),
      },
    };
    const { ok } = await deliverWebhook(final.webhookUrl, event, deps.webhook);
    deps.queue.setWebhookStatus(final.id, ok ? 'delivered' : 'failed');
  }
  return deps.queue.get(job.id);
}

/** Polls the queue until stopped. */
export function startWorker(deps: WorkerDeps, idleMs = 500): { stop: () => Promise<void> } {
  let running = true;
  const loop = (async () => {
    while (running) {
      const job = await processNext(deps).catch((err: unknown) => {
        deps.log?.('worker error', { error: String(err) });
        return undefined;
      });
      if (!job) await new Promise((r) => setTimeout(r, idleMs));
    }
  })();
  return {
    stop: async () => {
      running = false;
      await loop;
    },
  };
}
