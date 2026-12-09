import type { BrandKit, DataRow, Template } from './types.ts';

const TOKEN = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/** Replaces `{{field}}` and `{{brand.name}}` tokens. Unknown tokens become empty strings. */
export function bind(text: string, data: DataRow, brand?: Pick<BrandKit, 'name'>): string {
  return text.replace(TOKEN, (_, key: string) => {
    if (key === 'brand.name') return brand?.name ?? '';
    return data[key] ?? '';
  });
}

export function tokensOf(text: string): string[] {
  return [...text.matchAll(TOKEN)].map((m) => m[1] as string);
}

/** Field defaults overlaid with the given row; extra columns are kept so CSV rows pass through untouched. */
export function withDefaults(template: Template, row: DataRow = {}): DataRow {
  const out: DataRow = {};
  for (const f of template.fields) out[f.key] = f.default;
  for (const [k, v] of Object.entries(row)) if (v !== undefined && v !== '') out[k] = v;
  return out;
}
