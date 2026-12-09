import { describe, expect, it } from 'vitest';
import { fitText, measure, parseTtf, resolveFace, wrap, cssFont, round, FONT_FACES } from '../src/index.ts';
import { loadFonts } from './helpers.ts';

const fonts = loadFonts();
const sans = fonts.get('noto-sans-400')!;

describe('ttf', () => {
  it('reads vertical metrics and advances', () => {
    for (const f of FONT_FACES) {
      const m = fonts.get(f.key)!;
      expect(m.unitsPerEm).toBeGreaterThan(0);
      expect(m.ascent).toBeGreaterThan(0.5);
      expect(m.descent).toBeGreaterThan(0.1);
      expect(m.has(0x41)).toBe(true);
      expect(m.advance(0x20)).toBeGreaterThan(0.1);
    }
    expect(sans.has(0x4e00)).toBe(false);
    expect(sans.advance(0x4e00)).toBe(sans.advance(0x4e00)); // cached .notdef
    expect(sans.advance(0x57)).toBeGreaterThan(sans.advance(0x69)); // W wider than i
  });
  it('rejects non-fonts and fonts without tables', () => {
    expect(() => parseTtf(new Uint8Array(16))).toThrow(/not a TrueType/);
    const head = new Uint8Array(12);
    new DataView(head.buffer).setUint32(0, 0x00010000);
    expect(() => parseTtf(head)).toThrow(/no head table/);
  });
});

describe('fonts', () => {
  it('resolves the closest weight', () => {
    expect(resolveFace('quicksand', 400).key).toBe('quicksand-700');
    expect(resolveFace('noto-sans', 400).key).toBe('noto-sans-400');
    expect(() => resolveFace('comic' as never, 400)).toThrow();
    expect(cssFont(resolveFace('noto-sans', 700), 12.3456)).toBe('700 12.346px cf-noto-sans');
    expect(round(1.23456, 2)).toBe(1.23);
  });
});

describe('text fitting', () => {
  it('measures with letter spacing between glyphs only', () => {
    const plain = measure('AB', sans, 10);
    expect(measure('AB', sans, 10, 0.1)).toBeCloseTo(plain + 1, 6);
    expect(measure('', sans, 10, 0.1)).toBe(0);
  });
  it('wraps greedily and keeps explicit newlines', () => {
    const lines = wrap('one two three four\n\nfive', sans, 20, 120);
    expect(lines.map((l) => l.text)).toEqual(['one two', 'three four', '', 'five']);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(120);
  });
  it('wrapped widths equal the measured joined string', () => {
    const [line] = wrap('Slow mornings', sans, 32, 10_000, 0.12);
    expect(line!.width).toBeCloseTo(measure('Slow mornings', sans, 32, 0.12), 9);
  });
  it('splits words longer than the line', () => {
    const lines = wrap('Supercalifragilistic go', sans, 20, 60);
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(60);
    expect(lines.map((l) => l.text).join('')).toBe('Supercalifragilisticgo');
  });
  const base = { metrics: sans, lineHeight: 1.2, maxLines: 99, letterSpacing: 0 };
  it('picks the largest size on a quarter-pixel grid', () => {
    const r = fitText({
      ...base,
      text: 'Three teas for slow mornings',
      maxWidth: 400,
      maxHeight: 200,
      maxPx: 120,
      minPx: 10,
    });
    expect(r.truncated).toBe(false);
    expect((r.px * 4) % 1).toBe(0);
    expect(r.lines.length * r.lineBox).toBeLessThanOrEqual(200.01);
    const bigger = fitText({
      ...base,
      text: 'Three teas for slow mornings',
      maxWidth: 400,
      maxHeight: 200,
      maxPx: r.px + 0.25,
      minPx: r.px + 0.25,
    });
    expect(bigger.truncated).toBe(true);
  });
  it('respects maxLines and pill padding', () => {
    const one = fitText({
      ...base,
      text: 'Shop the autumn range',
      maxWidth: 300,
      maxHeight: 300,
      maxPx: 80,
      minPx: 8,
      maxLines: 1,
    });
    expect(one.lines).toHaveLength(1);
    const padded = fitText({
      ...base,
      text: 'Shop the autumn range',
      maxWidth: 300,
      maxHeight: 300,
      maxPx: 80,
      minPx: 8,
      maxLines: 1,
      padX: 1,
      padY: 0.5,
    });
    expect(padded.px).toBeLessThan(one.px);
    expect(padded.lines[0]!.width + 2 * padded.px).toBeLessThanOrEqual(300);
  });
  it('cuts with an ellipsis when nothing fits', () => {
    const r = fitText({
      ...base,
      text: 'a very long sentence that cannot possibly fit in this tiny box at all',
      maxWidth: 80,
      maxHeight: 20,
      maxPx: 30,
      minPx: 12,
      maxLines: 3,
    });
    expect(r.truncated).toBe(true);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]!.text.endsWith('…')).toBe(true);
    expect(r.lines[0]!.width).toBeLessThanOrEqual(80);
    const tiny = fitText({ ...base, text: 'abc', maxWidth: 1, maxHeight: 50, maxPx: 30, minPx: 12, padX: 5 });
    expect(tiny.truncated).toBe(true);
  });
  it('returns no lines for blank text', () => {
    expect(
      fitText({ ...base, text: '  ', maxWidth: 100, maxHeight: 100, maxPx: 20, minPx: 5 }).lines,
    ).toEqual([]);
  });
});

describe('ttf input types', () => {
  it('accepts an ArrayBuffer as well as a Uint8Array', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const buf = readFileSync(fileURLToPath(new URL('../fonts/NotoSans-Bold.ttf', import.meta.url)));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    expect(parseTtf(ab).advance(65)).toBe(fonts.get('noto-sans-700')!.advance(65));
  });
});

describe('word integrity', () => {
  it('shrinks rather than breaking a word across lines', () => {
    const m = loadFonts().get('noto-sans-700')!;
    const r = fitText({
      text: 'Shop',
      metrics: m,
      maxWidth: 100,
      maxHeight: 200,
      maxPx: 120,
      minPx: 8,
      lineHeight: 1.2,
      maxLines: 3,
      letterSpacing: 0,
    });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]!.text).toBe('Shop');
  });
});
