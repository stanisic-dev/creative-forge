import { FalProvider, MockProvider, ReplicateProvider, type Provider } from '@creative-forge/pipeline';

export interface Config {
  port: number;
  dataDir: string;
  /** token → user id. Empty means dev mode: every request is user "dev". */
  tokens: Map<string, string>;
  providers: Provider[];
  dailyCapUsd: number;
  webhookSecret: string;
  storage:
    | { kind: 'local' }
    | {
        kind: 's3';
        endpoint: string;
        bucket: string;
        region: string;
        accessKeyId: string;
        secretAccessKey: string;
        publicBase?: string;
      };
  publicBase: string;
  corsOrigin: string;
  maxBodyBytes: number;
  allowHttpWebhooks: boolean;
}

type Env = Record<string, string | undefined>;

/** Reads configuration from the environment. Keys are only ever read here, never logged. */
export function loadConfig(env: Env = process.env): Config {
  const tokens = new Map<string, string>();
  for (const pair of (env.API_TOKENS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    const at = pair.lastIndexOf(':');
    if (at < 1) throw new Error('API_TOKENS must look like token:user,token2:user2');
    tokens.set(pair.slice(0, at), pair.slice(at + 1));
  }
  if (tokens.size === 0 && env.NODE_ENV === 'production')
    throw new Error('API_TOKENS is required in production');
  const order = (env.PROVIDERS ?? 'fal,replicate,mock')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const providers = order.map((id): Provider => {
    if (id === 'fal') return new FalProvider({ ...(env.FAL_KEY ? { key: env.FAL_KEY } : {}) });
    if (id === 'replicate')
      return new ReplicateProvider({
        ...(env.REPLICATE_API_TOKEN ? { token: env.REPLICATE_API_TOKEN } : {}),
      });
    if (id === 'mock') return new MockProvider();
    throw new Error(`unknown provider "${id}" in PROVIDERS`);
  });
  const storage: Config['storage'] =
    (env.STORAGE ?? 'local') === 's3'
      ? {
          kind: 's3',
          endpoint: required(env, 'S3_ENDPOINT'),
          bucket: required(env, 'S3_BUCKET'),
          region: env.S3_REGION ?? 'us-east-1',
          accessKeyId: required(env, 'S3_ACCESS_KEY_ID'),
          secretAccessKey: required(env, 'S3_SECRET_ACCESS_KEY'),
          ...(env.S3_PUBLIC_BASE ? { publicBase: env.S3_PUBLIC_BASE } : {}),
        }
      : { kind: 'local' };
  const cap = Number(env.DAILY_CAP_USD ?? '1');
  if (!Number.isFinite(cap) || cap < 0) throw new Error('DAILY_CAP_USD must be a non-negative number');
  return {
    port: Number(env.PORT ?? 8787),
    dataDir: env.DATA_DIR ?? '.data',
    tokens,
    providers,
    dailyCapUsd: cap,
    webhookSecret: env.WEBHOOK_SECRET ?? 'dev-webhook-secret',
    storage,
    publicBase: (env.PUBLIC_BASE ?? '').replace(/\/$/, ''),
    corsOrigin: env.CORS_ORIGIN ?? '*',
    maxBodyBytes: Number(env.MAX_BODY_BYTES ?? 12 * 1024 * 1024),
    allowHttpWebhooks: env.ALLOW_HTTP_WEBHOOKS === '1',
  };
}

function required(env: Env, key: string): string {
  const v = env[key];
  if (!v) throw new Error(`${key} is required when STORAGE=s3`);
  return v;
}
