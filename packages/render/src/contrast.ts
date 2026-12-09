import type { Rgba } from '@creative-forge/schema';
import type { Op, PaintStyle } from './scene.ts';

/**
 * Brand-safe contrast: the layout keeps a list of the solid shapes painted so far and,
 * before placing text, samples the colour underneath. Text that would fall below the WCAG
 * large-text ratio is switched to the readable palette colour (ADR 0002).
 */
export function parseRgba(s: string): Rgba {
  const m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(s);
  if (!m) throw new Error(`not an rgba() colour: ${s}`);
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: Number(m[4]) };
}

const lum = (c: Rgba) => {
  const ch = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
};

export function ratio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (top: Rgba, under: Rgba): Rgba => ({
  r: top.r * top.a + under.r * (1 - top.a),
  g: top.g * top.a + under.g * (1 - top.a),
  b: top.b * top.a + under.b * (1 - top.a),
  a: 1,
});

function paintAt(p: PaintStyle, x: number, y: number): Rgba {
  if (typeof p === 'string') return parseRgba(p);
  const dx = p.x1 - p.x0;
  const dy = p.y1 - p.y0;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.min(1, Math.max(0, ((x - p.x0) * dx + (y - p.y0) * dy) / len2));
  const stops = p.stops;
  let i = 0;
  while (i < stops.length - 2 && t > (stops[i + 1] as { at: number }).at) i++;
  const a = stops[i] as { at: number; color: string };
  const b = (stops[i + 1] ?? a) as { at: number; color: string };
  const k = b.at === a.at ? 0 : Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at)));
  const ca = parseRgba(a.color);
  const cb = parseRgba(b.color);
  return {
    r: ca.r + (cb.r - ca.r) * k,
    g: ca.g + (cb.g - ca.g) * k,
    b: ca.b + (cb.b - ca.b) * k,
    a: ca.a + (cb.a - ca.a) * k,
  };
}

type Surface = Extract<Op, { op: 'rect' } | { op: 'ellipse' }>;

export class Backdrop {
  private readonly surfaces: Surface[] = [];

  push(op: Op, alpha = 1): void {
    if ((op.op === 'rect' || op.op === 'ellipse') && alpha >= 0.6) this.surfaces.push(op);
  }

  /** Opaque colour visible at a point (images are ignored: they are not part of the brand palette). */
  at(x: number, y: number): Rgba {
    let colour: Rgba = { r: 255, g: 255, b: 255, a: 1 };
    for (const s of this.surfaces) {
      const inside =
        s.op === 'rect'
          ? x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h
          : ((x - s.x - s.w / 2) / (s.w / 2)) ** 2 + ((y - s.y - s.h / 2) / (s.h / 2)) ** 2 <= 1;
      if (inside) colour = mix(paintAt(s.fill, x, y), colour);
    }
    return colour;
  }

  /** Lowest contrast of `color` against the samples. */
  worst(color: string, points: Array<[number, number]>): number {
    const c = parseRgba(color);
    return Math.min(...points.map(([x, y]) => ratio({ ...c, a: 1 }, this.at(x, y))));
  }

  /** Keeps `color` when it reads, otherwise the candidate with the best worst-case contrast. */
  pick(color: string, candidates: string[], points: Array<[number, number]>, min: number): string {
    if (points.length === 0 || this.worst(color, points) >= min) return color;
    let best = color;
    let bestScore = this.worst(color, points);
    for (const c of candidates) {
      const s = this.worst(c, points);
      if (s > bestScore + 0.01) {
        best = c;
        bestScore = s;
      }
    }
    return best;
  }
}
