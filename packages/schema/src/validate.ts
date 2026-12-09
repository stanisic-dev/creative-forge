import { isColor, PALETTE_SLOTS } from './color.ts';
import { FORMATS } from './formats.ts';
import { tokensOf } from './bind.ts';
import type { BrandKit, Fill, Layer, Template } from './types.ts';

export interface Issue {
  path: string;
  message: string;
}

const FORMAT_IDS = new Set(FORMATS.map((f) => f.id));
const CLASSES = new Set(['strip', 'wide', 'square', 'tall', 'tower']);
const FONTS = new Set(['noto-sans', 'noto-serif', 'quicksand']);
const ID = /^[a-z0-9][a-z0-9-]*$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function checkFill(fill: unknown, path: string, out: Issue[]): void {
  if (typeof fill === 'string') {
    if (!isColor(fill)) out.push({ path, message: `"${fill}" is not a colour or brand slot` });
    return;
  }
  if (!isObj(fill) || fill.kind !== 'linear') {
    out.push({ path, message: 'fill must be a colour or a linear gradient' });
    return;
  }
  const g = fill as unknown as Fill & { stops: unknown; angle: unknown };
  if (!isNum(g.angle)) out.push({ path: `${path}.angle`, message: 'angle must be a number' });
  if (!Array.isArray(g.stops) || g.stops.length < 2) {
    out.push({ path: `${path}.stops`, message: 'a gradient needs at least two stops' });
    return;
  }
  g.stops.forEach((s: unknown, i: number) => {
    if (!isObj(s) || !isNum(s.at) || s.at < 0 || s.at > 1)
      out.push({ path: `${path}.stops[${i}].at`, message: 'stop position must be within 0–1' });
    else if (typeof s.color !== 'string' || !isColor(s.color))
      out.push({ path: `${path}.stops[${i}].color`, message: 'stop colour is invalid' });
  });
}

function checkBox(box: unknown, path: string, out: Issue[]): void {
  if (!isObj(box)) {
    out.push({ path, message: 'box is required' });
    return;
  }
  for (const k of ['x', 'y', 'w', 'h'] as const) {
    const v = box[k];
    if (!isNum(v) || v < -2 || v > 4)
      out.push({ path: `${path}.${k}`, message: `${k} must be a number in -2…4` });
  }
  if (isNum(box.w) && box.w <= 0) out.push({ path: `${path}.w`, message: 'width must be positive' });
  if (isNum(box.h) && box.h <= 0) out.push({ path: `${path}.h`, message: 'height must be positive' });
}

function checkLayer(layer: unknown, path: string, fields: Set<string>, out: Issue[]): void {
  if (!isObj(layer)) {
    out.push({ path, message: 'layer must be an object' });
    return;
  }
  const l = layer as unknown as Layer;
  if (typeof l.id !== 'string' || !ID.test(l.id))
    out.push({ path: `${path}.id`, message: 'id must be kebab-case' });
  checkBox(l.box, `${path}.box`, out);
  if (l.opacity !== undefined && (!isNum(l.opacity) || l.opacity < 0 || l.opacity > 1))
    out.push({ path: `${path}.opacity`, message: 'opacity must be within 0–1' });
  if (l.anim !== undefined) {
    const a = l.anim;
    if (!['fade', 'slide-up', 'slide-left', 'scale'].includes(a.enter))
      out.push({ path: `${path}.anim.enter`, message: 'unknown entrance' });
    if (!isNum(a.delay) || a.delay < 0 || !isNum(a.duration) || a.duration <= 0)
      out.push({ path: `${path}.anim`, message: 'delay ≥ 0 and duration > 0 are required' });
  }
  if (l.showIf !== undefined && !fields.has(l.showIf))
    out.push({ path: `${path}.showIf`, message: `unknown field "${l.showIf}"` });
  const unknownTokens = (text: string, p: string) => {
    for (const t of tokensOf(text))
      if (t !== 'brand.name' && !fields.has(t)) out.push({ path: p, message: `unknown field "{{${t}}}"` });
  };
  switch (l.type) {
    case 'shape':
      if (l.shape !== 'rect' && l.shape !== 'ellipse')
        out.push({ path: `${path}.shape`, message: 'shape is rect or ellipse' });
      checkFill(l.fill, `${path}.fill`, out);
      break;
    case 'text':
      if (typeof l.text !== 'string') out.push({ path: `${path}.text`, message: 'text is required' });
      else unknownTokens(l.text, `${path}.text`);
      if (l.font !== 'heading' && l.font !== 'body')
        out.push({ path: `${path}.font`, message: 'font is heading or body' });
      if (
        !isObj(l.size) ||
        !isNum(l.size.max) ||
        !isNum(l.size.min) ||
        l.size.min <= 0 ||
        l.size.min > l.size.max
      )
        out.push({ path: `${path}.size`, message: 'size needs 0 < min ≤ max' });
      if (typeof l.color !== 'string' || !isColor(l.color))
        out.push({ path: `${path}.color`, message: 'colour is invalid' });
      if (l.maxLines !== undefined && (!Number.isInteger(l.maxLines) || l.maxLines < 1))
        out.push({ path: `${path}.maxLines`, message: 'maxLines must be a positive integer' });
      if (l.pill) checkFill(l.pill.fill, `${path}.pill.fill`, out);
      break;
    case 'image':
      if (typeof l.src !== 'string' || !l.src) out.push({ path: `${path}.src`, message: 'src is required' });
      else unknownTokens(l.src, `${path}.src`);
      if (l.fit !== 'cover' && l.fit !== 'contain')
        out.push({ path: `${path}.fit`, message: 'fit is cover or contain' });
      break;
    case 'logo':
      if (l.color !== undefined && (typeof l.color !== 'string' || !isColor(l.color)))
        out.push({ path: `${path}.color`, message: 'colour is invalid' });
      break;
    default:
      out.push({ path: `${path}.type`, message: `unknown layer type "${(l as { type: unknown }).type}"` });
  }
}

/** Validates a template document. Returns every problem found, with a JSON path for each. */
export function validateTemplate(input: unknown): Issue[] {
  const out: Issue[] = [];
  if (!isObj(input)) return [{ path: '$', message: 'template must be an object' }];
  const t = input as unknown as Template;
  if (t.schemaVersion !== 1) out.push({ path: '$.schemaVersion', message: 'schemaVersion must be 1' });
  if (typeof t.id !== 'string' || !ID.test(t.id))
    out.push({ path: '$.id', message: 'id must be kebab-case' });
  if (typeof t.name !== 'string' || !t.name.trim()) out.push({ path: '$.name', message: 'name is required' });
  if (!Array.isArray(t.formats) || t.formats.length === 0)
    out.push({ path: '$.formats', message: 'at least one format is required' });
  else
    t.formats.forEach((f, i) => {
      if (!FORMAT_IDS.has(f)) out.push({ path: `$.formats[${i}]`, message: `unknown format "${f}"` });
    });
  const fields = new Set<string>();
  if (!Array.isArray(t.fields)) out.push({ path: '$.fields', message: 'fields must be an array' });
  else
    t.fields.forEach((f, i) => {
      if (!isObj(f) || typeof f.key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(f.key))
        out.push({ path: `$.fields[${i}].key`, message: 'key must be an identifier' });
      else if (fields.has(f.key))
        out.push({ path: `$.fields[${i}].key`, message: `duplicate field "${f.key}"` });
      else fields.add(f.key);
      if (isObj(f) && !['text', 'longtext', 'image'].includes(f.type as string))
        out.push({ path: `$.fields[${i}].type`, message: 'type is text, longtext or image' });
      if (isObj(f) && typeof f.default !== 'string')
        out.push({ path: `$.fields[${i}].default`, message: 'default must be a string' });
    });
  if (t.duration !== undefined && (!isNum(t.duration) || t.duration <= 0 || t.duration > 30))
    out.push({ path: '$.duration', message: 'duration must be within (0, 30] seconds' });
  if (!Array.isArray(t.pages) || t.pages.length === 0) {
    out.push({ path: '$.pages', message: 'at least one page is required' });
    return out;
  }
  t.pages.forEach((p, pi) => {
    const pp = `$.pages[${pi}]`;
    if (!isObj(p)) {
      out.push({ path: pp, message: 'page must be an object' });
      return;
    }
    checkFill(p.background, `${pp}.background`, out);
    if (!Array.isArray(p.layers)) {
      out.push({ path: `${pp}.layers`, message: 'layers must be an array' });
      return;
    }
    const ids = new Set<string>();
    p.layers.forEach((l, li) => {
      checkLayer(l, `${pp}.layers[${li}]`, fields, out);
      if (isObj(l) && typeof l.id === 'string') {
        if (ids.has(l.id))
          out.push({ path: `${pp}.layers[${li}].id`, message: `duplicate layer id "${l.id}"` });
        ids.add(l.id);
      }
    });
    for (const [cls, map] of Object.entries(p.overrides ?? {})) {
      if (!CLASSES.has(cls))
        out.push({ path: `${pp}.overrides.${cls}`, message: `unknown layout class "${cls}"` });
      for (const [id, ov] of Object.entries(map ?? {})) {
        if (!ids.has(id))
          out.push({ path: `${pp}.overrides.${cls}.${id}`, message: `no layer "${id}" on this page` });
        if (ov.box) checkBox(ov.box, `${pp}.overrides.${cls}.${id}.box`, out);
      }
    }
  });
  return out;
}

export function validateBrandKit(input: unknown): Issue[] {
  const out: Issue[] = [];
  if (!isObj(input)) return [{ path: '$', message: 'brand kit must be an object' }];
  const b = input as unknown as BrandKit;
  if (typeof b.name !== 'string' || !b.name.trim()) out.push({ path: '$.name', message: 'name is required' });
  if (!isObj(b.palette)) out.push({ path: '$.palette', message: 'palette is required' });
  else
    for (const slot of PALETTE_SLOTS) {
      const v = b.palette[slot];
      if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v))
        out.push({ path: `$.palette.${slot}`, message: 'must be #rrggbb' });
    }
  if (!isObj(b.fonts) || !FONTS.has(b.fonts.heading) || !FONTS.has(b.fonts.body))
    out.push({ path: '$.fonts', message: 'heading and body must be bundled font families' });
  if (b.logo !== undefined) {
    if (!isObj(b.logo) || typeof b.logo.src !== 'string' || !isNum(b.logo.width) || !isNum(b.logo.height))
      out.push({ path: '$.logo', message: 'logo needs src, width and height' });
  }
  return out;
}

export function assertTemplate(input: unknown): Template {
  const issues = validateTemplate(input);
  if (issues.length) throw new Error(issues.map((i) => `${i.path}: ${i.message}`).join('\n'));
  return input as Template;
}
