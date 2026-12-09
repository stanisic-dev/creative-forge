/**
 * Entry bundled into dist-harness/harness.js and injected into headless Chromium by the
 * server renderer. It uses exactly the same modules the studio uses in the browser.
 */
import type { FontSet } from './fonts.ts';
import {
  ImageStore,
  canvasBytes,
  loadFonts,
  renderInto,
  type ImageType,
  type RenderInput,
} from './browser.ts';

let fonts: FontSet | undefined;
const images = new ImageStore();

const b64 = (s: string): ArrayBuffer => {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
};

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const api = {
  async init(fontFiles: Record<string, string>): Promise<number> {
    fonts = await loadFonts(async (file) => {
      const data = fontFiles[file];
      if (!data) throw new Error(`missing font ${file}`);
      return b64(data);
    });
    return fonts.size;
  },
  async image(src: string, dataUrl: string): Promise<boolean> {
    const blob = await (await fetch(dataUrl)).blob();
    images.set(src, await createImageBitmap(blob));
    return true;
  },
  async render(
    input: RenderInput,
    type: ImageType,
    quality: number,
  ): Promise<{ data: string; truncated: string[] }> {
    if (!fonts) throw new Error('call init() first');
    const canvas = document.createElement('canvas');
    const scene = renderInto(canvas, input, fonts, images);
    const bytes = await canvasBytes(canvas, type, quality);
    return { data: toB64(bytes), truncated: scene.layers.filter((l) => l.truncated).map((l) => l.id) };
  },
};

(globalThis as unknown as { creativeForge: typeof api }).creativeForge = api;
