import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  IdempotencyConflict,
  validateRequest,
  type CostLedger,
  type Job,
  type JobQueue,
  type JobRequest,
  type Provider,
  type Storage,
} from '@creative-forge/pipeline';

export interface AppDeps {
  queue: JobQueue;
  ledger: CostLedger;
  storage: Storage;
  providers: Provider[];
  tokens: Map<string, string>;
  corsOrigin: string;
  maxBodyBytes: number;
  allowHttpWebhooks: boolean;
  now?: () => number;
  /** Called after a job is enqueued so an in-process worker can wake up. */
  onEnqueue?: () => void;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(text);
}

async function readJson(req: IncomingMessage, max: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > max) throw new HttpError(413, 'too_large', `body is larger than ${max} bytes`);
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
  } catch {
    throw new HttpError(400, 'bad_json', 'body is not valid JSON');
  }
}

/** Public view of a job (no request hash, no lease). Input images are not echoed back. */
export function present(job: Job): Record<string, unknown> {
  const { image: _image, ...request } = job.request;
  return {
    id: job.id,
    operation: job.operation,
    status: job.status,
    request,
    attempts: job.attempts,
    ...(job.result ? { result: job.result } : {}),
    ...(job.error ? { error: job.error } : {}),
    ...(job.webhookStatus ? { webhook: job.webhookStatus } : {}),
    createdAt: new Date(job.createdAt).toISOString(),
    updatedAt: new Date(job.updatedAt).toISOString(),
  };
}

export function createApp(deps: AppDeps): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const now = deps.now ?? Date.now;

  const user = (req: IncomingMessage): string => {
    if (deps.tokens.size === 0) return 'dev';
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    const id = m ? deps.tokens.get(m[1] as string) : undefined;
    if (!id) throw new HttpError(401, 'unauthorized', 'missing or unknown bearer token');
    return id;
  };

  return async (req, res) => {
    const cors = {
      'access-control-allow-origin': deps.corsOrigin,
      'access-control-allow-headers': 'authorization, content-type, idempotency-key',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-expose-headers': 'location, idempotent-replayed',
    };
    for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
    try {
      const url = new URL(req.url ?? '/', 'http://local');
      const path = url.pathname;
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === 'GET' && path === '/healthz') {
        send(res, 200, {
          ok: true,
          queue: deps.queue.counts(),
          providers: deps.providers.map((p) => ({ id: p.id, available: p.available() })),
        });
        return;
      }
      if (req.method === 'GET' && path.startsWith('/v1/assets/')) {
        const key = decodeURIComponent(path.slice('/v1/assets/'.length));
        let obj: { bytes: Uint8Array; mime: string } | undefined;
        try {
          obj = await deps.storage.get(key);
        } catch {
          obj = undefined;
        }
        if (!obj) throw new HttpError(404, 'not_found', 'no such asset');
        res.writeHead(200, {
          'content-type': obj.mime,
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        });
        res.end(Buffer.from(obj.bytes));
        return;
      }
      if (req.method === 'POST' && path === '/v1/jobs') {
        const userId = user(req);
        const body = (await readJson(req, deps.maxBodyBytes)) as
          (JobRequest & { webhookUrl?: string }) | null;
        if (!body || typeof body !== 'object')
          throw new HttpError(400, 'bad_request', 'body must be a JSON object');
        const { webhookUrl, ...request } = body;
        const invalid = validateRequest(request);
        if (invalid) throw new HttpError(422, 'invalid_request', invalid);
        if (webhookUrl !== undefined) {
          const ok =
            typeof webhookUrl === 'string' &&
            (/^https:\/\//.test(webhookUrl) || (deps.allowHttpWebhooks && /^http:\/\//.test(webhookUrl)));
          if (!ok) throw new HttpError(422, 'invalid_request', 'webhookUrl must be an https URL');
        }
        const key = req.headers['idempotency-key'];
        if (key !== undefined && (typeof key !== 'string' || key.length === 0 || key.length > 200))
          throw new HttpError(400, 'bad_idempotency_key', 'Idempotency-Key must be 1–200 characters');
        try {
          const { job, created } = deps.queue.enqueue({
            userId,
            request,
            ...(key ? { idempotencyKey: key } : {}),
            ...(webhookUrl ? { webhookUrl } : {}),
          });
          if (created) deps.onEnqueue?.();
          send(res, created ? 202 : 200, present(job), {
            location: `/v1/jobs/${job.id}`,
            ...(created ? {} : { 'idempotent-replayed': 'true' }),
          });
        } catch (err) {
          if (err instanceof IdempotencyConflict)
            throw new HttpError(409, 'idempotency_conflict', err.message);
          throw err;
        }
        return;
      }
      if (req.method === 'GET' && path === '/v1/jobs') {
        const userId = user(req);
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 20) || 20));
        send(res, 200, { jobs: deps.queue.list(userId, limit).map(present) });
        return;
      }
      const m = /^\/v1\/jobs\/([A-Za-z0-9_]+)$/.exec(path);
      if (req.method === 'GET' && m) {
        const job = deps.queue.get(m[1] as string, user(req));
        if (!job) throw new HttpError(404, 'not_found', 'no such job');
        send(res, 200, present(job));
        return;
      }
      if (req.method === 'GET' && path === '/v1/usage') {
        send(res, 200, deps.ledger.usage(user(req), now()));
        return;
      }
      throw new HttpError(404, 'not_found', `no route for ${req.method} ${path}`);
    } catch (err) {
      if (err instanceof HttpError)
        send(res, err.status, { error: { code: err.code, message: err.message } });
      else send(res, 500, { error: { code: 'internal', message: 'internal error' } });
    }
  };
}
