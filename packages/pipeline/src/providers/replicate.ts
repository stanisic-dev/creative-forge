import { loadBytes, postJson, type Fetch } from '../io.ts';
import {
  ProviderError,
  classifyStatus,
  type JobRequest,
  type Operation,
  type Provider,
  type ProviderOutput,
  type RunContext,
} from '../types.ts';

export const REPLICATE_MODELS: Record<Operation, { model: string; price: number }> = {
  'remove-background': { model: '851-labs/background-remover', price: 0.002 },
  'generate-background': { model: 'black-forest-labs/flux-schnell', price: 0.003 },
  upscale: { model: 'nightmareai/real-esrgan', price: 0.004 },
};

export interface ReplicateOptions {
  token?: string;
  fetch?: Fetch;
  baseUrl?: string;
  pollMs?: number;
  maxPolls?: number;
  sleep?: (ms: number) => Promise<void>;
  prices?: Partial<Record<Operation, number>>;
}

interface Prediction {
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output?: string | string[] | null;
  error?: string | null;
  urls?: { get?: string };
}

const aspect = (w: number, h: number): string => {
  const options: Array<[string, number]> = [
    ['1:1', 1],
    ['16:9', 16 / 9],
    ['9:16', 9 / 16],
    ['4:5', 0.8],
    ['5:4', 1.25],
    ['3:2', 1.5],
    ['2:3', 2 / 3],
    ['21:9', 21 / 9],
  ];
  const r = w / h;
  return options.reduce((best, o) => (Math.abs(o[1] - r) < Math.abs(best[1] - r) ? o : best))[0];
};

/** Replicate predictions API with `Prefer: wait` and polling for long runs. Token: `REPLICATE_API_TOKEN`. */
export class ReplicateProvider implements Provider {
  readonly id = 'replicate';
  private readonly fetch: Fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly opts: ReplicateOptions = {}) {
    this.fetch = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  supports(): boolean {
    return true;
  }
  available(): boolean {
    return !!this.opts.token;
  }
  estimate(req: JobRequest): number {
    return this.opts.prices?.[req.operation] ?? REPLICATE_MODELS[req.operation].price;
  }

  input(req: JobRequest): Record<string, unknown> {
    switch (req.operation) {
      case 'remove-background':
        return { image: req.image };
      case 'upscale':
        return { image: req.image, scale: req.scale ?? 2 };
      case 'generate-background':
        return {
          prompt: req.prompt,
          aspect_ratio: aspect(req.width ?? 1024, req.height ?? 1024),
          output_format: 'png',
          ...(req.seed !== undefined ? { seed: req.seed } : {}),
        };
    }
  }

  async run(req: JobRequest, ctx: RunContext): Promise<ProviderOutput> {
    if (!this.opts.token) throw new ProviderError('replicate: no token configured', 'fatal');
    const base = this.opts.baseUrl ?? 'https://api.replicate.com/v1';
    const auth = { authorization: `Bearer ${this.opts.token}` };
    let p = (await postJson(
      this.fetch,
      `${base}/models/${REPLICATE_MODELS[req.operation].model}/predictions`,
      { ...auth, prefer: 'wait=60' },
      { input: this.input(req) },
      ctx.signal,
    )) as Prediction;
    for (
      let i = 0;
      i < (this.opts.maxPolls ?? 60) && (p.status === 'starting' || p.status === 'processing');
      i++
    ) {
      if (!p.urls?.get) throw new ProviderError('replicate: prediction has no poll URL', 'retryable');
      await this.sleep(this.opts.pollMs ?? 1000);
      const res = await this.fetch(p.urls.get, {
        headers: auth,
        ...(ctx.signal ? { signal: ctx.signal } : {}),
      });
      if (!res.ok)
        throw new ProviderError(`replicate poll ${res.status}`, classifyStatus(res.status), res.status);
      p = (await res.json()) as Prediction;
    }
    if (p.status === 'failed' || p.status === 'canceled')
      throw new ProviderError(`replicate: ${p.error ?? p.status}`, 'fatal');
    if (p.status !== 'succeeded')
      throw new ProviderError('replicate: timed out waiting for the prediction', 'retryable');
    const url = Array.isArray(p.output) ? p.output[0] : p.output;
    if (!url) throw new ProviderError('replicate: no output', 'retryable');
    const { bytes, mime } = await loadBytes(url, this.fetch, ctx.signal);
    return { bytes, mime, costUsd: this.estimate(req) };
  }
}
