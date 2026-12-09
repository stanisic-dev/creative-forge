import type { FontFamily } from '@creative-forge/schema';
import type { FontMetrics } from './ttf.ts';

export interface FontFaceDef {
  /** Unique key, also the file stem in fonts/. */
  key: string;
  family: FontFamily;
  /** CSS family name registered with FontFace; prefixed so it can never collide with a system font. */
  css: string;
  weight: 400 | 700;
  file: string;
}

/** Bundled faces (OFL, Latin subset, layout features stripped so there is no kerning or ligature step). */
export const FONT_FACES: readonly FontFaceDef[] = [
  {
    key: 'noto-sans-400',
    family: 'noto-sans',
    css: 'cf-noto-sans',
    weight: 400,
    file: 'NotoSans-Regular.ttf',
  },
  { key: 'noto-sans-700', family: 'noto-sans', css: 'cf-noto-sans', weight: 700, file: 'NotoSans-Bold.ttf' },
  {
    key: 'noto-serif-700',
    family: 'noto-serif',
    css: 'cf-noto-serif',
    weight: 700,
    file: 'NotoSerif-Bold.ttf',
  },
  { key: 'quicksand-700', family: 'quicksand', css: 'cf-quicksand', weight: 700, file: 'Quicksand-Bold.ttf' },
];

export const FONT_LABELS: Record<FontFamily, string> = {
  'noto-sans': 'Noto Sans',
  'noto-serif': 'Noto Serif',
  quicksand: 'Quicksand',
};

/** Picks the closest bundled weight (some families only ship bold). */
export function resolveFace(family: FontFamily, weight: 400 | 700): FontFaceDef {
  const faces = FONT_FACES.filter((f) => f.family === family);
  const exact = faces.find((f) => f.weight === weight);
  const face = exact ?? faces[0];
  if (!face) throw new Error(`no bundled face for ${family}`);
  return face;
}

export type FontSet = ReadonlyMap<string, FontMetrics>;

export function cssFont(face: FontFaceDef, px: number): string {
  return `${face.weight} ${round(px)}px ${face.css}`;
}

export const round = (v: number, d = 3): number => {
  const k = 10 ** d;
  return Math.round(v * k) / k;
};
