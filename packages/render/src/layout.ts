import {
  bind,
  getFormat,
  layoutClass,
  resolveColor,
  withDefaults,
  type BrandKit,
  type DataRow,
  type Fill,
  type Format,
  type Layer,
  type Page,
  type Template,
  type TextLayer,
} from '@creative-forge/schema';
import { animate } from './anim.ts';
import { Backdrop } from './contrast.ts';
import { cssFont, resolveFace, round, type FontSet } from './fonts.ts';
import type { LayerNode, Op, PaintStyle, Scene } from './scene.ts';
import { fitText, type FitResult } from './text.ts';

export interface ImageInfo {
  width: number;
  height: number;
}

export interface BuildOptions {
  template: Template;
  brand: BrandKit;
  data?: DataRow;
  format: string | Format;
  page?: number;
  /** Seconds into the clip; omit for a static export (all layers in their final state). */
  time?: number;
  fonts: FontSet;
  /** Natural size of an image source; images without a known size are skipped. */
  imageSize?: (src: string) => ImageInfo | undefined;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const r3 = (v: number) => round(v, 3);

export function paintFor(fill: Fill, brand: BrandKit, box: Rect): PaintStyle {
  if (typeof fill === 'string') return resolveColor(fill, brand);
  const a = (fill.angle * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const half = (Math.abs(box.w * cos) + Math.abs(box.h * sin)) / 2;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return {
    kind: 'linear',
    x0: r3(cx - cos * half),
    y0: r3(cy - sin * half),
    x1: r3(cx + cos * half),
    y1: r3(cy + sin * half),
    stops: fill.stops.map((s) => ({ at: s.at, color: resolveColor(s.color, brand) })),
  };
}

/** The page with layout-class overrides merged in and hidden layers removed. */
export function resolvePage(page: Page, width: number, height: number): Layer[] {
  const overrides = page.overrides?.[layoutClass(width, height)] ?? {};
  const out: Layer[] = [];
  for (const layer of page.layers) {
    const ov = overrides[layer.id];
    if (!ov) {
      out.push(layer);
      continue;
    }
    if (ov.hidden) continue;
    const { hidden: _hidden, ...rest } = ov;
    out.push({ ...layer, ...rest } as Layer);
  }
  return out;
}

function frameRect(format: Format, frame: 'safe' | 'canvas' | undefined): Rect {
  if (frame === 'canvas') return { x: 0, y: 0, w: format.width, h: format.height };
  const s = format.safe;
  return { x: s.left, y: s.top, w: format.width - s.left - s.right, h: format.height - s.top - s.bottom };
}

function boxPx(layer: Layer, format: Format): Rect {
  const f = frameRect(format, layer.frame);
  return {
    x: f.x + layer.box.x * f.w,
    y: f.y + layer.box.y * f.h,
    w: layer.box.w * f.w,
    h: layer.box.h * f.h,
  };
}

interface TextPlan {
  fit: FitResult;
  ops: Op[];
  adjusted: boolean;
}

function layoutText(
  layer: TextLayer,
  content: string,
  box: Rect,
  short: number,
  brand: BrandKit,
  fonts: FontSet,
  backdrop: Backdrop,
): TextPlan {
  const family = layer.font === 'heading' ? brand.fonts.heading : brand.fonts.body;
  const face = resolveFace(family, layer.weight ?? (layer.font === 'heading' ? 700 : 400));
  const metrics = fonts.get(face.key);
  if (!metrics) throw new Error(`font ${face.key} is not loaded`);
  const text = layer.transform === 'uppercase' ? content.toUpperCase() : content;
  const unit = short / 100;
  const ls = layer.letterSpacing ?? 0;
  const lh = layer.lineHeight ?? 1.2;
  const pill = layer.pill;
  const fit = fitText({
    text,
    metrics,
    maxWidth: box.w,
    maxHeight: box.h,
    maxPx: layer.size.max * unit,
    minPx: Math.max(6, layer.size.min * unit),
    lineHeight: lh,
    maxLines: layer.maxLines ?? 99,
    letterSpacing: ls,
    padX: pill?.padX ?? 0,
    padY: pill?.padY ?? 0,
  });
  const px = fit.px;
  const blockW = Math.max(0, ...fit.lines.map((l) => l.width));
  const blockH = fit.lines.length * fit.lineBox;
  const align = layer.align ?? 'left';
  const valign = layer.valign ?? 'top';
  const ops: Op[] = [];
  // Content area: the pill when there is one, otherwise the box.
  let area: Rect = box;
  if (pill && fit.lines.length > 0) {
    const pw = blockW + 2 * pill.padX * px;
    const ph = blockH + 2 * pill.padY * px;
    const x = align === 'left' ? box.x : align === 'right' ? box.x + box.w - pw : box.x + (box.w - pw) / 2;
    const y = valign === 'top' ? box.y : valign === 'bottom' ? box.y + box.h - ph : box.y + (box.h - ph) / 2;
    const rect = { x: r3(x), y: r3(y), w: r3(pw), h: r3(ph) };
    const pillOp: Op = {
      op: 'rect',
      ...rect,
      r: r3(Math.min(pw, ph) / 2),
      fill: paintFor(pill.fill, brand, rect),
    };
    ops.push(pillOp);
    backdrop.push(pillOp);
    area = { x: x + pill.padX * px, y: y + pill.padY * px, w: blockW, h: blockH };
  }
  const top =
    valign === 'top' || area !== box
      ? area.y
      : valign === 'bottom'
        ? area.y + area.h - blockH
        : area.y + (area.h - blockH) / 2;
  const baselineIn = (fit.lineBox - (metrics.ascent + metrics.descent) * px) / 2 + metrics.ascent * px;
  const font = cssFont(face, px);
  // Sample under the middle and both ends of every line.
  const points: Array<[number, number]> = [];
  fit.lines.forEach((line, i) => {
    if (!line.text) return;
    const lineAlign = pill ? 'center' : align;
    const x0 =
      lineAlign === 'left'
        ? area.x
        : lineAlign === 'right'
          ? area.x + area.w - line.width
          : area.x + (area.w - line.width) / 2;
    const y = top + (i + 0.5) * fit.lineBox;
    points.push([x0 + 2, y], [x0 + line.width / 2, y], [x0 + line.width - 2, y]);
  });
  const requested = resolveColor(layer.color, brand);
  const large = px >= 24 || ((layer.weight ?? 700) === 700 && px >= 18.66);
  const candidates = [
    brand.palette.text,
    brand.palette.surface,
    brand.palette.background,
    brand.palette.primary,
    '#ffffff',
    '#111111',
  ].map((c) => resolveColor(c, brand));
  // A rescue for unreadable combinations, not a WCAG certification: brand accents on light grounds
  // often sit just under 3:1 and designers choose them deliberately for large display text.
  const color = backdrop.pick(requested, candidates, points, large ? 2.5 : 4.5);
  const adjusted = color !== requested;
  fit.lines.forEach((line, i) => {
    if (!line.text) return;
    const lineAlign = pill ? 'center' : align;
    const x =
      lineAlign === 'left'
        ? area.x
        : lineAlign === 'right'
          ? area.x + area.w - line.width
          : area.x + (area.w - line.width) / 2;
    ops.push({
      op: 'text',
      x: r3(x),
      y: r3(top + i * fit.lineBox + baselineIn),
      text: line.text,
      font,
      color,
      letterSpacing: r3(ls * px),
    });
  });
  return { fit, ops, adjusted };
}

function coverRect(img: ImageInfo, box: Rect, fit: 'cover' | 'contain') {
  const scale =
    fit === 'cover'
      ? Math.max(box.w / img.width, box.h / img.height)
      : Math.min(box.w / img.width, box.h / img.height);
  if (fit === 'cover') {
    const sw = box.w / scale;
    const sh = box.h / scale;
    return { sx: (img.width - sw) / 2, sy: (img.height - sh) / 2, sw, sh, ...box };
  }
  const w = img.width * scale;
  const h = img.height * scale;
  return {
    sx: 0,
    sy: 0,
    sw: img.width,
    sh: img.height,
    x: box.x + (box.w - w) / 2,
    y: box.y + (box.h - h) / 2,
    w,
    h,
  };
}

/** Builds the display list for one page of a template at one format. Pure and deterministic. */
export function buildScene(opts: BuildOptions): Scene {
  const format = typeof opts.format === 'string' ? getFormat(opts.format) : opts.format;
  const { template, brand, fonts } = opts;
  const data = withDefaults(template, opts.data);
  const pageIndex = opts.page ?? 0;
  const page = template.pages[pageIndex];
  if (!page) throw new Error(`template ${template.id} has no page ${pageIndex}`);
  const W = format.width;
  const H = format.height;
  const short = Math.min(W, H);
  const canvasRect = { x: 0, y: 0, w: W, h: H };
  const layers: LayerNode[] = [];
  const backdrop = new Backdrop();

  const background: Op = {
    op: 'rect',
    x: 0,
    y: 0,
    w: W,
    h: H,
    r: 0,
    fill: paintFor(page.background, brand, canvasRect),
  };
  backdrop.push(background);
  for (const layer of resolvePage(page, W, H)) {
    if (layer.showIf && !(data[layer.showIf] ?? '').trim()) continue;
    const box = boxPx(layer, format);
    const bounds = { x: r3(box.x), y: r3(box.y), w: r3(box.w), h: r3(box.h) };
    const state = animate(layer.anim, opts.time, box, format);
    const node: LayerNode = { id: layer.id, alpha: r3((layer.opacity ?? 1) * state.alpha), ops: [], bounds };
    if (state.transform) {
      const t = state.transform;
      node.transform = { tx: r3(t.tx), ty: r3(t.ty), scale: r3(t.scale), ox: r3(t.ox), oy: r3(t.oy) };
    }
    switch (layer.type) {
      case 'shape': {
        const r = r3((layer.radius ?? 0) * Math.min(box.w, box.h));
        const fill = paintFor(layer.fill, brand, box);
        const op: Op =
          layer.shape === 'ellipse' ? { op: 'ellipse', ...bounds, fill } : { op: 'rect', ...bounds, r, fill };
        node.ops.push(op);
        backdrop.push(op, node.alpha);
        break;
      }
      case 'text': {
        const plan = layoutText(layer, bind(layer.text, data, brand), box, short, brand, fonts, backdrop);
        node.ops.push(...plan.ops);
        if (plan.fit.truncated) node.truncated = true;
        if (plan.adjusted) node.contrastAdjusted = true;
        break;
      }
      case 'image': {
        const src = bind(layer.src, data, brand);
        const info = src ? opts.imageSize?.(src) : undefined;
        if (!info) break;
        const c = coverRect(info, box, layer.fit);
        node.ops.push({
          op: 'image',
          src,
          sx: r3(c.sx),
          sy: r3(c.sy),
          sw: r3(c.sw),
          sh: r3(c.sh),
          x: r3(c.x),
          y: r3(c.y),
          w: r3(c.w),
          h: r3(c.h),
          r: r3((layer.radius ?? 0) * Math.min(c.w, c.h)),
        });
        break;
      }
      case 'logo': {
        const align = layer.align ?? 'left';
        if (brand.logo) {
          const c = coverRect(brand.logo, box, 'contain');
          const x = align === 'left' ? box.x : align === 'right' ? box.x + box.w - c.w : c.x;
          node.ops.push({
            op: 'image',
            src: brand.logo.src,
            sx: 0,
            sy: 0,
            sw: brand.logo.width,
            sh: brand.logo.height,
            x: r3(x),
            y: r3(c.y),
            w: r3(c.w),
            h: r3(c.h),
            r: 0,
          });
        } else {
          const nameLayer: TextLayer = {
            id: layer.id,
            type: 'text',
            box: layer.box,
            text: brand.name,
            font: 'heading',
            weight: 700,
            size: { max: (box.h / short) * 100 * 0.62, min: 1 },
            align,
            valign: 'middle',
            maxLines: 1,
            color: layer.color ?? 'brand.text',
          };
          node.ops.push(...layoutText(nameLayer, brand.name, box, short, brand, fonts, backdrop).ops);
        }
        break;
      }
    }
    layers.push(node);
  }

  const safe = frameRect(format, 'safe');
  return {
    width: W,
    height: H,
    background: {
      op: 'rect',
      x: 0,
      y: 0,
      w: W,
      h: H,
      r: 0,
      fill: paintFor(page.background, brand, canvasRect),
    },
    layers,
    safe: { x: safe.x, y: safe.y, w: safe.w, h: safe.h },
  };
}

/** Every image source a page needs, so callers can preload them before building the scene. */
export function imageSources(template: Template, brand: BrandKit, data?: DataRow): string[] {
  const row = withDefaults(template, data);
  const out = new Set<string>();
  for (const page of template.pages)
    for (const l of page.layers) if (l.type === 'image') out.add(bind(l.src, row, brand));
  if (brand.logo) out.add(brand.logo.src);
  out.delete('');
  return [...out];
}
