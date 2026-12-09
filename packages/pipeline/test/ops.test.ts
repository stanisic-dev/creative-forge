import { describe, expect, it } from 'vitest';
import {
  decodePng,
  encodePng,
  generateBackground,
  hashString,
  prng,
  removeBackground,
  upscale,
} from '../src/index.ts';
import { deflateSync } from 'node:zlib';
import { productShot } from './helpers.ts';

describe('png codec', () => {
  it('round-trips RGBA', () => {
    const img = productShot();
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(40);
    expect(Buffer.from(back.data).equals(Buffer.from(img.data))).toBe(true);
  });
  it('decodes every filter type and RGB input', () => {
    // 3x2 RGB image, rows with filters 1..4 by hand: build raw scanlines and let decode unfilter them.
    const w = 3;
    const rows = [
      [1, 10, 20, 30, 1, 1, 1, 2, 2, 2],
      [2, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    ];
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(2, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const chunk = (t: string, d: Buffer) => {
      const b = Buffer.alloc(12 + d.length);
      b.writeUInt32BE(d.length);
      b.write(t, 4, 'latin1');
      d.copy(b, 8);
      return b;
    };
    const file = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(Buffer.from(rows.flat()))),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    const img = decodePng(file);
    expect(Array.from(img.data.slice(0, 12))).toEqual([10, 20, 30, 255, 11, 21, 31, 255, 13, 23, 33, 255]);
    expect(Array.from(img.data.slice(12, 16))).toEqual([11, 21, 31, 255]);
    for (const f of [3, 4]) {
      const raw = Buffer.from([0, 5, 5, 5, 5, 5, 5, 5, 5, 5, f, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const bytes = Buffer.concat([
        file.subarray(0, 8 + 25),
        chunk('IDAT', deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
      ]);
      const d = decodePng(bytes);
      expect(d.data[12]).toBe(f === 3 ? 2 : 5);
    }
  });
  it('rejects unsupported files', () => {
    expect(() => decodePng(new Uint8Array(10))).toThrow(/not a PNG/);
    const img = encodePng(productShot());
    const bad = Buffer.from(img);
    bad[24] = 16; // bit depth
    expect(() => decodePng(bad)).toThrow(/8-bit/);
  });
});

describe('mock image operations', () => {
  it('removes a flat backdrop and keeps the subject', () => {
    const out = removeBackground(productShot());
    const alpha = (x: number, y: number) => out.data[(y * 40 + x) * 4 + 3];
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(39, 29)).toBe(0);
    expect(alpha(20, 16)).toBe(255);
    expect(alpha(12, 16)).toBeGreaterThan(0);
    expect(alpha(12, 16)).toBeLessThan(255); // feathered edge
  });
  it('generates a deterministic backdrop per prompt and seed', () => {
    const a = generateBackground('warm studio', 32, 16, ['#f7f1e6', '#e5734a']);
    const b = generateBackground('warm studio', 32, 16, ['#f7f1e6', '#e5734a']);
    const c = generateBackground('cold studio', 32, 16, ['#f7f1e6', '#e5734a']);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
    expect(Buffer.from(a.data).equals(Buffer.from(c.data))).toBe(false);
    expect(generateBackground('x', 4, 4, []).data[3]).toBe(255);
  });
  it('upscales by 2 and 4 keeping flat colours exact', () => {
    const img = productShot();
    const x2 = upscale(img, 2);
    expect([x2.width, x2.height]).toEqual([80, 60]);
    expect(Array.from(x2.data.slice(0, 4))).toEqual([230, 225, 214, 255]);
    expect(upscale(img, 4).width).toBe(160);
  });
  it('prng and hash are stable', () => {
    const r = prng(42);
    expect([r(), r()]).toEqual([
      prng(42)(),
      (() => {
        const q = prng(42);
        q();
        return q();
      })(),
    ]);
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hashString('abc')).not.toBe(hashString('abd'));
  });
});
