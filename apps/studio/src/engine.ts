import { generateBackground, removeBackground, upscale, type Rgba8 } from '@creative-forge/pipeline/ops';
import { imageSources, writePdf, zip, type FontSet, type Scene, type ZipEntry } from '@creative-forge/render';
import {
  canvasBytes,
  fetchFont,
  ImageStore,
  loadFonts,
  renderInto,
  type ImageType,
  type RenderInput,
} from '@creative-forge/render/browser';
import { getFormat, type BrandKit, type DataRow, type Template } from '@creative-forge/schema';

const fontUrls = import.meta.glob('../../../packages/render/fonts/*.ttf', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const BASE = import.meta.env.BASE_URL;

export function assetUrl(src: string): string {
  return src.startsWith('asset:') ? `${BASE}samples/${src.slice(6)}.png` : src;
}

export class Engine {
  readonly images = new ImageStore(assetUrl);
  private constructor(readonly fonts: FontSet) {}

  static async create(): Promise<Engine> {
    const byFile = new Map(Object.entries(fontUrls).map(([path, url]) => [path.split('/').pop(), url]));
    const fonts = await loadFonts(
      fetchFont((file) => {
        const url = byFile.get(file);
        if (!url) throw new Error(`font ${file} is not bundled`);
        return url;
      }),
    );
    return new Engine(fonts);
  }

  async preload(template: Template, brand: BrandKit, data?: DataRow): Promise<void> {
    await Promise.all(imageSources(template, brand, data).map((s) => this.images.load(s)));
  }

  render(canvas: HTMLCanvasElement | OffscreenCanvas, input: RenderInput, scale = 1): Scene {
    return renderInto(canvas, input, this.fonts, this.images, scale);
  }

  /** Full-size bytes of one page. Same code path as the server harness. */
  async bytes(input: RenderInput, type: ImageType, quality = 0.92): Promise<Uint8Array> {
    const canvas = new OffscreenCanvas(1, 1);
    this.render(canvas, input, 1);
    return canvasBytes(canvas, type, quality);
  }

  async pdf(input: Omit<RenderInput, 'page'>, title: string): Promise<Uint8Array> {
    const pages = [];
    const f = getFormat(typeof input.format === 'string' ? input.format : input.format.id);
    for (let page = 0; page < input.template.pages.length; page++) {
      const jpeg = await this.bytes({ ...input, page }, 'jpeg', 0.9);
      pages.push({ jpeg, width: f.width, height: f.height });
    }
    return writePdf(pages, { title });
  }

  /**
   * Records an animated creative to WebM in real time with MediaRecorder. (The server
   * renders MP4/WebM frame-exactly through ffmpeg; this is the in-browser equivalent.)
   */
  async webm(input: RenderInput, duration: number, fps = 30): Promise<Blob> {
    const canvas = document.createElement('canvas');
    this.render(canvas, { ...input, time: 0 }, 1);
    const stream = canvas.captureStream(fps);
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m),
    );
    if (!mime) throw new Error('this browser cannot record WebM');
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise<void>((ok) => (rec.onstop = () => ok()));
    rec.start();
    const t0 = performance.now();
    await new Promise<void>((ok) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        this.render(canvas, { ...input, time: Math.min(t, duration) }, 1);
        if (t < duration + 0.3) requestAnimationFrame(tick);
        else ok();
      };
      requestAnimationFrame(tick);
    });
    rec.stop();
    await done;
    for (const t of stream.getTracks()) t.stop();
    return new Blob(chunks, { type: 'video/webm' });
  }
}

export function zipBlob(entries: ZipEntry[]): Blob {
  return new Blob([zip(entries) as BlobPart], { type: 'application/zip' });
}

/* ---------- pixels for the AI tools ---------- */

export async function toRgba(src: string, images: ImageStore): Promise<Rgba8> {
  const bmp = await images.load(src);
  if (!bmp) throw new Error('the image could not be loaded');
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { width: d.width, height: d.height, data: d.data };
}

export async function rgbaToDataUrl(img: Rgba8): Promise<string> {
  const c = new OffscreenCanvas(img.width, img.height);
  const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' });
  return new Promise((ok) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.readAsDataURL(blob);
  });
}

/** Places a (cut-out) image on a backdrop, centred, keeping its aspect. */
export function composite(back: Rgba8, front: Rgba8): Rgba8 {
  const c = new OffscreenCanvas(back.width, back.height);
  const ctx = c.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(back.data), back.width, back.height), 0, 0);
  const f = new OffscreenCanvas(front.width, front.height);
  (f.getContext('2d') as OffscreenCanvasRenderingContext2D).putImageData(
    new ImageData(new Uint8ClampedArray(front.data), front.width, front.height),
    0,
    0,
  );
  const s = Math.min((back.width * 0.86) / front.width, (back.height * 0.86) / front.height);
  const w = front.width * s;
  const h = front.height * s;
  ctx.drawImage(f, (back.width - w) / 2, (back.height - h) / 2, w, h);
  const d = ctx.getImageData(0, 0, back.width, back.height);
  return { width: d.width, height: d.height, data: d.data };
}

export const mockOps = { removeBackground, upscale, generateBackground };
