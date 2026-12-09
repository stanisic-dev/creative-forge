import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FONT_FACES, parseTtf, type FontMetrics } from '../src/index.ts';

export function loadFonts(): Map<string, FontMetrics> {
  const m = new Map<string, FontMetrics>();
  for (const f of FONT_FACES) {
    const bytes = readFileSync(fileURLToPath(new URL(`../fonts/${f.file}`, import.meta.url)));
    m.set(f.key, parseTtf(bytes));
  }
  return m;
}
