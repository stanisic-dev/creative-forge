/**
 * Minimal browser client for fal.ai with a key the user pastes in (BYOK). The key lives in
 * memory only: it is never written to storage, never sent anywhere but fal.run.
 */
export type AiOp = 'remove-background' | 'generate-background' | 'upscale';

export const FAL_ENDPOINTS: Record<AiOp, string> = {
  'remove-background': 'fal-ai/birefnet',
  'generate-background': 'fal-ai/flux/schnell',
  upscale: 'fal-ai/esrgan',
};

export interface FalInput {
  op: AiOp;
  imageDataUrl?: string;
  prompt?: string;
  width?: number;
  height?: number;
}

export function falBody(input: FalInput): Record<string, unknown> {
  switch (input.op) {
    case 'remove-background':
      if (!input.imageDataUrl) throw new Error('an image is required');
      return { image_url: input.imageDataUrl };
    case 'upscale':
      if (!input.imageDataUrl) throw new Error('an image is required');
      return { image_url: input.imageDataUrl, scale: 2 };
    case 'generate-background': {
      if (!input.prompt?.trim()) throw new Error('a prompt is required');
      return {
        prompt: input.prompt,
        image_size: { width: input.width ?? 1024, height: input.height ?? 1024 },
        num_images: 1,
      };
    }
  }
}

export function looksLikeFalKey(key: string): boolean {
  return /^[A-Za-z0-9-]{8,}:[A-Za-z0-9]{16,}$/.test(key.trim());
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Runs one synchronous fal request and returns the URL of the produced image. */
export async function runFal(key: string, input: FalInput, fetchImpl: Fetch = fetch): Promise<string> {
  const res = await fetchImpl(`https://fal.run/${FAL_ENDPOINTS[input.op]}`, {
    method: 'POST',
    headers: { authorization: `Key ${key.trim()}`, 'content-type': 'application/json' },
    body: JSON.stringify(falBody(input)),
  });
  if (!res.ok) {
    const hint =
      res.status === 401 || res.status === 403 ? 'the key was rejected' : `fal answered ${res.status}`;
    throw new Error(hint);
  }
  const json = (await res.json()) as { image?: { url?: string }; images?: Array<{ url?: string }> };
  const url = json.image?.url ?? json.images?.[0]?.url;
  if (!url) throw new Error('fal returned no image');
  return url;
}
