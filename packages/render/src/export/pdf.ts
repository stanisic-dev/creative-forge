import { concat } from './zip.ts';

export interface PdfPage {
  /** Baseline JPEG bytes of the rendered page. */
  jpeg: Uint8Array;
  /** Pixel size of the image. */
  width: number;
  height: number;
}

export interface PdfOptions {
  title?: string;
  /** Pixels per inch used to size the page in points. 96 matches CSS pixels. */
  ppi?: number;
}

const enc = new TextEncoder();

function pdfString(s: string): string {
  // Printable ASCII only; anything else becomes '?' so the file stays valid without a font.
  return `(${s.replace(/[^\x20-\x7e]/g, '?').replace(/([()\\])/g, '\\$1')})`;
}

/**
 * Writes a PDF with one full-bleed JPEG per page (LinkedIn document carousels).
 * No timestamps or ids, so identical pages give identical bytes.
 */
export function writePdf(pages: PdfPage[], opts: PdfOptions = {}): Uint8Array {
  if (pages.length === 0) throw new Error('a PDF needs at least one page');
  const ppi = opts.ppi ?? 96;
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (chunk: Uint8Array | string) => {
    const b = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    parts.push(b);
    size += b.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = size;
    push(`${n} 0 obj\n`);
    body();
    push('\nendobj\n');
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'.replace(/[\u0080-ÿ]/g, 'x'));
  // 1 catalog, 2 pages, 3 info, then per page: page, content, image
  const kids = pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  obj(3, () =>
    push(`<< /Producer (creative-forge) /Title ${pdfString(opts.title ?? 'creative-forge export')} >>`),
  );
  pages.forEach((p, i) => {
    const pageId = 4 + i * 3;
    const w = Math.round((p.width * 72 * 1000) / ppi) / 1000;
    const h = Math.round((p.height * 72 * 1000) / ppi) / 1000;
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(pageId, () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageId + 2} 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
      ),
    );
    obj(pageId + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(pageId + 2, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      );
      push(p.jpeg);
      push('\nendstream');
    });
  });
  const count = 4 + pages.length * 3;
  const xref = size;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return concat(parts);
}
