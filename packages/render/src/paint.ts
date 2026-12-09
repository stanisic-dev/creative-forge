import type { LayerNode, Op, PaintStyle, Scene } from './scene.ts';

/** The subset of CanvasRenderingContext2D the painter uses (also satisfied by OffscreenCanvas). */
export type Ctx2D = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'closePath'
  | 'fill'
  | 'clip'
  | 'rect'
  | 'ellipse'
  | 'moveTo'
  | 'arcTo'
  | 'fillText'
  | 'drawImage'
  | 'translate'
  | 'scale'
  | 'createLinearGradient'
  | 'clearRect'
> & {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  font: string;
  textBaseline: CanvasTextBaseline;
  textAlign: CanvasTextAlign;
  fontKerning?: CanvasFontKerning;
  letterSpacing?: string;
  textRendering?: CanvasTextRendering;
  imageSmoothingQuality?: ImageSmoothingQuality;
};

export type ImageLookup = (src: string) => CanvasImageSource | undefined;

function style(ctx: Ctx2D, p: PaintStyle): string | CanvasGradient {
  if (typeof p === 'string') return p;
  const g = ctx.createLinearGradient(p.x0, p.y0, p.x1, p.y1);
  for (const s of p.stops) g.addColorStop(s.at, s.color);
  return g;
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rr === 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawOp(ctx: Ctx2D, op: Op, images: ImageLookup): void {
  switch (op.op) {
    case 'rect':
      ctx.fillStyle = style(ctx, op.fill);
      roundRect(ctx, op.x, op.y, op.w, op.h, op.r);
      ctx.fill();
      return;
    case 'ellipse':
      ctx.fillStyle = style(ctx, op.fill);
      ctx.beginPath();
      ctx.ellipse(op.x + op.w / 2, op.y + op.h / 2, op.w / 2, op.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      return;
    case 'text':
      ctx.font = op.font;
      ctx.fillStyle = op.color;
      ctx.letterSpacing = `${op.letterSpacing}px`;
      ctx.fillText(op.text, op.x, op.y);
      return;
    case 'image': {
      const img = images(op.src);
      if (!img) return;
      if (op.r > 0) {
        ctx.save();
        roundRect(ctx, op.x, op.y, op.w, op.h, op.r);
        ctx.clip();
        ctx.drawImage(img, op.sx, op.sy, op.sw, op.sh, op.x, op.y, op.w, op.h);
        ctx.restore();
      } else ctx.drawImage(img, op.sx, op.sy, op.sw, op.sh, op.x, op.y, op.w, op.h);
      return;
    }
  }
}

function drawLayer(ctx: Ctx2D, node: LayerNode, images: ImageLookup): void {
  if (node.alpha <= 0 || node.ops.length === 0) return;
  ctx.save();
  ctx.globalAlpha = node.alpha;
  const t = node.transform;
  if (t) {
    ctx.translate(t.tx + t.ox, t.ty + t.oy);
    ctx.scale(t.scale, t.scale);
    ctx.translate(-t.ox, -t.oy);
  }
  for (const op of node.ops) drawOp(ctx, op, images);
  ctx.restore();
}

/** Paints a scene. `scale` lets previews draw a 1080 px scene into a smaller canvas. */
export function paintScene(ctx: Ctx2D, scene: Scene, images: ImageLookup, scale = 1): void {
  ctx.save();
  ctx.clearRect(0, 0, scene.width * scale, scene.height * scale);
  if (scale !== 1) {
    ctx.scale(scale, scale);
    // Small previews: unhinted glyphs keep letter spacing even. Full-size exports keep the default.
    ctx.textRendering = 'geometricPrecision';
  }
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fontKerning = 'none';
  ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = 1;
  drawOp(ctx, scene.background, images);
  for (const node of scene.layers) drawLayer(ctx, node, images);
  ctx.restore();
}
