import { loadBytes, postJson, type Fetch } from '../io.ts';
import {
  ProviderError,
  type JobRequest,
  type Operation,
  type Provider,
  type ProviderOutput,
  type RunContext,
} from '../types.ts';

/** Endpoint per operation and a list-price estimate in USD (check fal.ai pricing; override via `prices`). */
export const FAL_MODELS: Record<Operation, { model: string; price: (r: JobRequest) => number }> = {
  'remove-background': { model: 'fal-ai/birefnet', price: () => 0.003 },
  'generate-background': {
    model: 'fal-ai/flux/schnell',
    price: (r) => 0.003 * Math.max(1, Math.ceil(((r.width ?? 1024) * (r.height ?? 1024)) / 1_048_576)),
  },
  upscale: { model: 'fal-ai/esrgan', price: () => 0.004 },
};

export interface FalOptions {
  key?: string;
  fetch?: Fetch;
  baseUrl?: string;
  prices?: Partial<Record<Operation, number>>;
}

/** fal.ai synchronous endpoints (`https://fal.run/<model>`). Key: `FAL_KEY` or the studio's key dialog. */
export class FalProvider implements Provider {
  readonly id = 'fal';
  private readonly fetch: Fetch;

  constructor(private readonly opts: FalOptions = {}) {
    this.fetch = opts.fetch ?? fetch;
  }

  supports(): boolean {
    return true;
  }
  available(): boolean {
    return !!this.opts.key;
  }
  estimate(req: JobRequest): number {
    return this.opts.prices?.[req.operation] ?? FAL_MODELS[req.operation].price(req);
  }

  body(req: JobRequest): Record<string, unknown> {
    switch (req.operation) {
      case 'remove-background':
        return { image_url: req.image };
      case 'upscale':
        return { image_url: req.image, scale: req.scale ?? 2 };
      case 'generate-background':
        return {
          prompt: req.prompt,
          image_size: { width: req.width ?? 1024, height: req.height ?? 1024 },
          num_images: 1,
          ...(req.seed !== undefined ? { seed: req.seed } : {}),
        };
    }
  }

  async run(req: JobRequest, ctx: RunContext): Promise<ProviderOutput> {
    if (!this.opts.key) throw new ProviderError('fal: no key configured', 'fatal');
    const { model } = FAL_MODELS[req.operation];
    const json = (await postJson(
      this.fetch,
      `${this.opts.baseUrl ?? 'https://fal.run'}/${model}`,
      { authorization: `Key ${this.opts.key}` },
      this.body(req),
      ctx.signal,
    )) as { image?: { url?: string }; images?: Array<{ url?: string }> };
    const url = json.image?.url ?? json.images?.[0]?.url;
    if (!url) throw new ProviderError('fal: response has no image', 'retryable');
    const { bytes, mime } = await loadBytes(url, this.fetch, ctx.signal);
    return { bytes, mime, costUsd: this.estimate(req) };
  }
}
