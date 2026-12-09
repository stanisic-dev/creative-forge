export type Operation = 'remove-background' | 'generate-background' | 'upscale';

export const OPERATIONS: readonly Operation[] = ['remove-background', 'generate-background', 'upscale'];

export interface JobRequest {
  operation: Operation;
  /** Input image as an https URL or a data URL (remove-background, upscale). */
  image?: string;
  /** Prompt for generate-background. */
  prompt?: string;
  width?: number;
  height?: number;
  /** Upscale factor. */
  scale?: 2 | 4;
  seed?: number;
}

export interface ProviderOutput {
  bytes: Uint8Array;
  mime: string;
  /** What the call actually cost in USD (list price estimate where the provider does not report it). */
  costUsd: number;
}

export interface RunContext {
  signal?: AbortSignal;
}

export interface Provider {
  readonly id: string;
  supports(op: Operation): boolean;
  /** False when the provider has no key configured; the router skips it. */
  available(): boolean;
  /** Upper bound in USD, reserved against the user's daily cap before the call. */
  estimate(req: JobRequest): number;
  run(req: JobRequest, ctx: RunContext): Promise<ProviderOutput>;
}

export type FailureKind = 'retryable' | 'fatal';

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly kind: FailureKind,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/** 408, 409, 425, 429 and 5xx are worth retrying; other 4xx mean the request itself is wrong. */
export function classifyStatus(status: number): FailureKind {
  if (status === 408 || status === 409 || status === 425 || status === 429 || status >= 500)
    return 'retryable';
  return 'fatal';
}

export function validateRequest(req: JobRequest): string | undefined {
  if (!(['remove-background', 'generate-background', 'upscale'] as string[]).includes(req.operation))
    return `unknown operation "${req.operation}"`;
  if (req.operation === 'generate-background') {
    if (!req.prompt?.trim()) return 'prompt is required';
    if (req.prompt.length > 1000) return 'prompt is too long';
    const w = req.width ?? 1024;
    const h = req.height ?? 1024;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 64 || h < 64 || w > 2048 || h > 2048)
      return 'width and height must be integers within 64–2048';
  } else {
    if (!req.image) return 'image is required';
    if (!/^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(req.image))
      return 'image must be an https URL or an image data URL';
    if (req.operation === 'upscale' && req.scale !== undefined && req.scale !== 2 && req.scale !== 4)
      return 'scale must be 2 or 4';
  }
  return undefined;
}
