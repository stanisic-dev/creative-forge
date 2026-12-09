import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from '../src/index.ts';

describe('csv', () => {
  it('parses quotes, escaped quotes, CRLF and blank lines', () => {
    const t = parseCsv('﻿headline, price \r\n"Tea, green","€9"\r\n\r\n"He said ""hi""",\n');
    expect(t.headers).toEqual(['headline', 'price']);
    expect(t.rows).toEqual([
      { headline: 'Tea, green', price: '€9' },
      { headline: 'He said "hi"', price: '' },
    ]);
  });
  it('detects semicolons and multi-line fields', () => {
    const t = parseCsv('a;b\n"line one\nline two";2');
    expect(t.rows).toEqual([{ a: 'line one\nline two', b: '2' }]);
  });
  it('handles missing trailing cells, empty input and bad quotes', () => {
    expect(parseCsv('a,b,\n1').rows).toEqual([{ a: '1', b: '' }]);
    expect(parseCsv('')).toEqual({ headers: [], rows: [] });
    expect(() => parseCsv('a\n"open')).toThrow(/unterminated/);
  });
  it('round-trips through toCsv', () => {
    const rows = [
      { h: 'x, "y"', p: 'multi\nline' },
      { h: 'plain', p: '' },
    ];
    expect(parseCsv(toCsv(['h', 'p'], rows)).rows).toEqual(rows);
  });
});
