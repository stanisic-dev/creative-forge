import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_BRANDS,
  SAMPLE_TEMPLATES,
  getFormat,
  getSampleTemplate,
  type BrandKit,
} from '@creative-forge/schema';
import { animate, buildScene, ease, imageSources, paintFor, resolvePage, type Scene } from '../src/index.ts';
import { loadFonts } from './helpers.ts';

const fonts = loadFonts();
const imageSize = (src: string) => (src.startsWith('asset:') ? { width: 800, height: 1000 } : undefined);

const cases = SAMPLE_TEMPLATES.flatMap((t) =>
  t.formats.flatMap((f) => t.pages.map((_, p) => [t.id, f, p] as const)),
);

describe('every template at every format', () => {
  it.each(cases)('%s @ %s page %i lays out without overflow', (id, format, page) => {
    for (const brand of Object.values(SAMPLE_BRANDS)) {
      const scene = buildScene({ template: getSampleTemplate(id), brand, format, page, fonts, imageSize });
      const truncated = scene.layers.filter((l) => l.truncated).map((l) => l.id);
      expect(truncated, `${brand.name}`).toEqual([]);
      for (const l of scene.layers)
        for (const op of l.ops) {
          if (op.op !== 'text') continue;
          expect(op.x, `${l.id} x`).toBeGreaterThanOrEqual(-0.5);
          expect(op.y, `${l.id} y`).toBeLessThanOrEqual(scene.height + 0.5);
        }
    }
  });
});

function digest(scene: Scene): string {
  return createHash('sha256').update(JSON.stringify(scene)).digest('hex').slice(0, 16);
}

describe('determinism', () => {
  it('the same input gives the same display list', () => {
    const t = getSampleTemplate('product-post');
    const a = buildScene({ template: t, brand: SAMPLE_BRANDS.halden!, format: 'ig-post', fonts, imageSize });
    const b = buildScene({
      template: structuredClone(t),
      brand: structuredClone(SAMPLE_BRANDS.halden!),
      format: 'ig-post',
      fonts: loadFonts(),
      imageSize,
    });
    expect(digest(a)).toBe(digest(b));
  });
  it('coordinates are rounded to three decimals', () => {
    const s = buildScene({
      template: getSampleTemplate('quote-card'),
      brand: SAMPLE_BRANDS.marlow!,
      format: 'li-post',
      fonts,
    });
    const nums = JSON.stringify(s).match(/-?\d+\.\d+/g) ?? [];
    for (const n of nums) expect(n.split('.')[1]!.length).toBeLessThanOrEqual(3);
  });
});

describe('scene details', () => {
  const brand = SAMPLE_BRANDS.halden!;
  it('fits a long headline smaller than a short one', () => {
    const t = getSampleTemplate('product-post');
    const size = (headline: string) => {
      const s = buildScene({ template: t, brand, data: { headline }, format: 'ig-post', fonts });
      const op = s.layers.find((l) => l.id === 'headline')!.ops[0]!;
      return op.op === 'text' ? parseFloat(op.font.split(' ')[1]!) : 0;
    };
    expect(size('Tea')).toBeGreaterThan(
      size('A much, much longer headline about tea that needs three lines'),
    );
  });
  it('marks overflowing text as truncated', () => {
    const t = getSampleTemplate('yt-thumbnail');
    const s = buildScene({
      template: t,
      brand,
      data: { headline: 'word '.repeat(80) },
      format: 'yt-thumb',
      fonts,
    });
    expect(s.layers.find((l) => l.id === 'headline')!.truncated).toBe(true);
  });
  it('hides showIf layers when the field is blank', () => {
    const t = getSampleTemplate('product-post');
    const ids = (price: string) =>
      buildScene({ template: t, brand, data: { price }, format: 'ig-post', fonts }).layers.map((l) => l.id);
    expect(ids('€9')).toContain('badge');
    expect(ids(' ')).not.toContain('badge');
  });
  it('applies layout-class overrides and hidden layers', () => {
    const t = getSampleTemplate('sale-event');
    expect(resolvePage(t.pages[0]!, 728, 90).map((l) => l.id)).not.toContain('logo');
    expect(resolvePage(t.pages[0]!, 1080, 1080).map((l) => l.id)).toContain('logo');
    const strip = resolvePage(t.pages[0]!, 728, 90).find((l) => l.id === 'discount')!;
    expect(strip.box.w).toBe(0.24);
  });
  it('places images with contain and cover', () => {
    const t = structuredClone(getSampleTemplate('product-post'));
    const s = buildScene({ template: t, brand, format: 'ig-post', fonts, imageSize });
    const img = s.layers.find((l) => l.id === 'image')!.ops[0]!;
    expect(img.op).toBe('image');
    if (img.op === 'image') expect(img.w / img.h).toBeCloseTo(0.8, 2);
    const layer = t.pages[0]!.layers.find((l) => l.id === 'image')!;
    if (layer.type === 'image') {
      layer.fit = 'cover';
      layer.radius = 0.1;
    }
    const c = buildScene({ template: t, brand, format: 'ig-post', fonts, imageSize }).layers.find(
      (l) => l.id === 'image',
    )!.ops[0]!;
    if (c.op === 'image') {
      expect(c.sh).toBeLessThan(1000);
      expect(c.r).toBeGreaterThan(0);
    }
    const none = buildScene({ template: t, brand, format: 'ig-post', fonts });
    expect(none.layers.find((l) => l.id === 'image')!.ops).toEqual([]);
  });
  it('draws the brand name when there is no logo, readable on the background', () => {
    const t = getSampleTemplate('launch-carousel');
    const cover = buildScene({ template: t, brand, format: 'ig-carousel', fonts });
    const op = cover.layers.find((l) => l.id === 'logo')!.ops[0]!;
    expect(op.op === 'text' && op.text).toBe('Halden Tea Co.');
    expect(op.op === 'text' && op.color).toBe('rgba(255,255,255,1)'); // dark green page → light name
    const point = buildScene({ template: t, brand, format: 'ig-carousel', page: 1, fonts });
    const op2 = point.layers.find((l) => l.id === 'logo')!.ops[0]!;
    expect(op2.op === 'text' && op2.color).toBe('rgba(27,36,33,1)');
  });
  it('uses the uploaded logo with alignment', () => {
    const withLogo: BrandKit = { ...brand, logo: { src: 'data:logo', width: 400, height: 100 } };
    for (const [id, align] of [
      ['og-card', 'right'],
      ['quote-card', 'center'],
      ['product-post', 'left'],
    ] as const) {
      const s = buildScene({ template: getSampleTemplate(id), brand: withLogo, format: 'og-image', fonts });
      const logo = s.layers.find((l) => l.id === 'logo')!;
      const op = logo.ops[0]!;
      expect(op.op).toBe('image');
      if (op.op !== 'image') continue;
      expect(op.w / op.h).toBeCloseTo(4, 2);
      if (align === 'right') expect(op.x + op.w).toBeCloseTo(logo.bounds.x + logo.bounds.w, 1);
      if (align === 'left') expect(op.x).toBeCloseTo(logo.bounds.x, 1);
    }
    expect(imageSources(getSampleTemplate('product-post'), withLogo)).toEqual([
      'asset:product-cutout',
      'data:logo',
    ]);
    expect(imageSources(getSampleTemplate('quote-card'), brand)).toEqual([]);
  });
  it('rejects missing pages and unloaded fonts', () => {
    const t = getSampleTemplate('quote-card');
    expect(() => buildScene({ template: t, brand, format: 'ig-post', page: 3, fonts })).toThrow(/no page 3/);
    expect(() => buildScene({ template: t, brand, format: 'ig-post', fonts: new Map() })).toThrow(
      /not loaded/,
    );
    expect(buildScene({ template: t, brand, format: getFormat('ig-post'), fonts }).width).toBe(1080);
  });
  it('builds gradients across the box at an angle', () => {
    const p = paintFor(
      {
        kind: 'linear',
        angle: 90,
        stops: [
          { at: 0, color: '#000000' },
          { at: 1, color: 'brand.primary' },
        ],
      },
      brand,
      { x: 0, y: 0, w: 100, h: 200 },
    );
    expect(p).toMatchObject({ x0: 50, y0: 0, x1: 50, y1: 200 });
    expect(paintFor('brand.accent/0.5', brand, { x: 0, y: 0, w: 1, h: 1 })).toBe('rgba(229,115,74,0.5)');
  });
});

describe('animation', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 };
  const canvas = { width: 300, height: 250 };
  it('eases', () => {
    expect(ease(-1)).toBe(0);
    expect(ease(2, 'linear')).toBe(1);
    expect(ease(0.5, 'linear')).toBe(0.5);
    expect(ease(0.25, 'in-out')).toBeCloseTo(0.0625);
    expect(ease(0.75, 'in-out')).toBeCloseTo(0.9375);
  });
  it('static exports ignore animation', () => {
    expect(animate({ enter: 'fade', delay: 1, duration: 1 }, undefined, box, canvas)).toEqual({ alpha: 1 });
    expect(animate(undefined, 0, box, canvas)).toEqual({ alpha: 1 });
  });
  it('each entrance starts hidden and ends at rest', () => {
    for (const enter of ['fade', 'slide-up', 'slide-left', 'scale'] as const) {
      const a = { enter, delay: 0.5, duration: 1 };
      expect(animate(a, 0, box, canvas).alpha).toBe(0);
      const end = animate(a, 2, box, canvas);
      expect(end.alpha).toBe(1);
      if (end.transform) expect(end.transform).toMatchObject({ tx: 0, ty: 0, scale: 1 });
    }
  });
  it('scenes at time t carry layer transforms', () => {
    const t = getSampleTemplate('promo-banner');
    const s = buildScene({
      template: t,
      brand: SAMPLE_BRANDS.kite!,
      format: 'iab-300x250',
      fonts,
      imageSize,
      time: 0.5,
    });
    const headline = s.layers.find((l) => l.id === 'headline')!;
    expect(headline.alpha).toBeGreaterThan(0);
    expect(headline.alpha).toBeLessThan(1);
    expect(headline.transform!.ty).toBeGreaterThan(0);
  });
});
