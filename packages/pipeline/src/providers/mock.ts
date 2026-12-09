import { loadBytes, type Fetch } from '../io.ts';
import { generateBackground, removeBackground, upscale } from '../ops.ts';
import { decodePng, encodePng } from '../png.ts';
import {
  ProviderError,
  type JobRequest,
  type Operation,
  type Provider,
  type ProviderOutput,
} from '../types.ts';

export interface MockOptions {
  id?: string;
  /** Fail this many calls first (exercises retry and fallback). */
  failFirst?: number;
  failKind?: 'retryable' | 'fatal';
  /** Pretend cost per call so cost caps can be tested without paid providers. */
  costUsd?: number;
  palette?: string[];
  ops?: Operation[];
  fetch?: Fetch;
}

/** Deterministic local provider: real pixels, no network, no key. Used by tests, CI and the demo. */
export class MockProvider implements Provider {
  readonly id: string;
  calls = 0;
  private failures: number;

  constructor(private readonly opts: MockOptions = {}) {
    this.id = opts.id ?? 'mock';
    this.failures = opts.failFirst ?? 0;
  }

  supports(op: Operation): boolean {
    return (this.opts.ops ?? ['remove-background', 'generate-background', 'upscale']).includes(op);
  }
  available(): boolean {
    return true;
  }
  estimate(): number {
    return this.opts.costUsd ?? 0;
  }

  async run(req: JobRequest): Promise<ProviderOutput> {
    this.calls++;
    if (this.failures > 0) {
      this.failures--;
      throw new ProviderError('mock failure', this.opts.failKind ?? 'retryable', 503);
    }
    const cost = this.opts.costUsd ?? 0;
    if (req.operation === 'generate-background') {
      const img = generateBackground(
        req.prompt ?? '',
        req.width ?? 512,
        req.height ?? 512,
        this.opts.palette ?? [],
        req.seed,
      );
      return { bytes: encodePng(img), mime: 'image/png', costUsd: cost };
    }
    const { bytes, mime } = await loadBytes(req.image ?? '', this.opts.fetch ?? fetch);
    if (mime !== 'image/png') throw new ProviderError('the mock provider only reads PNG input', 'fatal');
    const img = decodePng(bytes);
    const out = req.operation === 'remove-background' ? removeBackground(img) : upscale(img, req.scale ?? 2);
    return { bytes: encodePng(out), mime: 'image/png', costUsd: cost };
  }
}
