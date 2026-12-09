import type { LayoutClass } from './formats.ts';

/** Fractions (0–1) of the layer's frame: the safe area by default, or the full canvas. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A colour: `#rrggbb`, `#rrggbbaa`, or a brand palette slot such as `brand.primary`.
 * A slot may carry an alpha suffix: `brand.text/0.6`.
 */
export type Color = string;

export interface Gradient {
  kind: 'linear';
  /** Degrees, 0 = left→right, 90 = top→bottom. */
  angle: number;
  stops: Array<{ at: number; color: Color }>;
}

export type Fill = Color | Gradient;

export type Easing = 'linear' | 'out' | 'in-out';

export interface Anim {
  enter: 'fade' | 'slide-up' | 'slide-left' | 'scale';
  /** Seconds from the start of the clip. */
  delay: number;
  duration: number;
  easing?: Easing;
}

interface LayerBase {
  id: string;
  box: Box;
  frame?: 'safe' | 'canvas';
  opacity?: number;
  anim?: Anim;
  /** Hide the layer when this field is empty (e.g. an optional badge). */
  showIf?: string;
}

export interface ShapeLayer extends LayerBase {
  type: 'shape';
  shape: 'rect' | 'ellipse';
  fill: Fill;
  /** Corner radius as a fraction of the box's short side (0–0.5). */
  radius?: number;
}

export interface TextLayer extends LayerBase {
  type: 'text';
  /** Literal text with `{{field}}` bindings. */
  text: string;
  font: 'heading' | 'body';
  weight?: 400 | 700;
  /** Font size range in units of 1/100 of the canvas short side. Auto-fit picks the largest that fits. */
  size: { max: number; min: number };
  lineHeight?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  color: Color;
  maxLines?: number;
  transform?: 'uppercase';
  /** Extra tracking in em. */
  letterSpacing?: number;
  /** Draws a pill behind the text (call-to-action buttons). */
  pill?: { fill: Fill; padX: number; padY: number };
}

export interface ImageLayer extends LayerBase {
  type: 'image';
  /** `{{field}}` binding to an image field, or an asset id. */
  src: string;
  fit: 'cover' | 'contain';
  radius?: number;
}

export interface LogoLayer extends LayerBase {
  type: 'logo';
  align?: 'left' | 'center' | 'right';
  /** Colour of the name-only logo. Default: whichever palette colour reads best on what is underneath. */
  color?: Color;
}

export type Layer = ShapeLayer | TextLayer | ImageLayer | LogoLayer;
export type LayerType = Layer['type'];

/** Per-layout-class tweaks keyed by layer id. */
export type LayerOverride = Partial<Omit<ShapeLayer, 'type' | 'id'>> &
  Partial<Omit<TextLayer, 'type' | 'id'>> &
  Partial<Omit<ImageLayer, 'type' | 'id'>> & { hidden?: boolean };

export interface Page {
  id: string;
  name?: string;
  background: Fill;
  layers: Layer[];
  overrides?: Partial<Record<LayoutClass, Record<string, LayerOverride>>>;
}

export interface Field {
  key: string;
  label: string;
  type: 'text' | 'longtext' | 'image';
  default: string;
  maxLength?: number;
}

export interface Template {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  formats: string[];
  fields: Field[];
  pages: Page[];
  /** Clip length in seconds for animated exports. */
  duration?: number;
}

export type FontFamily = 'noto-sans' | 'noto-serif' | 'quicksand';

export interface BrandKit {
  name: string;
  palette: {
    primary: string;
    secondary: string;
    accent: string;
    background: string;
    surface: string;
    text: string;
    muted: string;
  };
  fonts: { heading: FontFamily; body: FontFamily };
  /** Data URL or URL of the logo. Absent = the brand name is set in the heading font. */
  logo?: { src: string; width: number; height: number };
}

export type PaletteSlot = keyof BrandKit['palette'];
export type DataRow = Record<string, string>;
