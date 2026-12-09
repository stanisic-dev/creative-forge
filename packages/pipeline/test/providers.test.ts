import { describe, expect, it } from 'vitest';
import {
  AllProvidersFailed,
  FalProvider,
  MockProvider,
  ProviderError,
  ReplicateProvider,
  backoff,
  classifyStatus,
  decodePng,
  eligible,
  loadBytes,
  postJson,
  route,
  toDataUrl,
  validateRequest,
} from '../src/index.ts';
import { json, png, pngDataUrl, productShot, scriptedFetch } from './helpers.ts';

const noSleep = async () => undefined;

describe('request validation', () => {
  it.each([
    [{ operation: 'paint' }, 'unknown operation'],
    [{ operation: 'generate-background' }, 'prompt is required'],
    [{ operation: 'generate-background', prompt: 'x'.repeat(1001) }, 'too long'],
    [{ operation: 'generate-background', prompt: 'x', width: 10 }, 'width and height'],
    [{ operation: 'upscale' }, 'image is required'],
    [{ operation: 'upscale', image: 'http://x/a.png' }, 'https URL'],
    [{ operation: 'upscale', image: 'https://x/a.png', scale: 3 }, 'scale must be'],
  ])('%j → %s', (req, msg) => expect(validateRequest(req as never)).toContain(msg));
  it('accepts good requests', () => {
    expect(
      validateRequest({ operation: 'generate-background', prompt: 'soft studio light' }),
    ).toBeUndefined();
    expect(
      validateRequest({ operation: 'remove-background', image: 'data:image/png;base64,AA==' }),
    ).toBeUndefined();
  });
  it('classifies statuses', () => {
    expect([408, 429, 500, 503].map(classifyStatus)).toEqual([
      'retryable',
      'retryable',
      'retryable',
      'retryable',
    ]);
    expect([400, 401, 404, 422].map(classifyStatus)).toEqual(['fatal', 'fatal', 'fatal', 'fatal']);
  });
});

describe('io helpers', () => {
  it('loads data URLs and downloads', async () => {
    const d = await loadBytes('data:image/png;base64,AQID', fetch);
    expect(Array.from(d.bytes)).toEqual([1, 2, 3]);
    const ok = scriptedFetch([new Response('hi', { headers: { 'content-type': 'text/plain' } })]);
    expect((await loadBytes('https://x/y', ok.fetch)).mime).toBe('text/plain');
    const noType = scriptedFetch([new Response(new Uint8Array([1]))]);
    noType.fetch = (async () => {
      const r = new Response(new Uint8Array([1]));
      r.headers.delete('content-type');
      return r;
    }) as typeof fetch;
    expect((await loadBytes('https://x/y', noType.fetch)).mime).toBe('application/octet-stream');
    await expect(
      loadBytes('https://x/y', scriptedFetch([new Response('', { status: 404 })]).fetch),
    ).rejects.toMatchObject({ kind: 'fatal' });
    await expect(loadBytes('https://x/y', scriptedFetch([new Error('reset')]).fetch)).rejects.toMatchObject({
      kind: 'retryable',
    });
    expect(toDataUrl(new Uint8Array([1]), 'image/png')).toBe('data:image/png;base64,AQ==');
  });
  it('postJson classifies failures', async () => {
    await expect(
      postJson(scriptedFetch([new Response('{', { status: 200 })]).fetch, 'https://x', {}, {}),
    ).rejects.toThrow(/invalid JSON/);
    await expect(
      postJson(scriptedFetch([new Error('boom')]).fetch, 'https://x', {}, {}),
    ).rejects.toMatchObject({ kind: 'retryable' });
    const ac = new AbortController();
    ac.abort();
    await expect(
      postJson(scriptedFetch([new Error('aborted')]).fetch, 'https://x', {}, {}, ac.signal),
    ).rejects.toMatchObject({ kind: 'fatal' });
    await expect(
      postJson(scriptedFetch([json({ e: 1 }, 422)]).fetch, 'https://x', {}, {}),
    ).rejects.toMatchObject({ kind: 'fatal', status: 422 });
  });
});

describe('mock provider', () => {
  it('runs all three operations on real pixels', async () => {
    const m = new MockProvider({ palette: ['#ffffff', '#000000'] });
    const rb = await m.run({ operation: 'remove-background', image: pngDataUrl(productShot()) });
    expect(decodePng(rb.bytes).data[3]).toBe(0);
    const up = await m.run({ operation: 'upscale', image: pngDataUrl(productShot()), scale: 2 });
    expect(decodePng(up.bytes).width).toBe(80);
    const up2 = await m.run({ operation: 'upscale', image: pngDataUrl(productShot()) });
    expect(decodePng(up2.bytes).width).toBe(80);
    const gen = await m.run({ operation: 'generate-background', prompt: 'warm', width: 64, height: 32 });
    expect(decodePng(gen.bytes).height).toBe(32);
    const genDefault = await new MockProvider().run({ operation: 'generate-background', prompt: 'warm' });
    expect(decodePng(genDefault.bytes).width).toBe(512);
    expect(m.calls).toBe(4);
    expect(m.available() && m.estimate()).toBe(0);
  });
  it('only reads PNG and can be told to fail', async () => {
    await expect(
      new MockProvider().run({ operation: 'upscale', image: 'data:image/jpeg;base64,AA==' }),
    ).rejects.toThrow(/only reads PNG/);
    const flaky = new MockProvider({ failFirst: 1, failKind: 'fatal', ops: ['upscale'] });
    await expect(flaky.run({ operation: 'upscale' })).rejects.toMatchObject({ kind: 'fatal' });
    expect(flaky.supports('upscale') && !flaky.supports('generate-background')).toBe(true);
  });
});

describe('fal provider', () => {
  it('needs a key', async () => {
    const f = new FalProvider();
    expect(f.available()).toBe(false);
    await expect(f.run({ operation: 'upscale', image: 'https://x' }, {})).rejects.toThrow(/no key/);
  });
  it('calls the model endpoint and downloads the result', async () => {
    const s = scriptedFetch([json({ image: { url: 'https://cdn/out.png' } }), png(productShot())]);
    const f = new FalProvider({ key: 'k', fetch: s.fetch });
    const out = await f.run({ operation: 'remove-background', image: 'https://in.png' }, {});
    expect(s.calls[0]!.url).toBe('https://fal.run/fal-ai/birefnet');
    expect((s.calls[0]!.init!.headers as Record<string, string>).authorization).toBe('Key k');
    expect(JSON.parse(String(s.calls[0]!.init!.body))).toEqual({ image_url: 'https://in.png' });
    expect(out.mime).toBe('image/png');
    expect(out.costUsd).toBeGreaterThan(0);
  });
  it('builds bodies and prices for each operation', async () => {
    const f = new FalProvider({ key: 'k', prices: { upscale: 0.5 } });
    expect(f.body({ operation: 'upscale', image: 'u' })).toEqual({ image_url: 'u', scale: 2 });
    expect(
      f.body({ operation: 'generate-background', prompt: 'p', width: 512, height: 256, seed: 3 }),
    ).toEqual({
      prompt: 'p',
      image_size: { width: 512, height: 256 },
      num_images: 1,
      seed: 3,
    });
    expect(f.estimate({ operation: 'upscale' })).toBe(0.5);
    expect(f.estimate({ operation: 'generate-background', width: 2048, height: 2048 })).toBeCloseTo(0.012);
    expect(f.estimate({ operation: 'generate-background' })).toBeCloseTo(0.003);
    const s = scriptedFetch([json({ images: [{ url: 'https://cdn/a.png' }] }), png(productShot())]);
    await new FalProvider({ key: 'k', fetch: s.fetch }).run(
      { operation: 'generate-background', prompt: 'p' },
      {},
    );
    expect(s.calls[0]!.url).toContain('flux/schnell');
    const empty = scriptedFetch([json({})]);
    await expect(
      new FalProvider({ key: 'k', fetch: empty.fetch }).run({ operation: 'upscale', image: 'x' }, {}),
    ).rejects.toThrow(/no image/);
  });
});

describe('replicate provider', () => {
  it('waits, polls and downloads', async () => {
    const s = scriptedFetch([
      json({ status: 'processing', urls: { get: 'https://api/p/1' } }),
      json({ status: 'processing', urls: { get: 'https://api/p/1' } }),
      json({ status: 'succeeded', output: ['https://cdn/o.png'] }),
      png(productShot()),
    ]);
    const r = new ReplicateProvider({ token: 't', fetch: s.fetch, sleep: noSleep });
    const out = await r.run(
      { operation: 'generate-background', prompt: 'p', width: 1600, height: 900, seed: 1 },
      {},
    );
    expect(s.calls[0]!.url).toBe(
      'https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions',
    );
    expect(JSON.parse(String(s.calls[0]!.init!.body)).input).toMatchObject({ aspect_ratio: '16:9', seed: 1 });
    expect((s.calls[0]!.init!.headers as Record<string, string>).prefer).toBe('wait=60');
    expect(out.costUsd).toBe(0.003);
  });
  it('maps inputs and handles every failure mode', async () => {
    const r = new ReplicateProvider({ token: 't', prices: { upscale: 0.01 } });
    expect(r.input({ operation: 'remove-background', image: 'i' })).toEqual({ image: 'i' });
    expect(r.input({ operation: 'upscale', image: 'i' })).toEqual({ image: 'i', scale: 2 });
    expect(r.input({ operation: 'generate-background', prompt: 'p' })).toMatchObject({ aspect_ratio: '1:1' });
    expect(r.estimate({ operation: 'upscale' })).toBe(0.01);
    await expect(new ReplicateProvider().run({ operation: 'upscale' }, {})).rejects.toThrow(/no token/);
    const cases: Array<[unknown[], RegExp]> = [
      [[json({ status: 'failed', error: 'nsfw' })], /nsfw/],
      [[json({ status: 'starting' })], /no poll URL/],
      [
        [json({ status: 'starting', urls: { get: 'https://p' } }), new Response('', { status: 503 })],
        /poll 503/,
      ],
      [[json({ status: 'succeeded', output: null })], /no output/],
    ];
    for (const [responses, re] of cases) {
      const s = scriptedFetch(responses as Response[]);
      await expect(
        new ReplicateProvider({ token: 't', fetch: s.fetch, sleep: noSleep }).run(
          { operation: 'upscale', image: 'x' },
          {},
        ),
      ).rejects.toThrow(re);
    }
    const slow = scriptedFetch([
      json({ status: 'starting', urls: { get: 'https://p' } }),
      json({ status: 'processing', urls: { get: 'https://p' } }),
    ]);
    await expect(
      new ReplicateProvider({ token: 't', fetch: slow.fetch, sleep: noSleep, maxPolls: 1 }).run(
        { operation: 'upscale', image: 'x' },
        {},
      ),
    ).rejects.toThrow(/timed out/);
    const single = scriptedFetch([json({ status: 'succeeded', output: 'https://o' }), png(productShot())]);
    await new ReplicateProvider({ token: 't', fetch: single.fetch }).run(
      { operation: 'remove-background', image: 'x' },
      {},
    );
    expect(single.calls[1]!.url).toBe('https://o');
  });
});

describe('router', () => {
  it('backoff is capped full jitter', () => {
    const p = { attempts: 3, baseMs: 100, maxMs: 300 };
    expect(backoff(0, p, () => 0.999)).toBe(99);
    expect(backoff(5, p, () => 0.999)).toBe(299);
    expect(backoff(1, p, () => 0)).toBe(0);
  });
  it('retries a flaky provider, then succeeds', async () => {
    const flaky = new MockProvider({ id: 'a', failFirst: 2 });
    const sleeps: number[] = [];
    const r = await route(
      [flaky],
      { operation: 'generate-background', prompt: 'p', width: 64, height: 64 },
      {
        sleep: async (ms) => void sleeps.push(ms),
        random: () => 0.5,
      },
    );
    expect(r.provider).toBe('a');
    expect(r.attempts.map((a) => a.ok)).toEqual([false, false, true]);
    expect(sleeps).toEqual([200, 400]);
  });
  it('falls back to the next provider after exhausting retries or on a fatal error', async () => {
    const down = new MockProvider({ id: 'down', failFirst: 99 });
    const bad = new MockProvider({ id: 'bad', failFirst: 1, failKind: 'fatal' });
    const ok = new MockProvider({ id: 'ok' });
    const r = await route(
      [down, bad, ok],
      { operation: 'generate-background', prompt: 'p', width: 64, height: 64 },
      { sleep: noSleep },
    );
    expect(r.provider).toBe('ok');
    expect(r.attempts.map((a) => `${a.provider}${a.ok ? '+' : '-'}`)).toEqual([
      'down-',
      'down-',
      'down-',
      'bad-',
      'ok+',
    ]);
    expect(down.calls).toBe(3);
    expect(bad.calls).toBe(1);
  });
  it('skips unavailable or unsupporting providers and reports total failure', async () => {
    const fal = new FalProvider();
    const onlyUp = new MockProvider({ id: 'up', ops: ['upscale'] });
    expect(eligible([fal, onlyUp], { operation: 'generate-background' })).toEqual([]);
    await expect(route([fal, onlyUp], { operation: 'generate-background', prompt: 'p' })).rejects.toThrow(
      /no provider is available/,
    );
    const err = await route(
      [new MockProvider({ failFirst: 9 })],
      { operation: 'generate-background', prompt: 'p' },
      { sleep: noSleep, retry: { attempts: 2, baseMs: 1, maxMs: 1 } },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AllProvidersFailed);
    expect((err as AllProvidersFailed).attempts).toHaveLength(2);
  });
  it('treats unknown errors as retryable and honours abort', async () => {
    let n = 0;
    const weird = {
      id: 'w',
      supports: () => true,
      available: () => true,
      estimate: () => 0,
      run: async () => {
        n++;
        throw new Error('?');
      },
    };
    await expect(
      route(
        [weird],
        { operation: 'upscale' },
        { sleep: noSleep, retry: { attempts: 2, baseMs: 1, maxMs: 1 } },
      ),
    ).rejects.toThrow(AllProvidersFailed);
    expect(n).toBe(2);
    const ac = new AbortController();
    ac.abort();
    await expect(
      route([new MockProvider()], { operation: 'generate-background', prompt: 'p' }, { signal: ac.signal }),
    ).rejects.toThrow(/aborted/);
    expect(new ProviderError('x', 'fatal', 400).status).toBe(400);
  });
});
