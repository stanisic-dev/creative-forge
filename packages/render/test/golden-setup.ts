import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The server renderer injects dist-harness/harness.js; rebuild it so golden tests never run stale code. */
export default function setup(): void {
  execFileSync(process.execPath, [fileURLToPath(new URL('../build-harness.mjs', import.meta.url))], {
    stdio: 'inherit',
  });
}
