#!/usr/bin/env node
// Prints the CHANGELOG.md section for one version: `node tools/release-notes.mjs 1.0.0`.
import { readFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) {
  console.error('usage: release-notes.mjs <version>');
  process.exit(2);
}
const text = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
const start = text.indexOf(`## [${version}]`);
if (start === -1) {
  console.error(`no CHANGELOG entry for ${version}`);
  process.exit(1);
}
const rest = text.slice(start);
const next = rest.indexOf('\n## [', 1);
process.stdout.write((next === -1 ? rest : rest.slice(0, next)).trim() + '\n');
