import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BudgetExceeded,
  CostLedger,
  IdempotencyConflict,
  JobQueue,
  LocalStorage,
  MockProvider,
  S3Storage,
  amzDate,
  deliverWebhook,
  openDb,
  processNext,
  requestHash,
  safeKey,
  sha256Hex,
  signV4,
  signWebhook,
  startWorker,
  utcDay,
  verifyWebhook,
  type JobRequest,
} from '../src/index.ts';
import { scriptedFetch } from './helpers.ts';

let dir: string;
let clock: number;
const now = () => clock;
const gen: JobRequest = { operation: 'generate-background', prompt: 'soft light', width: 64, height: 64 };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cf-pipe-'));
  clock = Date.UTC(2026, 11, 9, 12);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('cost ledger', () => {
  it('reserves, settles and releases against a daily cap', () => {
    const ledger = new CostLedger(openDb(':memory:'), () => 0.1);
    const a = ledger.reserve('u1', 0.06, clock);
    expect(() => ledger.reserve('u1', 0.05, clock)).toThrow(BudgetExceeded);
    ledger.settle(a, 0.02);
    const b = ledger.reserve('u1', 0.05, clock);
    expect(ledger.spent('u1', clock)).toBeCloseTo(0.07);
    ledger.release(b);
    expect(ledger.usage('u1', clock)).toEqual({
      day: '2026-12-09',
      spentUsd: 0.02,
      capUsd: 0.1,
      remainingUsd: 0.08,
    });
    // other users and the next day start fresh
    expect(ledger.spent('u2', clock)).toBe(0);
    expect(ledger.spent('u1', clock + 86_400_000)).toBe(0);
    expect(utcDay(0)).toBe('1970-01-01');
  });
  it('exactly reaching the cap is allowed', () => {
    const ledger = new CostLedger(openDb(':memory:'), () => 0.3);
    ledger.reserve('u', 0.1, clock);
    ledger.reserve('u', 0.2, clock);
    const err = (() => {
      try {
        ledger.reserve('u', 0.000001, clock);
      } catch (e) {
        return e as BudgetExceeded;
      }
    })();
    expect(err?.message).toMatch(/daily cap of \$0.30/);
  });
  it('holds the cap across separate connections to one database (several workers)', () => {
    const d = mkdtempSync(join(tmpdir(), 'cf-ledger-'));
    try {
      const file = join(d, 'ledger.sqlite');
      const workers = Array.from({ length: 5 }, () => new CostLedger(openDb(file), () => 1));
      let ok = 0;
      let refused = 0;
      for (let round = 0; round < 4; round++)
        for (const w of workers) {
          try {
            w.reserve('u', 0.15, clock);
            ok++;
          } catch (e) {
            expect(e).toBeInstanceOf(BudgetExceeded);
            refused++;
          }
        }
      expect(ok).toBe(6);
      expect(refused).toBe(14);
      expect(workers[0]?.spent('u', clock)).toBeCloseTo(0.9);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});

describe('job queue', () => {
  it('enqueues, claims in order and completes', () => {
    const q = new JobQueue(openDb(':memory:'), now);
    const a = q.enqueue({ userId: 'u', request: gen }).job;
    clock++;
    const b = q.enqueue({ userId: 'u', request: { ...gen, prompt: 'b' }, webhookUrl: 'https://hook' }).job;
    expect(b.webhookStatus).toBe('pending');
    expect(q.claim()!.id).toBe(a.id);
    expect(q.claim()!.id).toBe(b.id);
    expect(q.claim()).toBeUndefined();
    q.complete(a.id, {
      key: 'k',
      url: 'u',
      mime: 'image/png',
      bytes: 1,
      provider: 'mock',
      costUsd: 0,
      attempts: [],
    });
    q.fail(b.id, 'nope');
    expect(q.get(a.id)!.status).toBe('succeeded');
    expect(q.get(b.id, 'other')).toBeUndefined();
    expect(q.list('u').map((j) => j.id)).toEqual([b.id, a.id]);
    expect(q.counts()).toEqual({ queued: 0, running: 0, succeeded: 1, failed: 1 });
  });
  it('re-claims a job whose lease expired', () => {
    const q = new JobQueue(openDb(':memory:'), now);
    const { job } = q.enqueue({ userId: 'u', request: gen });
    expect(q.claim(1000)!.attempts).toBe(1);
    expect(q.claim(1000)).toBeUndefined();
    clock += 1001;
    const again = q.claim(1000)!;
    expect(again.id).toBe(job.id);
    expect(again.attempts).toBe(2);
  });
  it('idempotency: same key + same request returns the job, a different request conflicts', () => {
    const q = new JobQueue(openDb(':memory:'), now);
    const first = q.enqueue({ userId: 'u', request: gen, idempotencyKey: 'k1' });
    const again = q.enqueue({
      userId: 'u',
      request: { height: 64, width: 64, prompt: 'soft light', operation: 'generate-background' },
      idempotencyKey: 'k1',
    });
    expect(first.created).toBe(true);
    expect(again).toEqual({ job: first.job, created: false });
    expect(() =>
      q.enqueue({ userId: 'u', request: { ...gen, prompt: 'other' }, idempotencyKey: 'k1' }),
    ).toThrow(IdempotencyConflict);
    // keys are per user
    expect(q.enqueue({ userId: 'v', request: gen, idempotencyKey: 'k1' }).created).toBe(true);
    expect(requestHash({ ...gen })).toBe(requestHash(gen));
  });
  it('rolls back a failed insert', () => {
    const db = openDb(':memory:');
    const q = new JobQueue(db, now);
    db.exec('DROP TABLE jobs');
    expect(() => q.enqueue({ userId: 'u', request: gen })).toThrow();
    expect(db.isTransaction).toBe(false);
  });
});

describe('webhooks', () => {
  it('signs and verifies with a replay window', () => {
    const h = signWebhook('s3cret', '{"a":1}', 1000);
    expect(verifyWebhook('s3cret', h, '{"a":1}', 1100)).toBe(true);
    expect(verifyWebhook('s3cret', h, '{"a":2}', 1100)).toBe(false);
    expect(verifyWebhook('other', h, '{"a":1}', 1100)).toBe(false);
    expect(verifyWebhook('s3cret', h, '{"a":1}', 2000)).toBe(false);
    expect(verifyWebhook('s3cret', 'garbage', '{}', 1000)).toBe(false);
    expect(verifyWebhook('s3cret', 't=1000,v1=abcd', '{}', 1000)).toBe(false);
  });
  it('retries until a 2xx', async () => {
    const s = scriptedFetch([new Response('', { status: 500 }), new Error('reset'), new Response('ok')]);
    const r = await deliverWebhook(
      'https://hook',
      { a: 1 },
      { secret: 'x', fetch: s.fetch, sleep: async () => undefined, now: () => 5000 },
    );
    expect(r).toEqual({ ok: true, tries: 3 });
    const headers = s.calls[2]!.init!.headers as Record<string, string>;
    expect(
      verifyWebhook('x', headers['x-creative-forge-signature']!, String(s.calls[2]!.init!.body), 5),
    ).toBe(true);
    const fail = scriptedFetch([new Response('', { status: 500 }), new Response('', { status: 500 })]);
    expect(
      await deliverWebhook(
        'https://hook',
        {},
        {
          secret: 'x',
          fetch: fail.fetch,
          sleep: async () => undefined,
          retry: { attempts: 2, baseMs: 1, maxMs: 1 },
        },
      ),
    ).toEqual({ ok: false, tries: 2 });
  });
});

describe('SigV4', () => {
  it('matches the AWS documented GET example', () => {
    const r = signV4({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: {
        host: 'examplebucket.s3.amazonaws.com',
        range: 'bytes=0-9',
        'x-amz-content-sha256': sha256Hex(''),
        'x-amz-date': '20130524T000000Z',
      },
      payloadHash: sha256Hex(''),
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      amzDate: '20130524T000000Z',
    });
    expect(r.signedHeaders).toBe('host;range;x-amz-content-sha256;x-amz-date');
    expect(r.signature).toBe('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
  it('encodes query strings and formats dates', () => {
    const r = signV4({
      method: 'GET',
      url: new URL('https://h/b/k?z=1&a=2&a=1'),
      headers: { host: 'h' },
      payloadHash: 'x',
      accessKeyId: 'a',
      secretAccessKey: 's',
      region: 'r',
      amzDate: '20260101T000000Z',
    });
    expect(r.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=a\/20260101\/r\/s3\/aws4_request/);
    expect(amzDate(Date.UTC(2026, 0, 2, 3, 4, 5))).toBe('20260102T030405Z');
  });
});

describe('storage', () => {
  it('local storage writes and reads under its root only', async () => {
    const s = new LocalStorage(dir, '/v1/assets/');
    expect(await s.put('jobs/a.png', new Uint8Array([1, 2]), 'image/png')).toEqual({
      key: 'jobs/a.png',
      url: '/v1/assets/jobs/a.png',
    });
    expect(await s.get('jobs/a.png')).toEqual({ bytes: new Uint8Array([1, 2]), mime: 'image/png' });
    await s.put('jobs/b.bin', new Uint8Array([1]), 'x/y');
    expect((await s.get('jobs/b.bin'))!.mime).toBe('application/octet-stream');
    expect(await s.get('jobs/none.png')).toBeUndefined();
    await expect(s.get('jobs/a.png/x')).rejects.toThrow();
    for (const k of ['../x', '/abs', 'a//b', '.hidden']) expect(() => safeKey(k)).toThrow(/unsafe/);
  });
  it('S3 storage signs PUT and GET (path style)', async () => {
    const s = scriptedFetch([
      new Response(''),
      new Response(new Uint8Array([9]), { headers: { 'content-type': 'image/png' } }),
      new Response('', { status: 404 }),
      new Response('', { status: 500 }),
      new Response('', { status: 403 }),
    ]);
    const s3 = new S3Storage({
      endpoint: 'http://minio:9000/',
      bucket: 'cf',
      region: 'us-east-1',
      accessKeyId: 'a',
      secretAccessKey: 'b',
      fetch: s.fetch,
      now: () => 0,
    });
    expect(await s3.put('jobs/x.png', new Uint8Array([9]), 'image/png')).toEqual({
      key: 'jobs/x.png',
      url: 'http://minio:9000/cf/jobs/x.png',
    });
    const put = s.calls[0]!;
    expect(put.url).toBe('http://minio:9000/cf/jobs/x.png');
    const h = put.init!.headers as Record<string, string>;
    expect(h.authorization).toContain('SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date');
    expect(h['x-amz-date']).toBe('19700101T000000Z');
    expect((await s3.get('jobs/x.png'))!.bytes).toEqual(new Uint8Array([9]));
    expect(await s3.get('jobs/missing.png')).toBeUndefined();
    await expect(s3.get('jobs/err.png')).rejects.toThrow(/HTTP 500/);
    await expect(s3.put('jobs/x.png', new Uint8Array(), 'image/png')).rejects.toThrow(/HTTP 403/);
    const cdn = new S3Storage({
      endpoint: 'https://s3',
      bucket: 'b',
      region: 'r',
      accessKeyId: 'a',
      secretAccessKey: 'b',
      publicBase: 'https://cdn.example/',
      fetch: scriptedFetch([new Response('')]).fetch,
    });
    expect((await cdn.put('k.png', new Uint8Array(), 'image/png')).url).toBe('https://cdn.example/k.png');
  });
});

describe('worker', () => {
  const setup = (providers = [new MockProvider()], cap = 1) => {
    const db = openDb(join(dir, 'jobs.sqlite'));
    const queue = new JobQueue(db, now);
    const ledger = new CostLedger(db, () => cap);
    const storage = new LocalStorage(join(dir, 'assets'), '/v1/assets');
    return { queue, ledger, storage, providers, now, route: { sleep: async () => undefined } };
  };

  it('runs a job end to end and stores the output', async () => {
    const deps = setup();
    const { job } = deps.queue.enqueue({ userId: 'u', request: gen });
    const done = await processNext(deps);
    expect(done!.id).toBe(job.id);
    expect(done!.status).toBe('succeeded');
    expect(done!.result).toMatchObject({ provider: 'mock', mime: 'image/png', key: `jobs/${job.id}.png` });
    expect((await deps.storage.get(done!.result!.key))!.bytes.length).toBe(done!.result!.bytes);
    expect(await processNext(deps)).toBeUndefined();
  });

  it('records fallback attempts and settles the real cost', async () => {
    const deps = setup([
      new MockProvider({ id: 'primary', failFirst: 9, costUsd: 0.05 }),
      new MockProvider({ id: 'backup', costUsd: 0.01 }),
    ]);
    deps.queue.enqueue({ userId: 'u', request: gen });
    const done = await processNext(deps);
    expect(done!.result!.provider).toBe('backup');
    expect(done!.result!.attempts.filter((a) => !a.ok)).toHaveLength(3);
    expect(deps.ledger.spent('u', clock)).toBeCloseTo(0.01);
  });

  it('fails a job over the cap without calling any provider', async () => {
    const paid = new MockProvider({ costUsd: 0.4 });
    const deps = setup([paid], 0.5);
    deps.queue.enqueue({ userId: 'u', request: gen });
    deps.queue.enqueue({ userId: 'u', request: { ...gen, prompt: 'x' } });
    expect((await processNext(deps))!.status).toBe('succeeded');
    const second = await processNext(deps);
    expect(second!.status).toBe('failed');
    expect(second!.error).toMatch(/daily cap/);
    expect(paid.calls).toBe(1);
  });

  it('releases the reservation when every provider fails and reports internal errors', async () => {
    const deps = setup([new MockProvider({ failFirst: 99, costUsd: 0.2, failKind: 'fatal' })]);
    deps.queue.enqueue({ userId: 'u', request: gen });
    expect((await processNext(deps))!.error).toMatch(/all providers failed/);
    expect(deps.ledger.spent('u', clock)).toBe(0);
    const broken = setup();
    broken.storage.put = async () => {
      throw new Error('disk full');
    };
    broken.queue.enqueue({ userId: 'u', request: gen });
    expect((await processNext(broken))!.error).toBe('internal error: disk full');
  });

  it('delivers a signed webhook and records the outcome', async () => {
    const hook = scriptedFetch([new Response('ok'), new Response('', { status: 500 })]);
    const deps = {
      ...setup(),
      webhook: {
        secret: 'whsec',
        fetch: hook.fetch,
        sleep: async () => undefined,
        retry: { attempts: 1, baseMs: 1, maxMs: 1 },
      },
    };
    deps.queue.enqueue({ userId: 'u', request: gen, webhookUrl: 'https://hook/a' });
    const done = await processNext(deps);
    expect(done!.webhookStatus).toBe('delivered');
    const event = JSON.parse(String(hook.calls[0]!.init!.body));
    expect(event).toMatchObject({ type: 'job.succeeded', job: { id: done!.id, status: 'succeeded' } });
    deps.queue.enqueue({
      userId: 'u',
      request: { operation: 'upscale', image: 'data:image/jpeg;base64,AA==' },
      webhookUrl: 'https://hook/b',
    });
    const failed = await processNext(deps);
    expect(failed!.status).toBe('failed');
    expect(failed!.webhookStatus).toBe('failed');
  });

  it('the polling worker drains the queue and stops cleanly', async () => {
    const deps = setup();
    for (let i = 0; i < 3; i++) deps.queue.enqueue({ userId: 'u', request: { ...gen, seed: i } });
    const logs: string[] = [];
    const w = startWorker({ ...deps, log: (m) => logs.push(m) }, 5);
    for (let i = 0; i < 100 && deps.queue.counts().succeeded < 3; i++)
      await new Promise((r) => setTimeout(r, 10));
    await w.stop();
    expect(deps.queue.counts().succeeded).toBe(3);
    expect(logs.filter((l) => l === 'job succeeded')).toHaveLength(3);
    const crashing = {
      ...deps,
      queue: {
        claim: () => {
          throw new Error('db gone');
        },
      } as never,
      log: (m: string) => logs.push(m),
    };
    const w2 = startWorker(crashing, 5);
    await new Promise((r) => setTimeout(r, 20));
    await w2.stop();
    expect(logs).toContain('worker error');
  });
});
