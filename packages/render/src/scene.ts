/** A flat, serialisable display list. Painting it is the only environment-specific step. */
export interface LinearPaint {
  kind: 'linear';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  stops: Array<{ at: number; color: string }>;
}

export type PaintStyle = string | LinearPaint;

export interface Transform {
  tx: number;
  ty: number;
  scale: number;
  /** Scale origin. */
  ox: number;
  oy: number;
}

export type Op =
  | { op: 'rect'; x: number; y: number; w: number; h: number; r: number; fill: PaintStyle }
  | { op: 'ellipse'; x: number; y: number; w: number; h: number; fill: PaintStyle }
  | {
      op: 'text';
      x: number;
      y: number;
      text: string;
      font: string;
      color: string;
      letterSpacing: number;
    }
  | {
      op: 'image';
      src: string;
      sx: number;
      sy: number;
      sw: number;
      sh: number;
      x: number;
      y: number;
      w: number;
      h: number;
      r: number;
    };

export interface LayerNode {
  id: string;
  alpha: number;
  transform?: Transform;
  ops: Op[];
  /** Diagnostics for the editor: text that had to be cut. */
  truncated?: boolean;
  /** The requested text colour did not read on its backdrop and was swapped for a palette colour. */
  contrastAdjusted?: boolean;
  /** Layer box in canvas px, for selection outlines. */
  bounds: { x: number; y: number; w: number; h: number };
}

export interface Scene {
  width: number;
  height: number;
  background: Op;
  layers: LayerNode[];
  safe: { x: number; y: number; w: number; h: number };
}
