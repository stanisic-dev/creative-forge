import { describe, expect, it } from 'vitest';
import {
  FORMATS,
  SAMPLE_BRANDS,
  SAMPLE_TEMPLATES,
  assertTemplate,
  bind,
  contrast,
  getFormat,
  getSampleTemplate,
  isColor,
  layoutClass,
  parseHex,
  resolveColor,
  tokensOf,
  validateBrandKit,
  validateTemplate,
  withDefaults,
  type Template,
} from '../src/index.ts';

const clone = <T>(v: T): T => structuredClone(v);
const brand = SAMPLE_BRANDS.halden!;

describe('formats', () => {
  it('has unique ids and the IAB sizes', () => {
    const ids = FORMATS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getFormat('iab-728x90')).toMatchObject({ width: 728, height: 90 });
    expect(() => getFormat('nope')).toThrow(/unknown format/);
  });
  it('safe areas leave room for content', () => {
    for (const f of FORMATS) {
      expect(f.safe.left + f.safe.right).toBeLessThan(f.width / 2);
      expect(f.safe.top + f.safe.bottom).toBeLessThan(f.height / 2);
    }
  });
  it.each([
    [728, 90, 'strip'],
    [970, 250, 'strip'],
    [1200, 630, 'wide'],
    [1080, 1080, 'square'],
    [300, 250, 'square'],
    [1080, 1350, 'tall'],
    [1080, 1920, 'tall'],
    [160, 600, 'tower'],
  ])('%ix%i is %s', (w, h, cls) => expect(layoutClass(w, h)).toBe(cls));
});

describe('colours', () => {
  it('accepts hex and brand slots with alpha', () => {
    expect(isColor('#aabbcc')).toBe(true);
    expect(isColor('#aabbcc80')).toBe(true);
    expect(isColor('brand.primary')).toBe(true);
    expect(isColor('brand.text/0.5')).toBe(true);
    expect(isColor('brand.nope')).toBe(false);
    expect(isColor('red')).toBe(false);
  });
  it('resolves slots against the brand', () => {
    expect(resolveColor('brand.primary', brand)).toBe('rgba(31,95,74,1)');
    expect(resolveColor('brand.primary/0.5', brand)).toBe('rgba(31,95,74,0.5)');
    expect(resolveColor('#ff000080', brand)).toBe('rgba(255,0,0,0.502)');
    expect(() => parseHex('oops')).toThrow();
  });
  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrast('#777777', '#777777')).toBe(1);
  });
});

describe('binding', () => {
  it('replaces fields and brand name', () => {
    expect(bind('{{a}} by {{ brand.name }} {{missing}}!', { a: 'Hi' }, brand)).toBe('Hi by Halden Tea Co. !');
    expect(bind('{{brand.name}}', {})).toBe('');
    expect(tokensOf('{{a}} {{b.c}}')).toEqual(['a', 'b.c']);
  });
  it('fills defaults and keeps extra CSV columns', () => {
    const t = getSampleTemplate('quote-card');
    const row = withDefaults(t, { author: 'Me', extra: 'x', quote: '' });
    expect(row).toMatchObject({ author: 'Me', extra: 'x' });
    expect(row.quote).toBe(t.fields[0]!.default);
    expect(withDefaults(t).author).toBe('Ana R., Rotterdam');
  });
});

describe('sample templates', () => {
  it.each(SAMPLE_TEMPLATES.map((t) => [t.id, t] as const))('%s is valid', (_id, t) => {
    expect(validateTemplate(t)).toEqual([]);
  });
  it('ships eight templates covering every format', () => {
    expect(SAMPLE_TEMPLATES).toHaveLength(8);
    const covered = new Set(SAMPLE_TEMPLATES.flatMap((t) => t.formats));
    for (const f of FORMATS) expect(covered.has(f.id), f.id).toBe(true);
    expect(() => getSampleTemplate('x')).toThrow();
  });
  it('sample brands are valid', () => {
    for (const b of Object.values(SAMPLE_BRANDS)) expect(validateBrandKit(b)).toEqual([]);
  });
});

describe('validator', () => {
  const base = (): Template => clone(getSampleTemplate('product-post'));

  it('rejects non-objects', () => {
    expect(validateTemplate(null)[0]!.message).toMatch(/object/);
    expect(validateBrandKit(5)[0]!.message).toMatch(/object/);
  });

  it('reports paths for broken documents', () => {
    const t = base() as unknown as Record<string, unknown>;
    t.schemaVersion = 2;
    t.id = 'Bad Id';
    t.name = ' ';
    t.formats = ['ig-post', 'nope'];
    t.duration = 99;
    const msgs = validateTemplate(t).map((i) => i.path);
    expect(msgs).toEqual(
      expect.arrayContaining(['$.schemaVersion', '$.id', '$.name', '$.formats[1]', '$.duration']),
    );
  });

  it('checks fields', () => {
    const t = base();
    t.fields.push({ key: 'headline', label: 'dup', type: 'text', default: '' });
    (t.fields as unknown[]).push({ key: '1bad', label: '', type: 'video', default: 3 });
    const paths = validateTemplate(t).map((i) => i.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        '$.fields[4].key',
        '$.fields[5].key',
        '$.fields[5].type',
        '$.fields[5].default',
      ]),
    );
    const t2 = base() as unknown as Record<string, unknown>;
    t2.fields = 'x';
    expect(validateTemplate(t2).some((i) => i.path === '$.fields')).toBe(true);
  });

  it('checks layers of every type', () => {
    const t = base();
    const layers = t.pages[0]!.layers as unknown as Array<Record<string, unknown>>;
    layers.push({ id: 'Bad', type: 'shape', shape: 'star', fill: 'pink', box: { x: 0, y: 0, w: 0, h: 9 } });
    layers.push({
      id: 'img2',
      type: 'image',
      src: '{{nope}}',
      fit: 'stretch',
      box: { x: 0, y: 0, w: 1, h: 1 },
    });
    layers.push({ id: 'img3', type: 'image', src: '', fit: 'cover', box: { x: 0, y: 0, w: 1, h: 1 } });
    layers.push({
      id: 't2',
      type: 'text',
      text: 5,
      font: 'mono',
      size: { max: 1, min: 2 },
      color: 'x',
      maxLines: 0,
      box: { x: 0, y: 0, w: 1, h: 1 },
      pill: { fill: 'nope' },
    });
    layers.push({
      id: 't3',
      type: 'text',
      text: '{{nope}}',
      font: 'body',
      size: { max: 2, min: 1 },
      color: '#fff000',
      box: { x: 0, y: 0, w: 1, h: 1 },
      opacity: 2,
      anim: { enter: 'spin', delay: -1, duration: 0 },
      showIf: 'ghost',
    });
    layers.push({ id: 'x', type: 'video', box: { x: 0, y: 0, w: 1, h: 1 } });
    layers.push({ id: 'nobox', type: 'logo' });
    layers.push(7 as unknown as Record<string, unknown>);
    layers.push({ id: 'logo', type: 'logo', box: { x: 0, y: 0, w: 1, h: 1 } });
    const msgs = validateTemplate(t)
      .map((i) => `${i.path} ${i.message}`)
      .join('\n');
    for (const needle of [
      'id must be kebab-case',
      'shape is rect or ellipse',
      '"pink" is not a colour',
      'width must be positive',
      'h must be a number',
      'unknown field "{{nope}}"',
      'fit is cover or contain',
      'src is required',
      'text is required',
      'font is heading or body',
      'size needs',
      'colour is invalid',
      'maxLines',
      'pill.fill',
      'opacity',
      'unknown entrance',
      'delay ≥ 0',
      'unknown field "ghost"',
      'unknown layer type',
      'box is required',
      'layer must be an object',
      'duplicate layer id "logo"',
    ])
      expect(msgs).toContain(needle);
  });

  it('checks gradients, pages and overrides', () => {
    const t = base();
    t.pages[0]!.background = {
      kind: 'linear',
      angle: 'x' as unknown as number,
      stops: [{ at: 0, color: '#000000' }],
    };
    t.pages.push({
      id: 'p2',
      background: {
        kind: 'linear',
        angle: 0,
        stops: [
          { at: 2, color: '#000000' },
          { at: 1, color: 'nope' },
        ],
      },
      layers: [],
    });
    t.pages.push({ id: 'p3', background: { kind: 'radial' } as never, layers: 'x' as never });
    t.pages[0]!.overrides = { huge: {}, wide: { ghost: { box: { x: 0, y: 0, w: -1, h: 1 } } } } as never;
    (t.pages as unknown[]).push(3);
    const msgs = validateTemplate(t)
      .map((i) => `${i.path} ${i.message}`)
      .join('\n');
    expect(msgs).toContain('angle must be a number');
    expect(msgs).toContain('at least two stops');
    expect(msgs).toContain('stop position');
    expect(msgs).toContain('stop colour');
    expect(msgs).toContain('linear gradient');
    expect(msgs).toContain('layers must be an array');
    expect(msgs).toContain('unknown layout class "huge"');
    expect(msgs).toContain('no layer "ghost"');
    expect(msgs).toContain('width must be positive');
    expect(msgs).toContain('page must be an object');
    const empty = base();
    empty.pages = [];
    expect(validateTemplate(empty).map((i) => i.path)).toContain('$.pages');
  });

  it('assertTemplate throws a readable error', () => {
    expect(() => assertTemplate({})).toThrow(/schemaVersion/);
    expect(assertTemplate(base()).id).toBe('product-post');
  });

  it('validates brand kits', () => {
    const b = clone(brand) as unknown as Record<string, unknown>;
    b.name = '';
    (b.palette as Record<string, string>).primary = 'green';
    b.fonts = { heading: 'comic-sans', body: 'noto-sans' };
    b.logo = { src: 1 };
    const paths = validateBrandKit(b).map((i) => i.path);
    expect(paths).toEqual(['$.name', '$.palette.primary', '$.fonts', '$.logo']);
    expect(validateBrandKit({ name: 'x', fonts: {} }).map((i) => i.path)).toContain('$.palette');
  });
});
