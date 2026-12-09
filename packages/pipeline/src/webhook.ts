import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Fetch } from './io.ts';
import { backoff, type RetryPolicy } from './retry.ts';

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">` in the `X-Creative-Forge-Signature` header. */
export function signWebhook(secret: string, body: string, nowSec: number): string {
  const mac = createHmac('sha256', secret).update(`${nowSec}.${body}`).digest('hex');
  return `t=${nowSec},v1=${mac}`;
}

/** Receiver-side check with a replay window. */
export function verifyWebhook(
  secret: string,
  header: string,
  body: string,
  nowSec: number,
  toleranceSec = 300,
): boolean {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1 || Math.abs(nowSec - t) > toleranceSec) return false;
  const want = Buffer.from(signWebhook(secret, body, t).split('v1=')[1] as string, 'hex');
  const got = Buffer.from(parts.v1, 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}

export interface DeliveryOptions {
  secret: string;
  fetch?: Fetch;
  retry?: RetryPolicy;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
}

/** POSTs the event; retries non-2xx and network errors. Returns true once a 2xx arrives. */
export async function deliverWebhook(
  url: string,
  event: unknown,
  opts: DeliveryOptions,
): Promise<{ ok: boolean; tries: number }> {
  const body = JSON.stringify(event);
  const policy = opts.retry ?? { attempts: 4, baseMs: 500, maxMs: 10_000 };
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const f = opts.fetch ?? fetch;
  for (let n = 1; n <= policy.attempts; n++) {
    try {
      const res = await f(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-creative-forge-signature': signWebhook(
            opts.secret,
            body,
            Math.floor((opts.now ?? Date.now)() / 1000),
          ),
        },
        body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
      if (res.ok) return { ok: true, tries: n };
    } catch {
      // network error: retry
    }
    if (n < policy.attempts) await sleep(backoff(n - 1, policy));
  }
  return { ok: false, tries: policy.attempts };
}
