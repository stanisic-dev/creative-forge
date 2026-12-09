import { getFormat, type CsvTable, type DataRow, type Template } from '@creative-forge/schema';

export interface BatchItem {
  row: number;
  data: DataRow;
  formatId: string;
  page: number;
  /** Path inside the export ZIP, unique within the batch. */
  path: string;
}

export interface BatchReport {
  items: BatchItem[];
  /** Template fields absent from the CSV header (template defaults are used). */
  missing: string[];
  /** CSV columns the template does not use. */
  unused: string[];
  /** Rows skipped because every cell was empty. */
  skipped: number[];
}

export const MAX_BATCH_ROWS = 200;

export function slug(s: string, max = 40): string {
  const out = s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
  return out || 'item';
}

/** Picks a readable name for a row: the first non-empty text field value. */
export function rowLabel(template: Template, data: DataRow, index: number): string {
  for (const f of template.fields) {
    if (f.type === 'image') continue;
    const v = data[f.key]?.trim();
    if (v) return `${String(index + 1).padStart(3, '0')}-${slug(v)}`;
  }
  return String(index + 1).padStart(3, '0');
}

/**
 * Expands a CSV into one creative per row × format × page. A row only overrides the
 * fields it actually fills, so a sparse CSV still renders with the template defaults.
 */
export function planBatch(
  template: Template,
  table: CsvTable,
  formats: string[],
  ext = 'png',
): BatchReport {
  if (formats.length === 0) throw new Error('pick at least one format');
  for (const f of formats) {
    getFormat(f);
    if (!template.formats.includes(f)) throw new Error(`${template.name} does not support ${f}`);
  }
  if (table.rows.length > MAX_BATCH_ROWS) throw new Error(`at most ${MAX_BATCH_ROWS} rows per batch`);
  const keys = new Set(template.fields.map((f) => f.key));
  const missing = template.fields.map((f) => f.key).filter((k) => !table.headers.includes(k));
  const unused = table.headers.filter((h) => !keys.has(h));
  const items: BatchItem[] = [];
  const skipped: number[] = [];
  const used = new Set<string>();
  table.rows.forEach((raw, i) => {
    const data: DataRow = {};
    for (const k of keys) {
      const v = raw[k];
      if (v !== undefined && v.trim() !== '') data[k] = v;
    }
    if (Object.keys(data).length === 0) {
      skipped.push(i);
      return;
    }
    let label = rowLabel(template, data, i);
    while (used.has(label)) label += '-x';
    used.add(label);
    for (const formatId of formats) {
      const pages = template.pages.length;
      for (let p = 0; p < pages; p++) {
        const name = pages > 1 ? `${label}-${p + 1}` : label;
        items.push({ row: i, data, formatId, page: p, path: `${formatId}/${name}.${ext}` });
      }
    }
  });
  return { items, missing, unused, skipped };
}

/** A starter CSV with the template's fields and two example rows. */
export function sampleCsvRows(template: Template): DataRow[] {
  const base: DataRow = {};
  for (const f of template.fields) base[f.key] = f.default;
  return [base];
}
