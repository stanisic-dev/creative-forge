/**
 * Minimal TrueType reader: just enough to measure text the way a canvas draws it
 * with kerning and ligatures off. Reads head, hhea, hmtx and cmap (formats 4 and 12).
 */
export interface FontMetrics {
  unitsPerEm: number;
  /** Ascender and descender in em (descender is positive, below the baseline). */
  ascent: number;
  descent: number;
  /** Advance width in em; falls back to the .notdef advance. */
  advance(codePoint: number): number;
  has(codePoint: number): boolean;
}

export function parseTtf(buffer: ArrayBuffer | Uint8Array): FontMetrics {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = view.getUint32(0);
  if (tag !== 0x00010000 && tag !== 0x74727565) throw new Error('not a TrueType font');
  const numTables = view.getUint16(4);
  const tables = new Map<string, number>();
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const name = String.fromCharCode(
      view.getUint8(rec),
      view.getUint8(rec + 1),
      view.getUint8(rec + 2),
      view.getUint8(rec + 3),
    );
    tables.set(name, view.getUint32(rec + 8));
  }
  const need = (name: string): number => {
    const off = tables.get(name);
    if (off === undefined) throw new Error(`font has no ${name} table`);
    return off;
  };

  const head = need('head');
  const unitsPerEm = view.getUint16(head + 18);
  const hhea = need('hhea');
  const ascender = view.getInt16(hhea + 4);
  const descender = view.getInt16(hhea + 6);
  const numberOfHMetrics = view.getUint16(hhea + 34);
  const hmtx = need('hmtx');
  const advanceOf = (glyph: number): number => {
    const i = Math.min(glyph, numberOfHMetrics - 1);
    return view.getUint16(hmtx + i * 4);
  };

  const cmapOff = need('cmap');
  const glyphMap = new Map<number, number>();
  const nSub = view.getUint16(cmapOff + 2);
  let best = -1;
  let bestFormat = 0;
  for (let i = 0; i < nSub; i++) {
    const rec = cmapOff + 4 + i * 8;
    const platform = view.getUint16(rec);
    const encoding = view.getUint16(rec + 2);
    const off = cmapOff + view.getUint32(rec + 4);
    const format = view.getUint16(off);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode) continue;
    if (format === 12 || (format === 4 && bestFormat !== 12)) {
      best = off;
      bestFormat = format;
    }
  }
  if (best < 0) throw new Error('font has no Unicode cmap');
  if (bestFormat === 4) {
    const segX2 = view.getUint16(best + 6);
    const ends = best + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      const end = view.getUint16(ends + s * 2);
      const start = view.getUint16(starts + s * 2);
      const delta = view.getInt16(deltas + s * 2);
      const rangeOff = view.getUint16(ranges + s * 2);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let g: number;
        if (rangeOff === 0) g = (c + delta) & 0xffff;
        else {
          const at = ranges + s * 2 + rangeOff + (c - start) * 2;
          g = view.getUint16(at);
          if (g !== 0) g = (g + delta) & 0xffff;
        }
        if (g !== 0) glyphMap.set(c, g);
      }
    }
  } else {
    const nGroups = view.getUint32(best + 12);
    for (let i = 0; i < nGroups; i++) {
      const rec = best + 16 + i * 12;
      const start = view.getUint32(rec);
      const end = view.getUint32(rec + 4);
      const g0 = view.getUint32(rec + 8);
      for (let c = start; c <= end; c++) glyphMap.set(c, g0 + (c - start));
    }
  }

  const cache = new Map<number, number>();
  return {
    unitsPerEm,
    ascent: ascender / unitsPerEm,
    descent: -descender / unitsPerEm,
    has: (cp) => glyphMap.has(cp),
    advance(cp) {
      let v = cache.get(cp);
      if (v === undefined) {
        v = advanceOf(glyphMap.get(cp) ?? 0) / unitsPerEm;
        cache.set(cp, v);
      }
      return v;
    },
  };
}
