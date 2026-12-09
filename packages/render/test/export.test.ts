import { describe, expect, it } from 'vitest';
import { SAMPLE_BRANDS, getSampleTemplate } from '@creative-forge/schema';
import {
  buildScene,
  crc32,
  ffmpegArgs,
  framePlan,
  paintScene,
  unzip,
  writePdf,
  zip,
  type Ctx2D,
} from '../src/index.ts';
import { loadFonts } from './helpers.ts';

const enc = new TextEncoder();
const dec = new TextDecoder('latin1');

describe('crc32 and zip', () => {
  it('matches the standard check value', () => {
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
  it('round-trips entries and is byte-stable', () => {
    const entries = [
      { name: 'a/one.png', data: enc.encode('one') },
      { name: 'b/twö.txt', data: new Uint8Array([0, 1, 2, 255]) },
    ];
    const bytes = zip(entries);
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    expect(unzip(bytes)).toEqual(entries);
    expect(zip(entries)).toEqual(bytes);
  });
  it('rejects duplicates and garbage', () => {
    expect(() =>
      zip([
        { name: 'x', data: new Uint8Array() },
        { name: 'x', data: new Uint8Array() },
      ]),
    ).toThrow(/duplicate/);
    expect(() => unzip(new Uint8Array(30))).toThrow(/not a zip/);
    const bad = zip([{ name: 'x', data: new Uint8Array(1) }]);
    const v = new DataView(bad.buffer);
    v.setUint32(bad.length - 22 + 16, 0, true); // central directory now points at the local header
    expect(() => unzip(bad)).toThrow(/corrupt/);
  });
});

describe('pdf', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  it('writes one page per image with a valid xref table', () => {
    const bytes = writePdf(
      [
        { jpeg, width: 1080, height: 1350 },
        { jpeg, width: 1080, height: 1350 },
      ],
      { title: 'Launch (v2) — ünicode' },
    );
    const text = dec.decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2');
    expect(text.match(/\/Type \/Page /g)).toHaveLength(2);
    expect(text).toContain('/MediaBox [0 0 810 1012.5]');
    expect(text).toContain('/Title (Launch \\(v2\\) ? ?nicode)');
    const startxref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe('xref');
    // every xref entry points at "N 0 obj"
    const rows = text
      .slice(startxref)
      .split('\n')
      .slice(3, 3 + 9);
    rows.forEach((row, i) => {
      const off = Number(row.slice(0, 10));
      expect(text.slice(off, off + 10)).toMatch(new RegExp(`^${i + 1} 0 obj`));
    });
    expect(writePdf([{ jpeg, width: 10, height: 10 }])).toEqual(writePdf([{ jpeg, width: 10, height: 10 }]));
  });
  it('needs pages', () => expect(() => writePdf([])).toThrow());
});

describe('video planning', () => {
  it('plans frames from the template duration', () => {
    const plan = framePlan(getSampleTemplate('promo-banner'), 24);
    expect(plan.frames).toBe(120);
    expect(plan.times[1]).toBeCloseTo(1 / 24);
    expect(() => framePlan(getSampleTemplate('quote-card'))).toThrow(/not animated/);
    expect(() => framePlan(getSampleTemplate('promo-banner'), 0)).toThrow(/fps/);
  });
  it('builds ffmpeg arguments for both containers', () => {
    expect(ffmpegArgs('mp4', 30, 'o.mp4')).toEqual(expect.arrayContaining(['libx264', 'yuv420p', 'o.mp4']));
    expect(ffmpegArgs('webm', 30, 'o.webm')).toEqual(expect.arrayContaining(['libvpx-vp9', 'o.webm']));
  });
});

describe('painter', () => {
  it('replays the display list onto a context in order', () => {
    const calls: string[] = [];
    const rec = new Proxy(
      {},
      {
        get(_t, key: string) {
          if (key === 'createLinearGradient')
            return () => ({ addColorStop: (at: number, c: string) => calls.push(`stop ${at} ${c}`) });
          return (...args: unknown[]) => calls.push(`${key}(${args.length})`);
        },
        set(_t, key: string, value) {
          calls.push(`${key}=${String(value)}`);
          return true;
        },
      },
    ) as unknown as Ctx2D;
    const scene = buildScene({
      template: getSampleTemplate('promo-banner'),
      brand: SAMPLE_BRANDS.halden!,
      format: 'iab-300x250',
      fonts: loadFonts(),
      imageSize: () => ({ width: 100, height: 100 }),
      time: 1,
    });
    // Rounded image corners exercise the clip path.
    const img = scene.layers.find((l) => l.id === 'image')!.ops[0]!;
    if (img.op === 'image') img.r = 4;
    const drawn: string[] = [];
    paintScene(
      rec,
      scene,
      (src) => {
        drawn.push(src);
        return src === 'asset:product-cutout' ? ({} as CanvasImageSource) : undefined;
      },
      0.5,
    );
    expect(calls).toContain('fontKerning=none');
    expect(calls).toContain('scale(2)');
    expect(calls.some((c) => c.startsWith('stop 0 '))).toBe(true);
    expect(calls).toContain('ellipse(7)');
    expect(calls).toContain('fillText(3)');
    expect(calls).toContain('clip(0)');
    expect(calls).toContain('drawImage(9)');
    expect(calls.filter((c) => c.startsWith('letterSpacing=')).length).toBeGreaterThan(0);
    expect(drawn).toContain('asset:product-cutout');
    // a layer with alpha 0 is skipped entirely
    const early = { ...scene, layers: scene.layers.map((l) => ({ ...l, alpha: 0 })) };
    calls.length = 0;
    paintScene(rec, early, () => undefined);
    expect(calls).not.toContain('fillText(3)');
  });
});
