/**
 * Golden images: render fixed cases in headless Chromium and compare with the PNGs in test/golden.
 * UPDATE_GOLDEN=1 rewrites them. Tolerance covers anti-aliasing differences between Chromium builds.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { SAMPLE_BRANDS, getSampleTemplate } from '@creative-forge/schema';
import { ServerRenderer } from '../src/node/index.ts';

const dir = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const ASSETS = {
  'asset:product-cutout': dir('../../../apps/studio/public/samples/product-cutout.png'),
  'asset:product': dir('../../../apps/studio/public/samples/product.png'),
};
/** Max share of differing pixels. */
const TOLERANCE = 0.002;

const CASES = [
  ['launch-carousel', 'halden', 'ig-carousel', 0],
  ['launch-carousel', 'halden', 'ig-carousel', 3],
  ['product-post', 'kite', 'ig-story', 0],
  ['quote-card', 'marlow', 'li-post', 0],
  ['promo-banner', 'halden', 'iab-728x90', 0],
  ['promo-banner', 'kite', 'iab-160x600', 0],
  ['yt-thumbnail', 'halden', 'yt-thumb', 0],
  ['og-card', 'marlow', 'og-image', 0],
  ['sale-event', 'kite', 'iab-300x250', 0],
  ['event-story', 'halden', 'ig-story', 0],
] as const;

let r: ServerRenderer;
beforeAll(async () => {
  r = await ServerRenderer.launch({ assets: ASSETS });
});
afterAll(async () => {
  await r?.close();
});

describe('golden images', () => {
  it.each(CASES)('%s / %s / %s page %i', async (id, brand, format, page) => {
    const { bytes, truncated } = await r.render({
      template: getSampleTemplate(id),
      brand: SAMPLE_BRANDS[brand]!,
      format,
      page,
    });
    expect(truncated).toEqual([]);
    const name = `${id}-${brand}-${format}-p${page}.png`;
    const file = dir(`golden/${name}`);
    if (process.env.UPDATE_GOLDEN || !existsSync(file)) {
      writeFileSync(file, bytes);
      return;
    }
    const want = PNG.sync.read(readFileSync(file));
    const got = PNG.sync.read(bytes);
    expect([got.width, got.height]).toEqual([want.width, want.height]);
    const diff = new PNG({ width: want.width, height: want.height });
    const bad = pixelmatch(want.data, got.data, diff.data, want.width, want.height, { threshold: 0.1 });
    if (bad / (want.width * want.height) > TOLERANCE) {
      mkdirSync(dir('out'), { recursive: true });
      writeFileSync(dir(`out/${name}`), bytes);
      writeFileSync(dir(`out/diff-${name}`), PNG.sync.write(diff));
    }
    expect(bad / (want.width * want.height)).toBeLessThanOrEqual(TOLERANCE);
  });

  it('is byte-stable across repeated renders', async () => {
    const job = {
      template: getSampleTemplate('product-post'),
      brand: SAMPLE_BRANDS.halden!,
      format: 'og-image',
    };
    const a = await r.render(job);
    const b = await r.render(job);
    expect(Buffer.compare(a.bytes, b.bytes)).toBe(0);
  });

  it('exports JPEG and WebP', async () => {
    const job = { template: getSampleTemplate('og-card'), brand: SAMPLE_BRANDS.halden!, format: 'og-image' };
    const jpg = await r.render(job, 'jpeg');
    const webp = await r.render(job, 'webp');
    expect([...jpg.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(webp.bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
  });

  it('writes a multi-page PDF for the LinkedIn carousel', async () => {
    const pdf = await r.renderPdf({
      template: getSampleTemplate('launch-carousel'),
      brand: SAMPLE_BRANDS.halden!,
      format: 'li-carousel',
    });
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 4');
  });

  it('encodes an animated banner with ffmpeg', async () => {
    mkdirSync(dir('out'), { recursive: true });
    const out = dir('out/promo.mp4');
    const frames = await r.renderVideo(
      { template: getSampleTemplate('promo-banner'), brand: SAMPLE_BRANDS.halden!, format: 'iab-300x250' },
      'mp4',
      out,
      10,
    );
    expect(frames).toBe(50);
    const head = readFileSync(out).subarray(4, 8).toString('latin1');
    expect(head).toBe('ftyp');
  });
});
