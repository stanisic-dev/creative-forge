import './styles.css';
import { FONT_LABELS, type Scene } from '@creative-forge/render';
import {
  getFormat,
  layoutClass,
  PALETTE_SLOTS,
  parseCsv,
  SAMPLE_BRANDS,
  SAMPLE_TEMPLATES,
  toCsv,
  validateBrandKit,
  type BrandKit,
  type CsvTable,
  type FontFamily,
  type PaletteSlot,
  type Template,
} from '@creative-forge/schema';
import type { ImageType } from '@creative-forge/render/browser';
import { composite, Engine, mockOps, rgbaToDataUrl, toRgba, zipBlob } from './engine.ts';
import { icon, iconSprite, type IconName } from './icons.ts';
import { planBatch, sampleCsvRows, slug, type BatchReport } from './lib/batch.ts';
import { looksLikeFalKey, runFal, type AiOp } from './lib/fal.ts';
import { History } from './lib/history.ts';
import { sampleCsv } from './lib/sample-csv.ts';
import { commandFor, SHORTCUTS, type Command } from './lib/shortcuts.ts';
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
  type StudioState,
} from './lib/state.ts';
import { $, closeModal, download, esc, isModalOpen, modal, pickFile, readDataUrl, toast } from './ui/dom.ts';

type Tab = 'brand' | 'templates' | 'content' | 'ai';

const SAMPLE_LOGO = { src: 'asset:halden-logo', width: 640, height: 160 };
const SLOT_LABEL: Record<PaletteSlot, string> = {
  primary: 'Primary',
  secondary: 'Secondary',
  accent: 'Accent',
  background: 'Background',
  surface: 'Surface',
  text: 'Text',
  muted: 'Muted',
};
const FAMILIES = Object.keys(FONT_LABELS) as FontFamily[];

/* ---------- UI-only state ---------- */

const ui = {
  tab: 'brand' as Tab,
  showSafe: true,
  playing: false,
  aiMode: 'mock' as 'mock' | 'fal',
  /** BYOK: kept in memory only, gone on reload. */
  falKey: '',
  busy: false,
  aiLog: [] as Array<{ op: string; provider: string; ms: number; ok: boolean; note: string }>,
};

const history = new History<StudioState>(initialState());
let engine: Engine;
const S = () => history.value;
const commit = (value: StudioState, group?: string) => history.commit({ value, group });

/* ---------- theme ---------- */

function applyTheme(theme: 'dark' | 'light'): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('cf-theme', theme);
  } catch {
    /* private mode */
  }
  const btn = document.querySelector('#theme-btn');
  if (btn) {
    btn.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon');
    btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }
}

function initialTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem('cf-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    /* ignore */
  }
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

const toggleTheme = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

/* ---------- shell ---------- */

function shell(): void {
  document.body.insertAdjacentHTML('afterbegin', iconSprite());
  $('#app').innerHTML = `
  <header class="topbar">
    <a class="wordmark" href="./" aria-label="creative-forge studio home">
      <span class="wm-ico">${icon('mark')}</span>
      <span class="wm-name">creative-forge</span><span class="wm-sub">studio</span>
    </a>
    <div class="top-actions">
      <div class="btn-group" role="group" aria-label="History">
        <button class="icon-btn" id="undo-btn" aria-label="Undo" title="Undo (Ctrl Z)">${icon('undo')}</button>
        <button class="icon-btn" id="redo-btn" aria-label="Redo" title="Redo (Ctrl Shift Z)">${icon('redo')}</button>
      </div>
      <button class="icon-btn" id="theme-btn"></button>
      <button class="icon-btn" id="help-btn" aria-label="Keyboard shortcuts" title="Shortcuts (?)">${icon('keyboard')}</button>
      <button class="btn" id="batch-btn">${icon('table')}<span>Batch from CSV</span></button>
      <button class="btn btn-primary" id="export-btn">${icon('download')}<span>Export</span></button>
    </div>
  </header>
  <main class="work">
    <section class="stage" aria-label="Preview">
      <div class="stage-bar">
        <div class="formats" id="formats" role="tablist" aria-label="Format"></div>
        <div class="stage-tools">
          <button class="icon-btn" id="play-btn" aria-label="Play animation" hidden>${icon('play')}</button>
          <button class="icon-btn toggle" id="safe-btn" aria-pressed="true" aria-label="Show safe area" title="Safe area">${icon('safe')}</button>
        </div>
      </div>
      <div class="canvas-wrap" id="canvas-wrap">
        <div class="canvas-frame" id="canvas-frame">
          <canvas id="preview" aria-label="Creative preview" role="img"></canvas>
          <div class="safe-overlay" id="safe-overlay" aria-hidden="true"></div>
        </div>
      </div>
      <div class="stage-foot">
        <div class="meta" id="meta"></div>
        <div class="pages" id="pages" aria-label="Pages"></div>
      </div>
    </section>
    <aside class="panel left" aria-label="Editor">
      <div class="tabs" role="tablist" aria-label="Editor sections">
        ${tabBtn('brand', 'brand', 'Brand')}
        ${tabBtn('templates', 'grid', 'Templates')}
        ${tabBtn('content', 'text', 'Content')}
        ${tabBtn('ai', 'sparkles', 'AI tools')}
      </div>
      <div class="tab-body" id="tab-body" role="tabpanel"></div>
    </aside>
    <aside class="panel right" aria-label="Every size">
      <h2 class="panel-title">${icon('sizes')}<span>Every size</span></h2>
      <p class="hint">The same content laid out for each format this template supports. Click one to edit it.</p>
      <div class="sizes" id="sizes"></div>
    </aside>
  </main>`;
}

function tabBtn(id: Tab, ico: IconName, label: string): string {
  return `<button class="tab" role="tab" data-tab="${id}" id="tab-${id}" aria-selected="false">${icon(ico)}<span>${label}</span></button>`;
}

/* ---------- rendering ---------- */

let renderToken = 0;
let lastScene: Scene | undefined;

function input(page = S().page, formatId = S().formatId, time?: number) {
  return {
    template: currentTemplate(S()),
    brand: S().brand,
    data: currentData(S()),
    format: formatId,
    page,
    time,
  };
}

async function renderAll(): Promise<void> {
  const token = ++renderToken;
  const s = S();
  await engine.preload(currentTemplate(s), s.brand, currentData(s));
  if (token !== renderToken) return;
  renderPreview();
  renderPages();
  renderSizes();
}

function renderPreview(time?: number): void {
  const s = S();
  const f = getFormat(s.formatId);
  const wrap = $('#canvas-wrap');
  const availW = Math.max(120, wrap.clientWidth - 32);
  const availH = Math.max(120, wrap.clientHeight - 32);
  const fit = Math.min(availW / f.width, availH / f.height, 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = $<HTMLCanvasElement>('#preview');
  const scene = engine.render(canvas, input(s.page, s.formatId, time), fit * dpr);
  canvas.style.width = `${Math.round(f.width * fit)}px`;
  canvas.style.height = `${Math.round(f.height * fit)}px`;
  canvas.setAttribute('aria-label', `${currentTemplate(s).name}, ${f.label} ${f.width}×${f.height}`);
  const o = $('#safe-overlay');
  o.style.left = `${scene.safe.x * fit}px`;
  o.style.top = `${scene.safe.y * fit}px`;
  o.style.width = `${scene.safe.w * fit}px`;
  o.style.height = `${scene.safe.h * fit}px`;
  o.hidden = !ui.showSafe;
  if (time === undefined) {
    lastScene = scene;
    renderMeta();
  }
}

function renderMeta(): void {
  const s = S();
  const f = getFormat(s.formatId);
  const t = currentTemplate(s);
  const chips = [
    `<span class="pill">${icon('sizes')}${f.width}×${f.height}</span>`,
    `<span class="pill">${icon('layers')}${layoutClass(f.width, f.height)} layout</span>`,
  ];
  if (t.pages.length > 1)
    chips.push(`<span class="pill">${icon('file')}page ${s.page + 1}/${t.pages.length}</span>`);
  const cut = lastScene?.layers.filter((l) => l.truncated).map((l) => l.id) ?? [];
  const fixed = lastScene?.layers.filter((l) => l.contrastAdjusted).map((l) => l.id) ?? [];
  if (cut.length)
    chips.push(
      `<span class="pill pill-warn" title="Shorten the text or pick a roomier format">${icon('alert')}text shortened: ${esc(cut.join(', '))}</span>`,
    );
  if (fixed.length)
    chips.push(
      `<span class="pill pill-info" title="The colour was swapped to the most readable palette colour">${icon('info')}contrast fixed: ${esc(fixed.join(', '))}</span>`,
    );
  if (!cut.length && !fixed.length) chips.push(`<span class="pill pill-ok">${icon('check')}fits</span>`);
  $('#meta').innerHTML = chips.join('');
}

function thumb(canvas: HTMLCanvasElement, page: number, formatId: string, box: number): void {
  const f = getFormat(formatId);
  const fit = Math.min(box / f.width, box / f.height);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  engine.render(canvas, input(page, formatId), fit * dpr);
  canvas.style.width = `${Math.round(f.width * fit)}px`;
  canvas.style.height = `${Math.round(f.height * fit)}px`;
}

function renderPages(): void {
  const s = S();
  const t = currentTemplate(s);
  const host = $('#pages');
  if (t.pages.length < 2) {
    host.innerHTML = '';
    return;
  }
  host.innerHTML = t.pages
    .map(
      (p, i) =>
        `<button class="page-btn" data-page="${i}" aria-pressed="${i === s.page}" aria-label="Page ${i + 1}${p.name ? `: ${esc(p.name)}` : ''}"><canvas></canvas><span>${i + 1}</span></button>`,
    )
    .join('');
  host.querySelectorAll<HTMLButtonElement>('.page-btn').forEach((b, i) => {
    thumb($<HTMLCanvasElement>('canvas', b), i, s.formatId, 64);
  });
}

function renderSizes(): void {
  const s = S();
  const t = currentTemplate(s);
  const host = $('#sizes');
  host.innerHTML = t.formats
    .map((id) => {
      const f = getFormat(id);
      return `<button class="size-card" data-format="${id}" aria-pressed="${id === s.formatId}">
        <span class="size-canvas"><canvas></canvas></span>
        <span class="size-label"><b>${esc(f.label)}</b><small>${f.width}×${f.height}</small></span>
      </button>`;
    })
    .join('');
  host.querySelectorAll<HTMLButtonElement>('.size-card').forEach((b) => {
    thumb(
      $<HTMLCanvasElement>('canvas', b),
      Math.min(s.page, t.pages.length - 1),
      b.dataset.format as string,
      150,
    );
  });
}

function renderFormats(): void {
  const s = S();
  const t = currentTemplate(s);
  $('#formats').innerHTML = t.formats
    .map((id) => {
      const f = getFormat(id);
      return `<button class="chip" role="tab" data-format="${id}" aria-selected="${id === s.formatId}">${esc(f.label)}</button>`;
    })
    .join('');
  const animated = !!t.duration && getFormat(s.formatId).animated !== false;
  $('#play-btn').hidden = !t.duration || !animated;
}

/* ---------- side panel ---------- */

function renderTab(): void {
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((b) => {
    const on = b.dataset.tab === ui.tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const body = $('#tab-body');
  body.setAttribute('aria-labelledby', `tab-${ui.tab}`);
  if (ui.tab === 'brand') body.innerHTML = brandPanel();
  else if (ui.tab === 'templates') {
    body.innerHTML = templatesPanel();
    renderGallery();
  } else if (ui.tab === 'content') body.innerHTML = contentPanel();
  else body.innerHTML = aiPanel();
}

function brandPanel(): string {
  const s = S();
  const b = s.brand;
  const presets = Object.entries(SAMPLE_BRANDS)
    .map(
      ([id, p]) => `<button class="preset" data-preset="${id}" aria-pressed="${s.brandPreset === id}">
        <span class="swatches">${(['primary', 'secondary', 'accent', 'background'] as const)
          .map((k) => `<i style="background:${p.palette[k]}"></i>`)
          .join('')}</span>
        <span>${esc(p.name)}</span></button>`,
    )
    .join('');
  const palette = PALETTE_SLOTS.map(
    (slot) => `<div class="color-row">
      <label class="swatch" style="--c:${b.palette[slot]}" title="Pick ${SLOT_LABEL[slot]}">
        <input type="color" value="${b.palette[slot]}" data-slot="${slot}" aria-label="${SLOT_LABEL[slot]} colour" />
      </label>
      <span class="color-name">${SLOT_LABEL[slot]}</span>
      <input class="hex" value="${b.palette[slot]}" data-hex="${slot}" maxlength="7" spellcheck="false" aria-label="${SLOT_LABEL[slot]} hex" />
    </div>`,
  ).join('');
  const fontRow = (role: 'heading' | 'body') =>
    `<div class="field"><span class="label">${role === 'heading' ? 'Heading font' : 'Body font'}</span>
      <div class="segmented" role="radiogroup" aria-label="${role} font">${FAMILIES.map(
        (f) =>
          `<button role="radio" data-font="${role}:${f}" aria-checked="${b.fonts[role] === f}" style="font-family:'cf-${f}',var(--font)">${FONT_LABELS[f]}</button>`,
      ).join('')}</div></div>`;
  return `
  <section class="group">
    <h3>${icon('brand')}Presets</h3>
    <p class="hint">Three made-up brands to start from. Everything below is editable.</p>
    <div class="presets">${presets}</div>
  </section>
  <section class="group">
    <h3>${icon('text')}Name</h3>
    <input class="input" id="brand-name" value="${esc(b.name)}" maxlength="40" aria-label="Brand name" />
  </section>
  <section class="group">
    <h3>${icon('image')}Logo</h3>
    <div class="logo-box">
      <div class="logo-preview">${
        b.logo
          ? `<img alt="Brand logo" src="${esc(b.logo.src.startsWith('asset:') ? `${import.meta.env.BASE_URL}samples/${b.logo.src.slice(6)}.png` : b.logo.src)}" />`
          : `<span class="muted">No logo: the name is set in the heading font.</span>`
      }</div>
      <div class="row">
        <button class="btn btn-sm" id="logo-upload">${icon('upload')}<span>Upload</span></button>
        <button class="btn btn-sm" id="logo-sample">${icon('image')}<span>Halden logo</span></button>
        ${b.logo ? `<button class="btn btn-sm btn-ghost" id="logo-remove">${icon('close')}<span>Remove</span></button>` : ''}
      </div>
    </div>
  </section>
  <section class="group">
    <h3>${icon('brand')}Palette</h3>
    <div class="palette">${palette}</div>
  </section>
  <section class="group">
    <h3>${icon('text')}Fonts</h3>
    ${fontRow('heading')}${fontRow('body')}
    <p class="hint">Bundled open-licence fonts, so the browser and the server measure text identically.</p>
  </section>
  <section class="group row">
    <button class="btn btn-sm" id="brand-export">${icon('download')}<span>Brand JSON</span></button>
    <button class="btn btn-sm" id="brand-import">${icon('upload')}<span>Import JSON</span></button>
  </section>`;
}

function templatesPanel(): string {
  const s = S();
  return `<section class="group">
    <h3>${icon('grid')}Templates</h3>
    <p class="hint">Each template is JSON: fields, layers and per-layout overrides. It adapts to every size it lists.</p>
    <div class="gallery">${SAMPLE_TEMPLATES.map(
      (t) => `<button class="tpl" data-template="${t.id}" aria-pressed="${t.id === s.templateId}">
        <span class="tpl-canvas"><canvas></canvas></span>
        <span class="tpl-text"><b>${esc(t.name)}</b><small>${esc(t.description)}</small>
        <span class="tpl-tags">${t.pages.length > 1 ? `<em>${t.pages.length} pages</em>` : ''}${
          t.duration ? `<em>animated</em>` : ''
        }<em>${t.formats.length} sizes</em></span></span>
      </button>`,
    ).join('')}</div></section>`;
}

function renderGallery(): void {
  const s = S();
  document.querySelectorAll<HTMLButtonElement>('.tpl').forEach((b) => {
    const t = SAMPLE_TEMPLATES.find((x) => x.id === b.dataset.template) as Template;
    const canvas = $<HTMLCanvasElement>('canvas', b);
    const f = getFormat(t.formats[0] as string);
    const fit = Math.min(88 / f.width, 88 / f.height);
    const data = s.data[t.id];
    void engine.preload(t, s.brand, data).then(() => {
      engine.render(canvas, { template: t, brand: s.brand, data, format: f.id, page: 0 }, fit * 2);
      canvas.style.width = `${Math.round(f.width * fit)}px`;
      canvas.style.height = `${Math.round(f.height * fit)}px`;
    });
  });
}

function imageSrcUrl(src: string): string {
  return src.startsWith('asset:') ? `${import.meta.env.BASE_URL}samples/${src.slice(6)}.png` : src;
}

function contentPanel(): string {
  const s = S();
  const t = currentTemplate(s);
  const data = currentData(s);
  const rows = t.fields
    .map((f) => {
      const v = data[f.key] ?? '';
      if (f.type === 'image')
        return `<div class="field"><span class="label">${esc(f.label)}</span>
        <div class="image-field">
          <img alt="" src="${esc(imageSrcUrl(v))}" />
          <div class="row">
            <button class="btn btn-sm" data-img-upload="${f.key}">${icon('upload')}<span>Upload</span></button>
            <button class="btn btn-sm btn-ghost" data-img-sample="${f.key}">${icon('image')}<span>Photo with backdrop</span></button>
          </div>
        </div></div>`;
      const counter = f.maxLength ? `<small class="count">${v.length}/${f.maxLength}</small>` : '';
      const ctl =
        f.type === 'longtext'
          ? `<textarea class="input" rows="3" data-field="${f.key}" id="f-${f.key}" ${f.maxLength ? `maxlength="${f.maxLength}"` : ''}>${esc(v)}</textarea>`
          : `<input class="input" data-field="${f.key}" id="f-${f.key}" value="${esc(v)}" ${f.maxLength ? `maxlength="${f.maxLength}"` : ''} />`;
      return `<div class="field"><label class="label" for="f-${f.key}">${esc(f.label)}${counter}</label>${ctl}</div>`;
    })
    .join('');
  return `<section class="group">
    <h3>${icon('text')}${esc(t.name)}</h3>
    <p class="hint">${esc(t.description)}</p>
    ${rows}
    <div class="row"><button class="btn btn-sm btn-ghost" id="fields-reset">${icon('reset')}<span>Reset to defaults</span></button></div>
  </section>`;
}

function aiPanel(): string {
  const t = currentTemplate(S());
  const imgField = t.fields.find((f) => f.type === 'image');
  const mode = `<div class="segmented" role="radiogroup" aria-label="AI provider">
      <button role="radio" data-ai-mode="mock" aria-checked="${ui.aiMode === 'mock'}">${icon('wand')}<span>Mock, in browser</span></button>
      <button role="radio" data-ai-mode="fal" aria-checked="${ui.aiMode === 'fal'}">${icon('key')}<span>fal.ai, your key</span></button>
    </div>`;
  const keyState =
    ui.aiMode === 'fal'
      ? `<div class="notice">${icon(ui.falKey ? 'check' : 'info')}<span>${
          ui.falKey
            ? 'Key set for this tab only. It is never stored and only sent to fal.run.'
            : 'Paste your own fal.ai key. Calls go straight from your browser to fal; this site has no backend.'
        }</span><button class="btn btn-sm" id="set-key">${icon('key')}<span>${ui.falKey ? 'Change key' : 'Set key'}</span></button></div>`
      : `<p class="hint">Mock mode runs real pixel operations locally (flood-fill cut-out, seeded backdrop, bilinear upscale) so the flow works without any account.</p>`;
  const tools = imgField
    ? `<div class="ai-tools">
        <button class="tool" data-ai="remove-background" ${ui.busy ? 'disabled' : ''}>${icon('scissors')}<span><b>Remove background</b><small>Cut the product out of a flat backdrop</small></span></button>
        <button class="tool" data-ai="upscale" ${ui.busy ? 'disabled' : ''}>${icon('expand')}<span><b>Upscale 2×</b><small>Sharper image for large formats</small></span></button>
        <div class="tool tool-form">
          ${icon('sparkles')}
          <span><b>New backdrop</b><small>Generate a scene and place the image on it</small>
          <span class="row"><input class="input" id="bg-prompt" value="warm linen, soft morning light" aria-label="Backdrop prompt" maxlength="120" />
          <button class="btn btn-sm" data-ai="generate-background" ${ui.busy ? 'disabled' : ''}>${icon('wand')}<span>Generate</span></button></span></span>
        </div>
      </div>
      <p class="hint">Target: <b>${esc(imgField.label)}</b>. Each result is one undo step.</p>`
    : `<div class="notice">${icon('info')}<span>This template has no image field. Pick “Product post”, “Launch carousel”, “Promo banner” or “YouTube thumbnail”.</span></div>`;
  const log = ui.aiLog.length
    ? `<ul class="ai-log">${ui.aiLog
        .slice(-6)
        .reverse()
        .map(
          (l) =>
            `<li class="${l.ok ? 'ok' : 'fail'}">${icon(l.ok ? 'check' : 'alert')}<span><b>${esc(l.op.charAt(0).toUpperCase() + l.op.slice(1).replace(/-/g, ' '))}</b><small>${esc(l.provider)} · ${l.ms} ms · ${esc(l.note)}</small></span></li>`,
        )
        .join('')}</ul>`
    : '';
  return `<section class="group"><h3>${icon('sparkles')}AI tools</h3>${mode}${keyState}</section>
    <section class="group">${tools}</section>
    ${log ? `<section class="group"><h3>${icon('layers')}Recent jobs</h3>${log}</section>` : ''}`;
}

/* ---------- AI ---------- */

async function runAi(op: AiOp): Promise<void> {
  const s = S();
  const t = currentTemplate(s);
  const field = t.fields.find((f) => f.type === 'image');
  if (!field || ui.busy) return;
  const src = currentData(s)[field.key] ?? '';
  const prompt = document.querySelector<HTMLInputElement>('#bg-prompt')?.value ?? '';
  ui.busy = true;
  renderTab();
  const t0 = performance.now();
  const provider = ui.aiMode === 'fal' ? 'fal.ai' : 'mock';
  try {
    let out: string;
    if (ui.aiMode === 'fal') {
      if (!ui.falKey) throw new Error('set your fal key first');
      const img = await toRgba(src, engine.images);
      const dataUrl = await rgbaToDataUrl(img);
      const resultUrl = await runFal(ui.falKey, {
        op,
        imageDataUrl: dataUrl,
        prompt,
        width: 1024,
        height: 1280,
      });
      const res = await fetch(resultUrl);
      const blob = await res.blob();
      out = await readDataUrl(blob);
      if (op === 'generate-background') {
        const back = await toRgba(out, engine.images);
        out = await rgbaToDataUrl(composite(back, img));
      }
    } else {
      const img = await toRgba(src, engine.images);
      await new Promise((r) => setTimeout(r, 30));
      if (op === 'remove-background') out = await rgbaToDataUrl(mockOps.removeBackground(img));
      else if (op === 'upscale') {
        if (img.width * img.height > 1_600_000) throw new Error('image is already large; upscale skipped');
        out = await rgbaToDataUrl(mockOps.upscale(img, 2));
      } else {
        const p = s.brand.palette;
        const back = mockOps.generateBackground(prompt || 'backdrop', 800, 1000, [
          p.background,
          p.secondary,
          p.primary,
        ]);
        out = await rgbaToDataUrl(composite(back, img));
      }
    }
    commit(setField(S(), field.key, out));
    const ms = Math.round(performance.now() - t0);
    ui.aiLog.push({
      op,
      provider,
      ms,
      ok: true,
      note: provider === 'mock' ? 'cost $0.00' : 'billed to your fal account',
    });
    toast(`${op.replace(/-/g, ' ')} done`, 'ok');
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    const msg = e instanceof Error ? e.message : String(e);
    ui.aiLog.push({ op, provider, ms, ok: false, note: msg });
    toast(msg, 'warn', 4500);
  } finally {
    ui.busy = false;
    if (ui.tab === 'ai') renderTab();
  }
}

function keyDialog(): void {
  const m = modal({
    title: 'fal.ai key',
    iconName: 'key',
    html: `<p>Paste a key from your fal.ai dashboard. It stays in this tab’s memory, is never saved and is only sent to <code>fal.run</code>. Each call is billed to your account.</p>
      <label class="label" for="fal-key">Key</label>
      <input class="input" id="fal-key" type="password" autocomplete="off" spellcheck="false" placeholder="key-id:secret" />
      <p class="field-error" id="fal-err" hidden></p>
      <div class="row end"><button class="btn btn-ghost" data-close-btn>Cancel</button><button class="btn btn-primary" id="fal-save">${icon('check')}<span>Use key</span></button></div>`,
  });
  m.body.querySelector('[data-close-btn]')?.addEventListener('click', () => m.close());
  const save = () => {
    const v = $<HTMLInputElement>('#fal-key', m.body).value.trim();
    if (!looksLikeFalKey(v)) {
      const err = $('#fal-err', m.body);
      err.textContent = 'That does not look like a fal key (expected “id:secret”).';
      err.hidden = false;
      return;
    }
    ui.falKey = v;
    m.close();
    renderTab();
    toast('Key set for this tab', 'ok');
  };
  $('#fal-save', m.body).addEventListener('click', save);
  $('#fal-key', m.body).addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') save();
  });
}

/* ---------- export ---------- */

const EXT: Record<ImageType, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

function exportDialog(): void {
  const s = S();
  const t = currentTemplate(s);
  const f = getFormat(s.formatId);
  const multi = t.pages.length > 1;
  const canVideo = !!t.duration && f.animated !== false;
  let type: ImageType = 'png';
  type Scope = 'page' | 'pages' | 'sizes' | 'pdf' | 'webm';
  let scope: Scope = f.pdf ? 'pdf' : multi ? 'pages' : 'page';
  const scopes: Array<[Scope, IconName, string, string]> = [
    ['page', 'image', 'This page', `${f.width}×${f.height}`],
  ];
  if (multi) scopes.push(['pages', 'zip', 'All pages', `${t.pages.length} images in a ZIP`]);
  if (multi || f.pdf) scopes.push(['pdf', 'file', 'PDF document', 'One page per slide']);
  scopes.push(['sizes', 'sizes', 'Every size', `${t.formats.length} formats in a ZIP`]);
  if (canVideo) scopes.push(['webm', 'film', 'WebM clip', `${t.duration ?? 0}s animation`]);
  const m = modal({
    title: 'Export',
    iconName: 'download',
    html: `<p class="hint">${esc(t.name)} · ${esc(f.label)}</p>
      <span class="label">What</span>
      <div class="choice-grid" role="radiogroup" aria-label="Export scope">${scopes
        .map(
          ([id, ico, label, sub]) =>
            `<button role="radio" class="choice" data-scope="${id}" aria-checked="${id === scope}">${icon(ico)}<span><b>${label}</b><small>${sub}</small></span></button>`,
        )
        .join('')}</div>
      <div id="type-row"><span class="label">Image type</span>
      <div class="segmented" role="radiogroup" aria-label="Image type">${(['png', 'jpeg', 'webp'] as const)
        .map(
          (x) =>
            `<button role="radio" data-type="${x}" aria-checked="${x === type}">${x.toUpperCase()}</button>`,
        )
        .join('')}</div></div>
      <div class="progress" id="ex-progress" hidden><div class="bar"><i></i></div><small></small></div>
      <div class="row end"><button class="btn btn-ghost" data-close-btn>Cancel</button><button class="btn btn-primary" id="ex-go">${icon('download')}<span>Download</span></button></div>`,
  });
  const sync = () => {
    m.body
      .querySelectorAll<HTMLElement>('[data-scope]')
      .forEach((b) => b.setAttribute('aria-checked', String(b.dataset.scope === scope)));
    m.body
      .querySelectorAll<HTMLElement>('[data-type]')
      .forEach((b) => b.setAttribute('aria-checked', String(b.dataset.type === type)));
    $('#type-row', m.body).hidden = scope === 'pdf' || scope === 'webm';
  };
  sync();
  m.body.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-scope],[data-type],[data-close-btn]');
    if (!el) return;
    if (el.dataset.scope) scope = el.dataset.scope as Scope;
    if (el.dataset.type) type = el.dataset.type as ImageType;
    if (el.hasAttribute('data-close-btn')) m.close();
    sync();
  });
  $('#ex-go', m.body).addEventListener('click', async () => {
    const go = $<HTMLButtonElement>('#ex-go', m.body);
    go.disabled = true;
    const prog = $('#ex-progress', m.body);
    prog.hidden = false;
    const setProg = (done: number, total: number, label: string) => {
      ($('.bar i', prog) as HTMLElement).style.width = `${Math.round((done / total) * 100)}%`;
      $('small', prog).textContent = label;
    };
    try {
      const base = `${slug(s.brand.name)}-${t.id}`;
      await engine.preload(t, s.brand, currentData(s));
      if (scope === 'page') {
        setProg(0, 1, 'Rendering…');
        const bytes = await engine.bytes(input(s.page), type);
        download(bytes, `${base}-${f.id}${multi ? `-${s.page + 1}` : ''}.${EXT[type]}`, `image/${type}`);
      } else if (scope === 'pdf') {
        setProg(0, 1, 'Rendering pages…');
        const pdf = await engine.pdf(input(0), `${s.brand.name} – ${t.name}`);
        download(pdf, `${base}-${f.id}.pdf`, 'application/pdf');
      } else if (scope === 'webm') {
        setProg(0, 1, `Recording ${t.duration}s…`);
        const blob = await engine.webm(input(0), t.duration as number);
        download(blob, `${base}-${f.id}.webm`);
      } else {
        const jobs =
          scope === 'pages'
            ? t.pages.map((_, i) => ({ fmt: f.id, page: i }))
            : t.formats.flatMap((fmt) => t.pages.map((_, i) => ({ fmt, page: i })));
        const entries = [];
        for (const [i, j] of jobs.entries()) {
          setProg(i, jobs.length, `${i + 1} / ${jobs.length}`);
          const data = await engine.bytes(input(j.page, j.fmt), type);
          const name = t.pages.length > 1 ? `${j.fmt}/${j.page + 1}` : j.fmt;
          entries.push({ name: `${name}.${EXT[type]}`, data });
          await new Promise((r) => setTimeout(r, 0));
        }
        download(zipBlob(entries), `${base}-${scope}.zip`);
      }
      m.close();
      toast('Export ready', 'ok');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'warn', 5000);
      go.disabled = false;
      prog.hidden = true;
    }
  });
}

/* ---------- batch ---------- */

function batchDialog(): void {
  const s = S();
  const t = currentTemplate(s);
  let table: CsvTable | undefined;
  let source = '';
  let formats = new Set([s.formatId]);
  let type: ImageType = 'png';
  let report: BatchReport | undefined;
  let error = '';
  const sample = sampleCsv(t.id);
  const m = modal({ title: 'Batch from CSV', iconName: 'table', wide: true, html: '' });
  const plan = () => {
    report = undefined;
    error = '';
    if (!table) return;
    try {
      report = planBatch(t, table, [...formats], EXT[type]);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  };
  const draw = () => {
    plan();
    const warn = [
      report?.missing.length ? `Not in the CSV, defaults used: <b>${esc(report.missing.join(', '))}</b>` : '',
      report?.unused.length ? `Ignored columns: <b>${esc(report.unused.join(', '))}</b>` : '',
      report?.skipped.length ? `${report.skipped.length} empty row(s) skipped` : '',
    ].filter(Boolean);
    m.body.innerHTML = `
      <p class="hint">One creative per CSV row, for every size you pick. Columns are matched to field keys: <code>${esc(
        t.fields.map((f) => f.key).join(', '),
      )}</code>.</p>
      <div class="row">
        <button class="btn" id="csv-pick">${icon('upload')}<span>Choose CSV</span></button>
        ${sample ? `<button class="btn" id="csv-sample">${icon('table')}<span>Use sample (10 rows)</span></button>` : ''}
        <button class="btn btn-ghost" id="csv-starter">${icon('download')}<span>Starter CSV</span></button>
      </div>
      ${
        table
          ? `<div class="notice">${icon('check')}<span><b>${esc(source)}</b>: ${table.rows.length} rows, columns ${esc(table.headers.join(', '))}</span></div>`
          : `<div class="drop" id="csv-drop">${icon('table')}<span>Drop a .csv file here</span></div>`
      }
      ${warn.map((w) => `<div class="notice notice-warn">${icon('info')}<span>${w}</span></div>`).join('')}
      ${error ? `<div class="notice notice-warn">${icon('alert')}<span>${esc(error)}</span></div>` : ''}
      <span class="label">Sizes</span>
      <div class="toggles">${t.formats
        .map((id) => {
          const f = getFormat(id);
          return `<button class="toggle-chip" data-bfmt="${id}" aria-pressed="${formats.has(id)}">${icon('check')}<span>${esc(f.label)}</span></button>`;
        })
        .join('')}</div>
      <span class="label">Image type</span>
      <div class="segmented" role="radiogroup" aria-label="Image type">${(['png', 'jpeg', 'webp'] as const)
        .map(
          (x) =>
            `<button role="radio" data-btype="${x}" aria-checked="${x === type}">${x.toUpperCase()}</button>`,
        )
        .join('')}</div>
      <div class="progress" id="b-progress" hidden><div class="bar"><i></i></div><small></small></div>
      <div class="batch-grid" id="b-grid"></div>
      <div class="row end"><button class="btn btn-ghost" data-close-btn>Close</button>
      <button class="btn btn-primary" id="b-go" ${report?.items.length ? '' : 'disabled'}>${icon('zip')}<span>Render ${
        report?.items.length ?? 0
      } creatives</span></button></div>`;
    const drop = m.body.querySelector<HTMLElement>('#csv-drop');
    drop?.addEventListener('dragover', (e) => {
      e.preventDefault();
      drop.classList.add('over');
    });
    drop?.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop?.addEventListener('drop', async (e) => {
      e.preventDefault();
      const file = e.dataTransfer?.files[0];
      if (file) load(await file.text(), file.name);
    });
  };
  const load = (text: string, name: string) => {
    try {
      table = parseCsv(text);
      source = name;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'warn');
    }
    draw();
  };
  draw();
  m.body.addEventListener('click', async (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!el) return;
    if (el.id === 'csv-pick') {
      const file = await pickFile('.csv,text/csv');
      if (file) load(await file.text(), file.name);
    } else if (el.id === 'csv-sample' && sample) load(sample, 'sample.csv');
    else if (el.id === 'csv-starter') {
      const rows = sampleCsvRows(t);
      download(
        new Blob(
          [
            toCsv(
              t.fields.map((f) => f.key),
              rows,
            ),
          ],
          { type: 'text/csv' },
        ),
        `${t.id}.csv`,
      );
    } else if (el.dataset.bfmt) {
      const id = el.dataset.bfmt;
      formats = new Set(formats);
      if (formats.has(id)) formats.delete(id);
      else formats.add(id);
      draw();
    } else if (el.dataset.btype) {
      type = el.dataset.btype as ImageType;
      draw();
    } else if (el.hasAttribute('data-close-btn')) m.close();
    else if (el.id === 'b-go' && report) await runBatch(report, type, m.body);
  });
}

async function runBatch(report: BatchReport, type: ImageType, body: HTMLElement): Promise<void> {
  const s = S();
  const t = currentTemplate(s);
  const go = $<HTMLButtonElement>('#b-go', body);
  go.disabled = true;
  body
    .querySelectorAll<HTMLButtonElement>('[data-bfmt],[data-btype],#csv-pick,#csv-sample')
    .forEach((b) => (b.disabled = true));
  const prog = $('#b-progress', body);
  prog.hidden = false;
  const grid = $('#b-grid', body);
  const entries = [];
  const t0 = performance.now();
  for (const [i, item] of report.items.entries()) {
    await engine.preload(t, s.brand, item.data);
    const inp = { template: t, brand: s.brand, data: item.data, format: item.formatId, page: item.page };
    entries.push({ name: item.path, data: await engine.bytes(inp, type) });
    if (i < 24) {
      const cell = document.createElement('figure');
      cell.className = 'batch-cell';
      const c = document.createElement('canvas');
      const f = getFormat(item.formatId);
      const fit = Math.min(110 / f.width, 110 / f.height);
      engine.render(c, inp, fit * 2);
      c.style.width = `${Math.round(f.width * fit)}px`;
      c.style.height = `${Math.round(f.height * fit)}px`;
      cell.append(c);
      const cap = document.createElement('figcaption');
      cap.textContent = item.path.split('/').pop() as string;
      cell.append(cap);
      grid.append(cell);
    }
    ($('.bar i', prog) as HTMLElement).style.width = `${Math.round(((i + 1) / report.items.length) * 100)}%`;
    $('small', prog).textContent = `${i + 1} / ${report.items.length}`;
    await new Promise((r) => setTimeout(r, 0));
  }
  const ms = Math.round(performance.now() - t0);
  const blob = zipBlob(entries);
  const name = `${slug(s.brand.name)}-${t.id}-batch.zip`;
  download(blob, name);
  $('small', prog).textContent = `${entries.length} creatives in ${(ms / 1000).toFixed(1)} s · ${name}`;
  go.disabled = false;
  go.innerHTML = `${icon('download')}<span>Download ZIP again</span>`;
  go.id = 'b-again';
  go.onclick = () => download(blob, name);
  toast(`${entries.length} creatives exported`, 'ok');
}

/* ---------- help ---------- */

function helpDialog(): void {
  modal({
    title: 'Keyboard shortcuts',
    iconName: 'keyboard',
    html: `<table class="keys"><tbody>${SHORTCUTS.map(
      (k) =>
        `<tr><td>${k.keys
          .split(' ')
          .map((x) => (x === '/' ? '/' : `<kbd>${esc(x)}</kbd>`))
          .join(' ')}</td><td>${esc(k.label)}</td></tr>`,
    ).join('')}</tbody></table>`,
  });
}

/* ---------- wiring ---------- */

function run(cmd: Command): void {
  const s = S();
  switch (cmd) {
    case 'undo':
      history.undo();
      break;
    case 'redo':
      history.redo();
      break;
    case 'export':
      exportDialog();
      break;
    case 'batch':
      batchDialog();
      break;
    case 'help':
      helpDialog();
      break;
    case 'theme':
      toggleTheme();
      break;
    case 'next-page':
      history.replace(selectPage(s, s.page + 1));
      break;
    case 'prev-page':
      history.replace(selectPage(s, s.page - 1));
      break;
    case 'close':
      closeModal();
      break;
  }
}

function bind(): void {
  $('#undo-btn').addEventListener('click', () => run('undo'));
  $('#redo-btn').addEventListener('click', () => run('redo'));
  $('#theme-btn').addEventListener('click', () => run('theme'));
  $('#help-btn').addEventListener('click', () => run('help'));
  $('#export-btn').addEventListener('click', () => run('export'));
  $('#batch-btn').addEventListener('click', () => run('batch'));
  $('#safe-btn').addEventListener('click', () => {
    ui.showSafe = !ui.showSafe;
    $('#safe-btn').setAttribute('aria-pressed', String(ui.showSafe));
    $('#safe-overlay').hidden = !ui.showSafe;
  });
  $('#play-btn').addEventListener('click', togglePlay);

  $('#formats').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-format]');
    if (b) history.replace(selectFormat(S(), b.dataset.format as string));
  });
  $('#sizes').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-format]');
    if (b) history.replace(selectFormat(S(), b.dataset.format as string));
  });
  $('#pages').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-page]');
    if (b) history.replace(selectPage(S(), Number(b.dataset.page)));
  });
  document.querySelector('.tabs')?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
    if (!b) return;
    ui.tab = b.dataset.tab as Tab;
    renderTab();
  });
  document.querySelector('.tabs')?.addEventListener('keydown', (e) => {
    const k = (e as KeyboardEvent).key;
    if (k !== 'ArrowRight' && k !== 'ArrowLeft') return;
    const order: Tab[] = ['brand', 'templates', 'content', 'ai'];
    const i = order.indexOf(ui.tab);
    ui.tab = order[(i + (k === 'ArrowRight' ? 1 : order.length - 1)) % order.length] as Tab;
    renderTab();
    $<HTMLButtonElement>(`#tab-${ui.tab}`).focus();
  });

  const body = $('#tab-body');
  body.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.field) {
      commit(setField(S(), el.dataset.field, el.value), `field:${el.dataset.field}`);
      const count = el.closest('.field')?.querySelector('.count');
      if (count && el.maxLength > 0) count.textContent = `${el.value.length}/${el.maxLength}`;
    } else if (el.dataset.slot) {
      commit(setPalette(S(), el.dataset.slot as PaletteSlot, el.value), `palette:${el.dataset.slot}`);
      const hex = body.querySelector<HTMLInputElement>(`[data-hex="${el.dataset.slot}"]`);
      if (hex) hex.value = el.value;
      (el.parentElement as HTMLElement).style.setProperty('--c', el.value);
    } else if (el.dataset.hex) {
      const v = el.value.trim();
      if (/^#[0-9a-f]{6}$/i.test(v)) {
        commit(setPalette(S(), el.dataset.hex as PaletteSlot, v), `palette:${el.dataset.hex}`);
        const sw = body.querySelector<HTMLInputElement>(`[data-slot="${el.dataset.hex}"]`);
        if (sw) {
          sw.value = v.toLowerCase();
          (sw.parentElement as HTMLElement).style.setProperty('--c', v);
        }
      }
    } else if (el.id === 'brand-name') {
      commit(setBrand(S(), { name: el.value || ' ' }), 'brand-name');
    }
  });
  body.addEventListener('click', async (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!el) return;
    const s = S();
    if (el.dataset.preset) {
      commit(applyPreset(s, el.dataset.preset));
      renderTab();
    } else if (el.dataset.font) {
      const [role, fam] = el.dataset.font.split(':') as ['heading' | 'body', FontFamily];
      commit(setBrand(s, { fonts: { ...s.brand.fonts, [role]: fam } }));
      renderTab();
    } else if (el.id === 'logo-upload') {
      const file = await pickFile('image/png,image/jpeg,image/webp');
      if (!file) return;
      if (file.size > 2_000_000) return toast('Logo must be under 2 MB', 'warn');
      const src = await readDataUrl(file);
      const bmp = await createImageBitmap(file);
      engine.images.set(src, bmp);
      commit(setBrand(S(), { logo: { src, width: bmp.width, height: bmp.height } }));
      renderTab();
      toast('Logo added', 'ok');
    } else if (el.id === 'logo-sample') {
      commit(setBrand(s, { logo: SAMPLE_LOGO }));
      renderTab();
    } else if (el.id === 'logo-remove') {
      const brand = { ...s.brand };
      delete brand.logo;
      commit({ ...s, brand });
      renderTab();
    } else if (el.id === 'brand-export') {
      download(
        new Blob([brandToJson(s.brand)], { type: 'application/json' }),
        `${slug(s.brand.name)}.brand.json`,
      );
    } else if (el.id === 'brand-import') {
      const file = await pickFile('application/json,.json');
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text()) as unknown;
        const issues = validateBrandKit(parsed);
        if (issues.length) throw new Error(`${issues[0]?.path}: ${issues[0]?.message}`);
        commit({ ...s, brand: parsed as BrandKit, brandPreset: '' });
        renderTab();
        toast('Brand kit imported', 'ok');
      } catch (err) {
        toast(`Not a brand kit: ${err instanceof Error ? err.message : String(err)}`, 'warn', 5000);
      }
    } else if (el.dataset.template) {
      commit(selectTemplate(s, el.dataset.template));
      ui.tab = 'content';
      renderTab();
    } else if (el.dataset.imgUpload) {
      const file = await pickFile('image/png,image/jpeg,image/webp');
      if (!file) return;
      if (file.size > 8_000_000) return toast('Image must be under 8 MB', 'warn');
      const src = await readDataUrl(file);
      engine.images.set(src, await createImageBitmap(file));
      commit(setField(S(), el.dataset.imgUpload, src));
      renderTab();
    } else if (el.dataset.imgSample) {
      commit(setField(s, el.dataset.imgSample, 'asset:product'));
      renderTab();
      toast('Photo with backdrop loaded. Try “Remove background” in AI tools.', 'info', 4500);
    } else if (el.id === 'fields-reset') {
      commit(resetFields(s));
      renderTab();
    } else if (el.dataset.aiMode) {
      ui.aiMode = el.dataset.aiMode as 'mock' | 'fal';
      renderTab();
    } else if (el.id === 'set-key') keyDialog();
    else if (el.dataset.ai) await runAi(el.dataset.ai as AiOp);
  });

  window.addEventListener('keydown', (e) => {
    const tgt = e.target as HTMLElement;
    const typing = tgt.matches('input, textarea, [contenteditable="true"]');
    const cmd = commandFor({ ...e, key: e.key, typing });
    if (!cmd) return;
    if (isModalOpen() && cmd !== 'close') return;
    if ((cmd === 'undo' || cmd === 'redo') && typing && tgt.matches('input[type="password"]')) return;
    e.preventDefault();
    run(cmd);
  });

  // The preview fits its box; the box changes with the window and with the footer content.
  let lastBox = '';
  let resizeFrame = 0;
  new ResizeObserver(() => {
    const w = $('#canvas-wrap');
    const box = `${w.clientWidth}x${w.clientHeight}`;
    if (box === lastBox) return;
    lastBox = box;
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      if (!ui.playing) renderPreview();
    });
  }).observe($('#canvas-wrap'));

  history.subscribe(() => {
    syncHistoryButtons();
    renderFormats();
    void renderAll();
    // Keep side panels in step after undo/redo without stealing focus from inputs.
    const active = document.activeElement as HTMLElement | null;
    if (!active?.closest('#tab-body') && ui.tab !== 'ai') renderTab();
  });
}

function syncHistoryButtons(): void {
  $<HTMLButtonElement>('#undo-btn').disabled = !history.canUndo;
  $<HTMLButtonElement>('#redo-btn').disabled = !history.canRedo;
}

let playFrame = 0;
function togglePlay(): void {
  ui.playing = !ui.playing;
  const btn = $('#play-btn');
  btn.innerHTML = icon(ui.playing ? 'pause' : 'play');
  btn.setAttribute('aria-label', ui.playing ? 'Pause animation' : 'Play animation');
  if (!ui.playing) {
    cancelAnimationFrame(playFrame);
    renderPreview();
    return;
  }
  const t0 = performance.now();
  const dur = currentTemplate(S()).duration ?? 0;
  const loop = () => {
    if (!ui.playing || !currentTemplate(S()).duration) {
      ui.playing = true;
      togglePlay();
      return;
    }
    const t = ((performance.now() - t0) / 1000) % (dur + 1);
    renderPreview(Math.min(t, dur));
    playFrame = requestAnimationFrame(loop);
  };
  playFrame = requestAnimationFrame(loop);
}

/* ---------- boot ---------- */

async function boot(): Promise<void> {
  shell();
  applyTheme(initialTheme());
  $('#tab-body').innerHTML = `<div class="loading">${icon('mark')}<span>Loading fonts…</span></div>`;
  try {
    engine = await Engine.create();
  } catch (e) {
    $('#tab-body').innerHTML = `<div class="notice notice-warn">${icon('alert')}<span>Could not start: ${esc(
      e instanceof Error ? e.message : String(e),
    )}</span></div>`;
    return;
  }
  bind();
  syncHistoryButtons();
  renderFormats();
  renderTab();
  await renderAll();
  document.documentElement.dataset.ready = 'true';
  // Test hook: lets the e2e suite compare browser output with the server renderer.
  (globalThis as unknown as { creativeForgeStudio: unknown }).creativeForgeStudio = {
    state: () => S(),
    exportPng: async (page = S().page, format = S().formatId) => {
      await engine.preload(currentTemplate(S()), S().brand, currentData(S()));
      const bytes = await engine.bytes(input(page, format), 'png');
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    },
  };
}

void boot();
