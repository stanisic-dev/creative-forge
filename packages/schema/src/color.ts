import type { BrandKit, Color, PaletteSlot } from './types.ts';

export const PALETTE_SLOTS: readonly PaletteSlot[] = [
  'primary',
  'secondary',
  'accent',
  'background',
  'surface',
  'text',
  'muted',
];

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SLOT = /^brand\.([a-z]+)(?:\/(0(?:\.\d+)?|1(?:\.0+)?))?$/;

export function isColor(value: string): boolean {
  if (HEX.test(value)) return true;
  const m = SLOT.exec(value);
  return !!m && (PALETTE_SLOTS as readonly string[]).includes(m[1] as string);
}

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseHex(hex: string): Rgba {
  if (!HEX.test(hex)) throw new Error(`not a hex colour: ${hex}`);
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return { r: n(1), g: n(3), b: n(5), a: hex.length === 9 ? n(7) / 255 : 1 };
}

/** Resolves a colour (hex or brand slot with optional alpha) to an `rgba()` string. */
export function resolveColor(value: Color, brand: BrandKit): string {
  let hex = value;
  let alpha = 1;
  const m = SLOT.exec(value);
  if (m) {
    hex = brand.palette[m[1] as PaletteSlot];
    if (m[2] !== undefined) alpha = Number(m[2]);
  }
  const c = parseHex(hex);
  const a = Math.round(c.a * alpha * 1000) / 1000;
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

/** WCAG relative luminance contrast ratio between two hex colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const { r, g, b: bl } = parseHex(hex);
    const ch = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(bl);
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
