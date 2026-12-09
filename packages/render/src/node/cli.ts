#!/usr/bin/env -S npx tsx
/**
 * creative-forge render — server-side exports with the same renderer the studio uses.
 *
 *   creative-forge --template promo-banner --brand halden --format iab-300x250 --type mp4 --out out/
 *   creative-forge --template product-post --csv rows.csv --format ig-post,og-image --out out/
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  SAMPLE_BRANDS,
  SAMPLE_TEMPLATES,
  assertTemplate,
  getFormat,
  parseCsv,
  validateBrandKit,
  type BrandKit,
  type DataRow,
} from '@creative-forge/schema';
import { ServerRenderer } from './server.ts';

const HELP = `usage: creative-forge --template <id|file.json> --format <ids> [options]

  --brand <id|file.json>   halden | kite | marlow or a brand kit file (default halden)
  --format <ids>           comma-separated format ids (default: every format of the template)
  --data <json>            one data row as JSON
  --csv <file>             one creative per row
  --type <t>               png | jpeg | webp | pdf | mp4 | webm (default png)
  --asset <id=file>        map an image source, e.g. asset:product-cutout=./tin.png (repeatable)
  --out <dir>              output directory (default ./out)
  --fps <n>                frames per second for video (default 30)`;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'row';

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      template: { type: 'string' },
      brand: { type: 'string', default: 'halden' },
      format: { type: 'string' },
      data: { type: 'string' },
      csv: { type: 'string' },
      type: { type: 'string', default: 'png' },
      asset: { type: 'string', multiple: true, default: [] },
      out: { type: 'string', default: 'out' },
      fps: { type: 'string', default: '30' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || !values.template) {
    console.log(HELP);
    return values.help ? 0 : 2;
  }
  const template = values.template.endsWith('.json')
    ? assertTemplate(JSON.parse(readFileSync(values.template, 'utf8')))
    : SAMPLE_TEMPLATES.find((t) => t.id === values.template);
  if (!template) throw new Error(`unknown template ${values.template}`);
  const brand: BrandKit | undefined = values.brand.endsWith('.json')
    ? JSON.parse(readFileSync(values.brand, 'utf8'))
    : SAMPLE_BRANDS[values.brand];
  if (!brand) throw new Error(`unknown brand ${values.brand}`);
  const issues = validateBrandKit(brand);
  if (issues.length) throw new Error(`brand kit: ${issues.map((i) => `${i.path} ${i.message}`).join('; ')}`);
  const formats = values.format ? values.format.split(',') : template.formats;
  formats.forEach(getFormat);
  const rows: DataRow[] = values.csv
    ? parseCsv(readFileSync(values.csv, 'utf8')).rows
    : [values.data ? (JSON.parse(values.data) as DataRow) : {}];
  const assets: Record<string, string> = {};
  for (const a of values.asset) {
    const at = a.indexOf('=');
    if (at < 1) throw new Error(`--asset needs id=file, got ${a}`);
    assets[a.slice(0, at)] = resolve(a.slice(at + 1));
  }
  const type = values.type;
  if (!['png', 'jpeg', 'webp', 'pdf', 'mp4', 'webm'].includes(type)) throw new Error(`unknown type ${type}`);
  mkdirSync(values.out, { recursive: true });
  const r = await ServerRenderer.launch({ assets });
  let files = 0;
  try {
    for (const [i, row] of rows.entries()) {
      const base = `${String(i + 1).padStart(2, '0')}-${slug(Object.values(row)[0] ?? template.id)}`;
      for (const format of formats) {
        const job = { template, brand, data: row, format };
        if (type === 'pdf') {
          writeFileSync(join(values.out, `${base}-${format}.pdf`), await r.renderPdf(job));
          files++;
        } else if (type === 'mp4' || type === 'webm') {
          await r.renderVideo(job, type, join(values.out, `${base}-${format}.${type}`), Number(values.fps));
          files++;
        } else
          for (let p = 0; p < template.pages.length; p++) {
            const { bytes, truncated } = await r.render({ ...job, page: p }, type as 'png' | 'jpeg' | 'webp');
            if (truncated.length)
              console.warn(`${base} ${format} p${p + 1}: text cut in ${truncated.join(', ')}`);
            const suffix = template.pages.length > 1 ? `-p${p + 1}` : '';
            writeFileSync(
              join(values.out, `${base}-${format}${suffix}.${type === 'jpeg' ? 'jpg' : type}`),
              bytes,
            );
            files++;
          }
      }
    }
  } finally {
    await r.close();
  }
  console.log(`wrote ${files} file(s) to ${values.out}`);
  return 0;
}

if (import.meta.url === `file://${process.argv[1]}`)
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
