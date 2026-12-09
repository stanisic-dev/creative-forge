import {
  SAMPLE_BRANDS,
  SAMPLE_TEMPLATES,
  getFormat,
  withDefaults,
  type BrandKit,
  type DataRow,
  type PaletteSlot,
  type Template,
} from '@creative-forge/schema';

/** Everything the user can undo. UI-only state (theme, open dialogs) lives elsewhere. */
export interface StudioState {
  brand: BrandKit;
  brandPreset: string;
  templateId: string;
  formatId: string;
  page: number;
  /** Field values per template, so switching templates and back keeps edits. */
  data: Record<string, DataRow>;
}

export function templateById(id: string): Template {
  const t = SAMPLE_TEMPLATES.find((x) => x.id === id);
  if (!t) throw new Error(`unknown template "${id}"`);
  return t;
}

export function initialState(brandPreset = 'halden', templateId = 'launch-carousel'): StudioState {
  const template = templateById(templateId);
  return {
    brand: structuredClone(SAMPLE_BRANDS[brandPreset] as BrandKit),
    brandPreset,
    templateId,
    formatId: template.formats[0] as string,
    page: 0,
    data: {},
  };
}

export function currentTemplate(s: StudioState): Template {
  return templateById(s.templateId);
}

/** Field values with template defaults filled in. */
export function currentData(s: StudioState): DataRow {
  return withDefaults(currentTemplate(s), s.data[s.templateId]);
}

export function selectTemplate(s: StudioState, templateId: string): StudioState {
  const t = templateById(templateId);
  const formatId = t.formats.includes(s.formatId) ? s.formatId : (t.formats[0] as string);
  return { ...s, templateId, formatId, page: 0 };
}

export function selectFormat(s: StudioState, formatId: string): StudioState {
  getFormat(formatId);
  if (!currentTemplate(s).formats.includes(formatId)) return s;
  return { ...s, formatId };
}

export function selectPage(s: StudioState, page: number): StudioState {
  const n = currentTemplate(s).pages.length;
  return { ...s, page: Math.max(0, Math.min(n - 1, page)) };
}

export function setField(s: StudioState, key: string, value: string): StudioState {
  const row = { ...s.data[s.templateId], [key]: value };
  return { ...s, data: { ...s.data, [s.templateId]: row } };
}

export function resetFields(s: StudioState): StudioState {
  const data = { ...s.data };
  delete data[s.templateId];
  return { ...s, data };
}

export function setPalette(s: StudioState, slot: PaletteSlot, color: string): StudioState {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return s;
  return { ...s, brand: { ...s.brand, palette: { ...s.brand.palette, [slot]: color.toLowerCase() } } };
}

export function setBrand(s: StudioState, patch: Partial<BrandKit>): StudioState {
  return { ...s, brand: { ...s.brand, ...patch } };
}

export function applyPreset(s: StudioState, preset: string): StudioState {
  const brand = SAMPLE_BRANDS[preset];
  if (!brand) return s;
  return { ...s, brandPreset: preset, brand: structuredClone(brand) };
}

/** Shareable JSON of a brand kit (the logo stays inline as a data URL). */
export function brandToJson(brand: BrandKit): string {
  return JSON.stringify(brand, null, 2);
}
