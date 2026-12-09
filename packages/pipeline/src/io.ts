import { ProviderError, classifyStatus } from './types.ts';

export type Fetch = typeof fetch;

/** Decodes a data URL or downloads an https URL. */
export async function loadBytes(
  src: string,
  fetchImpl: Fetch,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const m = /^data:([\w/+.-]+);base64,(.*)$/s.exec(src);
  if (m) return { bytes: new Uint8Array(Buffer.from(m[2] as string, 'base64')), mime: m[1] as string };
  let res: Response;
  try {
    res = await fetchImpl(src, signal ? { signal } : {});
  } catch (err) {
    throw new ProviderError(`download failed: ${(err as Error).message}`, 'retryable');
  }
  if (!res.ok) throw new ProviderError(`download ${res.status}`, classifyStatus(res.status), res.status);
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    mime: res.headers.get('content-type') ?? 'application/octet-stream',
  };
}

export function toDataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
}

/** JSON POST with error classification; network failures and 429/5xx are retryable. */
export async function postJson(
  fetchImpl: Fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (signal?.aborted) throw new ProviderError('aborted', 'fatal');
    throw new ProviderError(`network: ${(err as Error).message}`, 'retryable');
  }
  const text = await res.text();
  if (!res.ok)
    throw new ProviderError(
      `HTTP ${res.status}: ${text.slice(0, 200)}`,
      classifyStatus(res.status),
      res.status,
    );
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('provider returned invalid JSON', 'retryable');
  }
}
