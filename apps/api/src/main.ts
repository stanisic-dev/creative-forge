import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { CostLedger, JobQueue, LocalStorage, S3Storage, openDb, startWorker } from '@creative-forge/pipeline';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const cfg = loadConfig();
mkdirSync(cfg.dataDir, { recursive: true });
const db = openDb(join(cfg.dataDir, 'creative-forge.sqlite'));
const queue = new JobQueue(db);
const ledger = new CostLedger(db, () => cfg.dailyCapUsd);
const storage =
  cfg.storage.kind === 's3'
    ? new S3Storage(cfg.storage)
    : new LocalStorage(join(cfg.dataDir, 'assets'), `${cfg.publicBase}/v1/assets`);
const log = (msg: string, extra: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));

const worker = startWorker({
  queue,
  ledger,
  providers: cfg.providers,
  storage,
  webhook: { secret: cfg.webhookSecret },
  log,
});
const app = createApp({
  queue,
  ledger,
  storage,
  providers: cfg.providers,
  tokens: cfg.tokens,
  corsOrigin: cfg.corsOrigin,
  maxBodyBytes: cfg.maxBodyBytes,
  allowHttpWebhooks: cfg.allowHttpWebhooks,
});
const server = createServer((req, res) => void app(req, res));
server.listen(cfg.port, () => {
  log('listening', {
    port: cfg.port,
    providers: cfg.providers.map((p) => `${p.id}${p.available() ? '' : ' (no key)'}`),
    storage: cfg.storage.kind,
    auth: cfg.tokens.size ? `${cfg.tokens.size} token(s)` : 'dev mode (no tokens)',
  });
});

const shutdown = async () => {
  server.close();
  await worker.stop();
  db.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
