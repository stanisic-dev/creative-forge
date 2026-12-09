import { FONT_FACES, type FontSet } from './fonts.ts';
import { buildScene, type BuildOptions } from './layout.ts';
import { paintScene } from './paint.ts';
import type { Scene } from './scene.ts';
import { parseTtf, type FontMetrics } from './ttf.ts';

type FontHost = { fonts: FontFaceSet };

/** `document.fonts` on a page, `self.fonts` in a worker. */
function defaultFontHost(): FontHost {
  const g = globalThis as unknown as { document?: FontHost } & Partial<FontHost>;
  if (g.document?.fonts) return g.document;
  if (g.fonts) return g as FontHost;
  throw new Error('no FontFaceSet in this context');
}

/**
 * Loads the bundled faces once: the same bytes feed both the FontFace (for drawing)
 * and the metrics reader (for layout), so the two can never disagree.
 */
export async function loadFonts(
  source: (file: string) => Promise<ArrayBuffer>,
  host: FontHost = defaultFontHost(),
): Promise<FontSet> {
  const metrics = new Map<string, FontMetrics>();
  await Promise.all(
    FONT_FACES.map(async (face) => {
      const bytes = await source(face.file);
      metrics.set(face.key, parseTtf(bytes));
      const ff = new FontFace(face.css, bytes, { weight: String(face.weight) });
      await ff.load();
      host.fonts.add(ff);
    }),
  );
  return metrics;
}

export const fetchFont =
  (urlFor: (file: string) => string) =>
  async (file: string): Promise<ArrayBuffer> => {
    const res = await fetch(urlFor(file));
    if (!res.ok) throw new Error(`font ${file}: HTTP ${res.status}`);
    return res.arrayBuffer();
  };

/** Decoded images keyed by template source (`asset:…`, data URL or URL). */
export class ImageStore {
  private readonly images = new Map<string, ImageBitmap>();
  private readonly pending = new Map<string, Promise<ImageBitmap | undefined>>();

  constructor(private readonly resolve: (src: string) => string = (s) => s) {}

  async load(src: string): Promise<ImageBitmap | undefined> {
    const have = this.images.get(src);
    if (have) return have;
    let p = this.pending.get(src);
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(this.resolve(src));
          if (!res.ok) return undefined;
          const bmp = await createImageBitmap(await res.blob());
          this.images.set(src, bmp);
          return bmp;
        } catch {
          return undefined;
        } finally {
          this.pending.delete(src);
        }
      })();
      this.pending.set(src, p);
    }
    return p;
  }

  set(src: string, bmp: ImageBitmap): void {
    this.images.set(src, bmp);
  }

  get = (src: string): ImageBitmap | undefined => this.images.get(src);

  size = (src: string) => {
    const b = this.images.get(src);
    return b ? { width: b.width, height: b.height } : undefined;
  };
}

export type RenderInput = Omit<BuildOptions, 'fonts' | 'imageSize'>;

/** Builds and paints one page into a canvas sized to the format (times `scale`). */
export function renderInto(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  input: RenderInput,
  fonts: FontSet,
  images: ImageStore,
  scale = 1,
): Scene {
  const scene = buildScene({ ...input, fonts, imageSize: images.size });
  const w = Math.round(scene.width * scale);
  const h = Math.round(scene.height * scale);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (!ctx) throw new Error('2D canvas is not available');
  paintScene(ctx, scene, images.get, scale);
  return scene;
}

export type ImageType = 'png' | 'jpeg' | 'webp';

export async function canvasBytes(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  type: ImageType = 'png',
  quality = 0.92,
): Promise<Uint8Array> {
  const mime = `image/${type}`;
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: mime, quality })
      : await new Promise<Blob>((ok, fail) =>
          canvas.toBlob((b) => (b ? ok(b) : fail(new Error('encode failed'))), mime, quality),
        );
  return new Uint8Array(await blob.arrayBuffer());
}
