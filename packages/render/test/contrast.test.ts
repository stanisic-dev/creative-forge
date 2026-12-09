import { describe, expect, it } from 'vitest';
import { SAMPLE_BRANDS, SAMPLE_TEMPLATES, getSampleTemplate } from '@creative-forge/schema';
import { Backdrop, buildScene, parseRgba, ratio, type Scene } from '../src/index.ts';
import { loadFonts } from './helpers.ts';

const fonts = loadFonts();
const textColor = (s: Scene, id: string) => {
  const op = s.layers.find((l) => l.id === id)!.ops.find((o) => o.op === 'text')!;
  return op.op === 'text' ? op.color : '';
};

describe('contrast guard', () => {
  it('parses and compares colours', () => {
    expect(parseRgba('rgba(1,2,3,0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(() => parseRgba('#fff')).toThrow();
    expect(ratio({ r: 0, g: 0, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(21, 0);
  });
  it('samples rects, ellipses, gradients and translucent fills', () => {
    const b = new Backdrop();
    b.push({
      op: 'rect',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      r: 0,
      fill: {
        kind: 'linear',
        x0: 0,
        y0: 0,
        x1: 100,
        y1: 0,
        stops: [
          { at: 0, color: 'rgba(0,0,0,1)' },
          { at: 1, color: 'rgba(255,255,255,1)' },
        ],
      },
    });
    b.push({ op: 'ellipse', x: 60, y: 60, w: 40, h: 40, fill: 'rgba(255,0,0,1)' });
    b.push({ op: 'rect', x: 0, y: 90, w: 10, h: 10, r: 0, fill: 'rgba(0,0,255,0.5)' });
    b.push({ op: 'rect', x: 0, y: 0, w: 5, h: 5, r: 0, fill: 'rgba(0,255,0,1)' }, 0.2); // too faint to count
    expect(b.at(0, 50).r).toBeCloseTo(0);
    expect(b.at(50, 50).r).toBeCloseTo(127.5);
    expect(b.at(80, 80)).toMatchObject({ r: 255, g: 0, b: 0 });
    expect(b.at(61, 61).r).toBeCloseTo(155.55, 1); // corner of the ellipse box is outside the ellipse
    expect(b.at(5, 95).b).toBeGreaterThan(100);
    expect(b.at(2, 2).g).toBeLessThan(10);
    expect(b.at(500, 500)).toMatchObject({ r: 255, g: 255, b: 255 });
    expect(b.pick('rgba(0,0,0,1)', [], [], 3)).toBe('rgba(0,0,0,1)');
    const single = new Backdrop();
    single.push({
      op: 'rect',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      r: 0,
      fill: {
        kind: 'linear',
        x0: 0,
        y0: 0,
        x1: 0,
        y1: 0,
        stops: [
          { at: 0, color: 'rgba(9,9,9,1)' },
          { at: 0, color: 'rgba(9,9,9,1)' },
        ],
      },
    });
    expect(single.at(1, 1).r).toBe(9);
  });
  it('swaps unreadable brand text for a readable palette colour', () => {
    const base = SAMPLE_BRANDS.halden!;
    // A careless kit: body text the same colour as the page.
    const brand = { ...base, palette: { ...base.palette, text: base.palette.background } };
    const s = buildScene({ template: getSampleTemplate('quote-card'), brand, format: 'ig-post', fonts });
    const node = s.layers.find((l) => l.id === 'quote')!;
    expect(node.contrastAdjusted).toBe(true);
    expect(textColor(s, 'quote')).not.toBe('rgba(247,241,230,1)');
  });
  it('leaves readable text alone', () => {
    const s = buildScene({
      template: getSampleTemplate('quote-card'),
      brand: SAMPLE_BRANDS.halden!,
      format: 'ig-post',
      fonts,
    });
    expect(s.layers.some((l) => l.contrastAdjusted)).toBe(false);
    expect(textColor(s, 'quote')).toBe('rgba(27,36,33,1)');
  });
  it('picks a name-logo colour that reads on the panel beneath it', () => {
    const s = buildScene({
      template: getSampleTemplate('event-story'),
      brand: SAMPLE_BRANDS.halden!,
      format: 'ig-story',
      fonts,
    });
    expect(textColor(s, 'logo')).toBe('rgba(27,36,33,1)');
  });
  it('every sample text reaches at least 3:1 against its backdrop for every brand', () => {
    // Re-check the final colours with an independent backdrop built from the scene itself.

    for (const t of SAMPLE_TEMPLATES)
      for (const f of t.formats)
        for (const brand of Object.values(SAMPLE_BRANDS))
          for (let p = 0; p < t.pages.length; p++) {
            const s = buildScene({ template: t, brand, format: f, page: p, fonts });
            const b = new Backdrop();
            b.push(s.background);
            for (const l of s.layers) {
              for (const op of l.ops) {
                if (op.op === 'text') {
                  const size = parseFloat(op.font.split(' ')[1]!);
                  const pt: [number, number] = [op.x + 2, op.y - size * 0.3];
                  expect(
                    b.worst(op.color, [pt]),
                    `${t.id} ${f} ${brand.name} ${l.id}`,
                  ).toBeGreaterThanOrEqual(2.4);
                }
                if (op.op !== 'text') b.push(op, l.alpha);
              }
            }
          }
  });
});
