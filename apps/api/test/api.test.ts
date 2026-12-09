import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CostLedger,
  FalProvider,
  JobQueue,
  LocalStorage,
  MockProvider,
  ReplicateProvider,
  openDb,
  processNext,
} from '@creative-forge/pipeline';
import { createApp, present } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';

let dir: string;
let server: Server;
let base: string;
let deps: Parameters<typeof createApp>[0];

async function start(
  tokens = new Map([
    ['t-alice', 'alice'],
    ['t-bob', 'bob'],
  ]),
  cap = 1,
) {
  const db = openDb(':memory:');
  deps = {
    queue: new JobQueue(db),
    ledger: new CostLedger(db, () => cap),
    storage: new LocalStorage(join(dir, 'assets'), '/v1/assets'),
    providers: [new FalProvider(), new MockProvider()],
    tokens,
    corsOrigin: '*',
    maxBodyBytes: 1024,
    allowHttpWebhooks: false,
  };
  const app = createApp(deps);
  server = createServer((req, res) => void app(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const call = (path: string, init: RequestInit & { token?: string } = {}) =>
  fetch(base + path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      ...(init.headers as Record<string, string>),
    },
  });

const gen = { operation: 'generate-background', prompt: 'warm studio', width: 64, height: 64 };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cf-api-'));
});
afterEach(async () => {
  await new Promise((r) => server?.close(r));
  rmSync(dir, { recursive: true, force: true });
});

describe('api', () => {
  it('reports health and provider availability', async () => {
    await start();
    const res = await call('/healthz');
    expect(await res.json()).toEqual({
      ok: true,
      queue: { queued: 0, running: 0, succeeded: 0, failed: 0 },
      providers: [
        { id: 'fal', available: false },
        { id: 'mock', available: true },
      ],
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect((await call('/healthz', { method: 'OPTIONS' })).status).toBe(204);
  });

  it('requires a bearer token', async () => {
    await start();
    expect((await call('/v1/jobs', { method: 'POST', body: JSON.stringify(gen) })).status).toBe(401);
    expect((await call('/v1/usage', { token: 'nope' })).status).toBe(401);
  });

  it('enqueues, runs and serves the result asset', async () => {
    await start();
    const res = await call('/v1/jobs', { method: 'POST', token: 't-alice', body: JSON.stringify(gen) });
    expect(res.status).toBe(202);
    const job = (await res.json()) as { id: string; status: string };
    expect(res.headers.get('location')).toBe(`/v1/jobs/${job.id}`);
    expect(job.status).toBe('queued');
    await processNext({ ...deps, route: { sleep: async () => undefined } });
    const done = (await (await call(`/v1/jobs/${job.id}`, { token: 't-alice' })).json()) as {
      status: string;
      result: { url: string; provider: string };
    };
    expect(done.status).toBe('succeeded');
    expect(done.result.provider).toBe('mock');
    const asset = await call(done.result.url);
    expect(asset.headers.get('content-type')).toBe('image/png');
    expect((await asset.arrayBuffer()).byteLength).toBeGreaterThan(100);
    // other users cannot see it
    expect((await call(`/v1/jobs/${job.id}`, { token: 't-bob' })).status).toBe(404);
    const list = (await (await call('/v1/jobs?limit=5', { token: 't-alice' })).json()) as { jobs: unknown[] };
    expect(list.jobs).toHaveLength(1);
    expect((await call('/v1/assets/jobs/missing.png')).status).toBe(404);
    expect((await call('/v1/assets/..%2F..%2Fetc')).status).toBe(404);
  });

  it('replays an idempotent request and rejects a conflicting one', async () => {
    await start();
    const post = (body: unknown) =>
      call('/v1/jobs', {
        method: 'POST',
        token: 't-alice',
        headers: { 'idempotency-key': 'order-42' },
        body: JSON.stringify(body),
      });
    const a = await post(gen);
    const b = await post(gen);
    expect(a.status).toBe(202);
    expect(b.status).toBe(200);
    expect(b.headers.get('idempotent-replayed')).toBe('true');
    expect(((await a.json()) as { id: string }).id).toBe(((await b.json()) as { id: string }).id);
    const c = await post({ ...gen, prompt: 'different' });
    expect(c.status).toBe(409);
    expect(((await c.json()) as { error: { code: string } }).error.code).toBe('idempotency_conflict');
    const long = await call('/v1/jobs', {
      method: 'POST',
      token: 't-alice',
      headers: { 'idempotency-key': 'x'.repeat(201) },
      body: JSON.stringify(gen),
    });
    expect(long.status).toBe(400);
  });

  it('validates bodies, webhooks and size', async () => {
    await start();
    const post = (body: string) => call('/v1/jobs', { method: 'POST', token: 't-alice', body });
    expect((await post('{')).status).toBe(400);
    expect((await post('null')).status).toBe(400);
    expect((await post(JSON.stringify({ operation: 'upscale' }))).status).toBe(422);
    expect((await post(JSON.stringify({ ...gen, webhookUrl: 'http://insecure' }))).status).toBe(422);
    expect((await post(JSON.stringify({ ...gen, webhookUrl: 'https://hooks.example/a' }))).status).toBe(202);
    expect((await post(JSON.stringify({ ...gen, prompt: 'x'.repeat(2000) }))).status).toBe(413);
    expect((await call('/v1/nope', { token: 't-alice' })).status).toBe(404);
  });

  it('shows usage against the daily cap and hides input images', async () => {
    await start(undefined, 2);
    const u = (await (await call('/v1/usage', { token: 't-bob' })).json()) as {
      capUsd: number;
      spentUsd: number;
    };
    expect(u).toMatchObject({ capUsd: 2, spentUsd: 0 });
    const view = present({
      id: 'j',
      userId: 'u',
      operation: 'upscale',
      request: { operation: 'upscale', image: 'data:image/png;base64,AAAA' },
      status: 'queued',
      attempts: 0,
      createdAt: 0,
      updatedAt: 0,
    });
    expect(JSON.stringify(view)).not.toContain('base64');
  });

  it('dev mode accepts requests without a token', async () => {
    await start(new Map());
    expect((await call('/v1/usage')).status).toBe(200);
  });

  it('maps unexpected errors to 500 without leaking details', async () => {
    await start();
    deps.queue.counts = () => {
      throw new Error('secret detail');
    };
    const res = await call('/healthz');
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('secret');
  });
});

describe('config', () => {
  it('reads tokens, providers and storage from env', () => {
    const c = loadConfig({
      API_TOKENS: 'abc:alice, d:e:bob',
      PROVIDERS: 'replicate,mock',
      REPLICATE_API_TOKEN: 'r',
      DAILY_CAP_USD: '0.5',
      PORT: '9000',
    });
    expect([...c.tokens]).toEqual([
      ['abc', 'alice'],
      ['d:e', 'bob'],
    ]);
    expect(c.providers.map((p) => p.id)).toEqual(['replicate', 'mock']);
    expect(c.providers[0]).toBeInstanceOf(ReplicateProvider);
    expect(c.providers[0]!.available()).toBe(true);
    expect(c).toMatchObject({ dailyCapUsd: 0.5, port: 9000, storage: { kind: 'local' } });
    const d = loadConfig({});
    expect(d.providers.map((p) => `${p.id}:${p.available()}`)).toEqual([
      'fal:false',
      'replicate:false',
      'mock:true',
    ]);
    expect(loadConfig({ FAL_KEY: 'k' }).providers[0]!.available()).toBe(true);
    const s3 = loadConfig({
      STORAGE: 's3',
      S3_ENDPOINT: 'http://minio:9000',
      S3_BUCKET: 'b',
      S3_ACCESS_KEY_ID: 'a',
      S3_SECRET_ACCESS_KEY: 's',
      S3_PUBLIC_BASE: 'https://cdn',
    });
    expect(s3.storage).toMatchObject({ kind: 's3', region: 'us-east-1', publicBase: 'https://cdn' });
  });
  it('rejects bad configuration', () => {
    expect(() => loadConfig({ API_TOKENS: 'nouser' })).toThrow(/token:user/);
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/required in production/);
    expect(() => loadConfig({ PROVIDERS: 'openai' })).toThrow(/unknown provider/);
    expect(() => loadConfig({ STORAGE: 's3' })).toThrow(/S3_ENDPOINT/);
    expect(() => loadConfig({ DAILY_CAP_USD: '-1' })).toThrow(/DAILY_CAP_USD/);
  });
});
