import type { Fetch } from '../io.ts';
import { amzDate, sha256Hex, signV4 } from '../sigv4.ts';
import { safeKey, type Storage, type StoredObject } from './types.ts';

export interface S3Options {
  /** e.g. https://s3.eu-central-1.amazonaws.com or http://minio:9000 */
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Public URL prefix for objects (CDN or bucket website). Defaults to the path-style object URL. */
  publicBase?: string;
  fetch?: Fetch;
  now?: () => number;
}

/** Path-style S3 PUT/GET signed with SigV4. Works with AWS S3, MinIO and other compatible stores. */
export class S3Storage implements Storage {
  readonly kind = 's3';
  private readonly fetch: Fetch;
  constructor(private readonly o: S3Options) {
    this.fetch = o.fetch ?? fetch;
  }

  private url(key: string): URL {
    return new URL(`${this.o.endpoint.replace(/\/$/, '')}/${this.o.bucket}/${safeKey(key)}`);
  }

  private headers(
    method: string,
    url: URL,
    payload: Uint8Array,
    extra: Record<string, string> = {},
  ): Record<string, string> {
    const date = amzDate((this.o.now ?? Date.now)());
    const payloadHash = sha256Hex(payload);
    const headers: Record<string, string> = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': date,
      ...extra,
    };
    const { authorization } = signV4({
      method,
      url,
      headers,
      payloadHash,
      accessKeyId: this.o.accessKeyId,
      secretAccessKey: this.o.secretAccessKey,
      region: this.o.region,
      amzDate: date,
    });
    const { host: _host, ...rest } = headers;
    return { ...rest, authorization };
  }

  async put(key: string, bytes: Uint8Array, mime: string): Promise<StoredObject> {
    const url = this.url(key);
    const res = await this.fetch(url, {
      method: 'PUT',
      headers: this.headers('PUT', url, bytes, { 'content-type': mime }),
      body: Buffer.from(bytes),
    });
    if (!res.ok) throw new Error(`S3 PUT ${key}: HTTP ${res.status}`);
    const base = this.o.publicBase ?? `${this.o.endpoint.replace(/\/$/, '')}/${this.o.bucket}`;
    return { key, url: `${base.replace(/\/$/, '')}/${key}` };
  }

  async get(key: string): Promise<{ bytes: Uint8Array; mime: string } | undefined> {
    const url = this.url(key);
    const res = await this.fetch(url, { method: 'GET', headers: this.headers('GET', url, new Uint8Array()) });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`S3 GET ${key}: HTTP ${res.status}`);
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      mime: res.headers.get('content-type') ?? 'application/octet-stream',
    };
  }
}
