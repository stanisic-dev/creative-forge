import { describe, expect, it, vi } from 'vitest';
import { parseCsv } from '@creative-forge/schema';
import { History } from '../src/lib/history.ts';
import {
  applyPreset,
  brandToJson,
  currentData,
  currentTemplate,
  initialState,
  resetFields,
  selectFormat,
  selectPage,
  selectTemplate,
  setBrand,
  setField,
  setPalette,
  templateById,
} from '../src/lib/state.ts';
import { MAX_BATCH_ROWS, planBatch, rowLabel, sampleCsvRows, slug } from '../src/lib/batch.ts';
import { commandFor, SHORTCUTS, type KeyLike } from '../src/lib/shortcuts.ts';
import { falBody, looksLikeFalKey, runFal } from '../src/lib/fal.ts';

describe('History', () => {
  it('undoes and redoes, and a new commit drops the redo stack', () => {
    const h = new History(1);
    h.commit({ value: 2, at: 0 });
    h.commit({ value: 3, at: 5000 });
    expect(h.undo()).toBe(true);
    expect(h.value).toBe(2);
    expect(h.redo()).toBe(true);
    expect(h.value).toBe(3);
    h.undo();
    h.commit({ value: 9, at: 9000 });
    expect(h.canRedo).toBe(false);
    expect(h.redo()).toBe(false);
  });

  it('merges quick edits in the same group into one step', () => {
    const h = new History('');
    h.commit({ value: 'a', group: 'f', at: 0 });
    h.commit({ value: 'ab', group: 'f', at: 300 });
    h.commit({ value: 'abc', group: 'f', at: 600 });
    h.commit({ value: 'abcd', group: 'f', at: 5000 });
    h.undo();
    expect(h.value).toBe('abc');
    h.undo();
    expect(h.value).toBe('');
    expect(h.undo()).toBe(false);
  });

  it('ignores identical values, caps the stack and notifies listeners', () => {
    const h = new History(0, 2);
    const seen: number[] = [];
    const off = h.subscribe((v) => seen.push(v));
    h.commit({ value: 0 });
    for (let i = 1; i <= 4; i++) h.commit({ value: i, at: i * 10_000 });
    h.replace(7);
    off();
    h.commit({ value: 8, at: 99_999 });
    expect(seen).toEqual([1, 2, 3, 4, 7]);
    expect(h.undo() && h.undo()).toBe(true);
    expect(h.canUndo).toBe(false);
  });
});

describe('studio state', () => {
  it('starts on the carousel with defaults filled in', () => {
    const s = initialState();
    expect(currentTemplate(s).id).toBe('launch-carousel');
    expect(s.formatId).toBe('ig-carousel');
    expect(currentData(s).cta).toBe('Try the sampler');
  });

  it('keeps edits per template and the format when the new template supports it', () => {
    let s = setField(initialState(), 'headline', 'Hello');
    s = selectTemplate(s, 'product-post');
    expect(s.formatId).toBe('ig-post');
    s = selectFormat(s, 'og-image');
    s = selectTemplate(s, 'quote-card');
    expect(s.formatId).toBe('og-image');
    s = selectTemplate(s, 'launch-carousel');
    expect(currentData(s).headline).toBe('Hello');
    expect(currentData(resetFields(s)).headline).not.toBe('Hello');
  });

  it('refuses formats the template does not support and clamps pages', () => {
    const s = initialState();
    expect(selectFormat(s, 'iab-728x90')).toBe(s);
    expect(() => selectFormat(s, 'nope')).toThrow();
    expect(selectPage(s, 99).page).toBe(3);
    expect(selectPage(s, -2).page).toBe(0);
    expect(() => templateById('nope')).toThrow();
  });

  it('edits the brand kit', () => {
    let s = initialState();
    s = setPalette(s, 'primary', '#AABBCC');
    expect(s.brand.palette.primary).toBe('#aabbcc');
    expect(setPalette(s, 'primary', 'red')).toBe(s);
    s = setBrand(s, { name: 'Other' });
    expect(JSON.parse(brandToJson(s.brand)).name).toBe('Other');
    s = applyPreset(s, 'kite');
    expect(s.brand.name).toBe('Kite Audio');
    expect(applyPreset(s, 'missing')).toBe(s);
  });
});

describe('batch planning', () => {
  const t = templateById('product-post');

  it('slugs names', () => {
    expect(slug('Café Crème — 20% off!')).toBe('cafe-creme-20-off');
    expect(slug('***')).toBe('item');
    expect(slug('a'.repeat(60)).length).toBe(40);
  });

  it('expands rows × formats × pages with unique names', () => {
    const table = parseCsv('headline,price,extra\nGreen Tea,$9,x\nGreen Tea,$12,\n,,only-extra\n');
    const r = planBatch(t, table, ['ig-post', 'og-image']);
    expect(r.items).toHaveLength(4);
    expect(r.items.map((i) => i.path)).toEqual([
      'ig-post/001-green-tea.png',
      'og-image/001-green-tea.png',
      'ig-post/002-green-tea.png',
      'og-image/002-green-tea.png',
    ]);
    expect(r.missing).toEqual(['cta', 'image']);
    expect(r.unused).toEqual(['extra']);
    expect(r.skipped).toEqual([2]);
  });

  it('numbers carousel pages and de-duplicates labels', () => {
    const c = templateById('launch-carousel');
    const r = planBatch(c, parseCsv('image\nasset:a\nasset:a\n'), ['ig-carousel'], 'jpeg');
    expect(r.items).toHaveLength(8);
    expect(r.items[0]?.path).toBe('ig-carousel/001-1.jpeg');
    expect(rowLabel(c, { image: 'x' }, 4)).toBe('005');
    expect(rowLabel(c, { headline: 'Hi' }, 0)).toBe('001-hi');
  });

  it('validates its input', () => {
    expect(() => planBatch(t, parseCsv('a\n1\n'), [])).toThrow(/format/);
    expect(() => planBatch(t, parseCsv('a\n1\n'), ['yt-thumb'])).toThrow(/support/);
    const big = 'headline\n' + 'x\n'.repeat(MAX_BATCH_ROWS + 1);
    expect(() => planBatch(t, parseCsv(big), ['ig-post'])).toThrow(/rows/);
    expect(sampleCsvRows(t)[0]?.headline).toBeTruthy();
  });
});

describe('shortcuts', () => {
  const k = (key: string, o: Partial<KeyLike> = {}): KeyLike => ({
    key,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    typing: false,
    ...o,
  });

  it('maps keys to commands', () => {
    expect(commandFor(k('z', { ctrlKey: true }))).toBe('undo');
    expect(commandFor(k('Z', { metaKey: true, shiftKey: true }))).toBe('redo');
    expect(commandFor(k('y', { ctrlKey: true }))).toBe('redo');
    expect(commandFor(k('e', { ctrlKey: true }))).toBe('export');
    expect(commandFor(k('q', { ctrlKey: true }))).toBeUndefined();
    expect(commandFor(k('Escape', { typing: true }))).toBe('close');
    expect(commandFor(k('?'))).toBe('help');
    expect(commandFor(k('t'))).toBe('theme');
    expect(commandFor(k('b'))).toBe('batch');
    expect(commandFor(k(']'))).toBe('next-page');
    expect(commandFor(k('['))).toBe('prev-page');
    expect(commandFor(k('x'))).toBeUndefined();
  });

  it('does not steal plain keys while typing', () => {
    expect(commandFor(k('t', { typing: true }))).toBeUndefined();
    expect(commandFor(k('t', { altKey: true }))).toBeUndefined();
    expect(SHORTCUTS.length).toBeGreaterThan(5);
  });
});

describe('fal client', () => {
  it('builds request bodies', () => {
    expect(falBody({ op: 'remove-background', imageDataUrl: 'data:x' })).toEqual({ image_url: 'data:x' });
    expect(falBody({ op: 'upscale', imageDataUrl: 'data:x' })).toMatchObject({ scale: 2 });
    expect(falBody({ op: 'generate-background', prompt: 'calm', width: 10, height: 20 })).toMatchObject({
      image_size: { width: 10, height: 20 },
    });
    expect(falBody({ op: 'generate-background', prompt: 'calm' })).toMatchObject({
      image_size: { width: 1024, height: 1024 },
    });
    expect(() => falBody({ op: 'upscale' })).toThrow();
    expect(() => falBody({ op: 'remove-background' })).toThrow();
    expect(() => falBody({ op: 'generate-background', prompt: ' ' })).toThrow();
  });

  it('recognises key shape without validating it remotely', () => {
    expect(looksLikeFalKey('abcd1234-ef56:0123456789abcdef0123')).toBe(true);
    expect(looksLikeFalKey('nope')).toBe(false);
  });

  it('calls fal.run with the key header and reads either response shape', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ image: { url: 'https://x/a.png' } })));
    expect(await runFal('k:1', { op: 'upscale', imageDataUrl: 'data:x' }, f)).toBe('https://x/a.png');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://fal.run/fal-ai/esrgan');
    expect((init.headers as Record<string, string>).authorization).toBe('Key k:1');
    const g = async () => new Response(JSON.stringify({ images: [{ url: 'https://x/b.png' }] }));
    expect(await runFal('k', { op: 'generate-background', prompt: 'p' }, g)).toBe('https://x/b.png');
    const empty = async () => new Response('{}');
    await expect(runFal('k', { op: 'generate-background', prompt: 'p' }, empty)).rejects.toThrow(/no image/);
    const denied = async () => new Response('', { status: 401 });
    await expect(runFal('k', { op: 'generate-background', prompt: 'p' }, denied)).rejects.toThrow(/rejected/);
    const down = async () => new Response('', { status: 503 });
    await expect(runFal('k', { op: 'generate-background', prompt: 'p' }, down)).rejects.toThrow(/503/);
  });
});

describe('sample CSVs', () => {
  it('have ten rows that respect every field limit', async () => {
    const { sampleCsv, SAMPLE_CSV_TEMPLATES } = await import('../src/lib/sample-csv.ts');
    expect(sampleCsv('og-card')).toBeUndefined();
    for (const id of SAMPLE_CSV_TEMPLATES) {
      const t = templateById(id);
      const table = parseCsv(sampleCsv(id) as string);
      expect(table.rows).toHaveLength(10);
      for (const row of table.rows)
        for (const f of t.fields)
          if (f.maxLength && row[f.key])
            expect(row[f.key]?.length, `${id}.${f.key}`).toBeLessThanOrEqual(f.maxLength);
    }
  });
});
