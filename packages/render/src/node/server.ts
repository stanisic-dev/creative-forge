import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright-core';
import type { BrandKit, DataRow, Template } from '@creative-forge/schema';
import { getFormat } from '@creative-forge/schema';
import { FONT_FACES } from '../fonts.ts';
import { imageSources } from '../layout.ts';
import { writePdf } from '../export/pdf.ts';
import { ffmpegArgs, framePlan, type VideoFormat } from '../export/video.ts';
import type { ImageType } from '../browser.ts';

export interface ServerJob {
  template: Template;
  brand: BrandKit;
  data?: DataRow;
  format: string;
  page?: number;
  time?: number;
}

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

export function harnessSource(): string {
  const file = here('../../dist-harness/harness.js');
  if (!existsSync(file))
    throw new Error('dist-harness/harness.js is missing: run `npm run build -w @creative-forge/render`');
  return readFileSync(file, 'utf8');
}

/**
 * Renders templates in headless Chromium with the same bundle the studio runs, so a PNG made on
 * the server is pixel-identical to one exported in the browser (ADR 0001).
 */
export class ServerRenderer {
  private readonly loaded = new Set<string>();

  private constructor(
    private readonly browser: Browser,
    private readonly page: Page,
    /** Maps template image sources (e.g. `asset:product`) to files or data URLs. */
    private readonly assets: Record<string, string>,
  ) {}

  static async launch(
    opts: { assets?: Record<string, string>; executablePath?: string } = {},
  ): Promise<ServerRenderer> {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({
      headless: true,
      ...(opts.executablePath ? { executablePath: opts.executablePath } : {}),
    });
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: harnessSource() });
    const fonts: Record<string, string> = {};
    for (const f of FONT_FACES)
      fonts[f.file] = readFileSync(here(`../../fonts/${f.file}`)).toString('base64');
    await page.evaluate(
      (files) =>
        (globalThis as never as { creativeForge: { init(f: unknown): Promise<number> } }).creativeForge.init(
          files,
        ),
      fonts,
    );
    return new ServerRenderer(browser, page, opts.assets ?? {});
  }

  private dataUrl(src: string): string | undefined {
    if (src.startsWith('data:')) return src;
    const mapped = this.assets[src];
    if (!mapped) return undefined;
    if (mapped.startsWith('data:')) return mapped;
    const mime = MIME[extname(mapped).toLowerCase()] ?? 'application/octet-stream';
    return `data:${mime};base64,${readFileSync(mapped).toString('base64')}`;
  }

  private async preload(job: ServerJob): Promise<void> {
    for (const src of imageSources(job.template, job.brand, job.data)) {
      if (this.loaded.has(src)) continue;
      const url = this.dataUrl(src);
      if (!url) continue;
      await this.page.evaluate(
        ([s, u]) =>
          (
            globalThis as never as { creativeForge: { image(a: string, b: string): Promise<boolean> } }
          ).creativeForge.image(s, u),
        [src, url] as const,
      );
      this.loaded.add(src);
    }
  }

  async render(
    job: ServerJob,
    type: ImageType = 'png',
    quality = 0.92,
  ): Promise<{ bytes: Buffer; truncated: string[] }> {
    await this.preload(job);
    const { data, truncated } = await this.page.evaluate(
      ([input, t, q]) =>
        (
          globalThis as never as {
            creativeForge: {
              render(i: unknown, t: string, q: number): Promise<{ data: string; truncated: string[] }>;
            };
          }
        ).creativeForge.render(input, t, q),
      [job, type, quality] as const,
    );
    return { bytes: Buffer.from(data, 'base64'), truncated };
  }

  /** Every page as one PDF (LinkedIn document carousels). */
  async renderPdf(job: Omit<ServerJob, 'page'>): Promise<Buffer> {
    const fmt = getFormat(job.format);
    const pages = [];
    for (let p = 0; p < job.template.pages.length; p++) {
      const { bytes } = await this.render({ ...job, page: p }, 'jpeg', 0.92);
      pages.push({ jpeg: new Uint8Array(bytes), width: fmt.width, height: fmt.height });
    }
    return Buffer.from(writePdf(pages, { title: `${job.brand.name} — ${job.template.name}` }));
  }

  /** Renders every frame and pipes them through ffmpeg. */
  async renderVideo(
    job: Omit<ServerJob, 'time'>,
    format: VideoFormat,
    out: string,
    fps = 30,
    ffmpeg = 'ffmpeg',
  ): Promise<number> {
    const plan = framePlan(job.template, fps);
    const proc = spawn(ffmpeg, ffmpegArgs(format, fps, out), { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', (d) => (err += String(d)));
    const done = new Promise<void>((ok, fail) => {
      proc.on('error', fail);
      proc.on('close', (code) =>
        code === 0 ? ok() : fail(new Error(`ffmpeg exited ${code}: ${err.trim()}`)),
      );
    });
    for (const t of plan.times) {
      const { bytes } = await this.render({ ...job, time: t }, 'png');
      if (!proc.stdin.write(bytes)) await new Promise((r) => proc.stdin.once('drain', r));
    }
    proc.stdin.end();
    await done;
    return plan.frames;
  }

  async close(): Promise<void> {
    await this.browser.close();
  }
}
