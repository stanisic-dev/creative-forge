// Bundles the browser renderer into one IIFE that the server renderer injects into headless Chromium.
import { build } from 'esbuild';

await build({
  entryPoints: [new URL('./src/harness.ts', import.meta.url).pathname],
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  minify: false,
  legalComments: 'none',
  outfile: new URL('./dist-harness/harness.js', import.meta.url).pathname,
  logLevel: 'warning',
});
console.log('render: dist-harness/harness.js');
