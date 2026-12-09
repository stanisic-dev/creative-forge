import type { DataRow } from './types.ts';

export interface CsvTable {
  headers: string[];
  rows: DataRow[];
}

/**
 * RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF, commas or semicolons
 * (picked from the header line). Blank lines are skipped; headers are trimmed.
 */
export function parseCsv(text: string): CsvTable {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i] as string;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === sep) {
      record.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new Error('unterminated quoted field');
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const nonEmpty = records.filter((r) => r.some((v) => v.trim() !== ''));
  const [head, ...body] = nonEmpty;
  if (!head) return { headers: [], rows: [] };
  const headers = head.map((h) => h.trim());
  const rows = body.map((r) => {
    const row: DataRow = {};
    headers.forEach((h, i) => {
      if (h) row[h] = (r[i] ?? '').trim();
    });
    return row;
  });
  return { headers, rows };
}

/** Writes rows back out (used for the sample download and round-trip tests). */
export function toCsv(headers: string[], rows: DataRow[]): string {
  const cell = (v: string) => (/[",\n\r;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return (
    [headers.map(cell).join(','), ...rows.map((r) => headers.map((h) => cell(r[h] ?? '')).join(','))].join(
      '\n',
    ) + '\n'
  );
}
