/** Output formats. Every template declares which of these it supports. */
export type FormatGroup = 'instagram' | 'linkedin' | 'iab' | 'youtube' | 'web';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Format {
  id: string;
  label: string;
  group: FormatGroup;
  width: number;
  height: number;
  /** Area platform UI covers (story header, reply bar, video timestamp). Content stays inside. */
  safe: Insets;
  /** Exported as a multi-page PDF instead of separate images. */
  pdf?: boolean;
  /** IAB display ads can be exported as a short looping clip. */
  animated?: boolean;
}

const pad = (v: number): Insets => ({ top: v, right: v, bottom: v, left: v });

export const FORMATS: readonly Format[] = [
  {
    id: 'ig-carousel',
    label: 'Instagram carousel',
    group: 'instagram',
    width: 1080,
    height: 1350,
    safe: pad(64),
  },
  { id: 'ig-post', label: 'Instagram post', group: 'instagram', width: 1080, height: 1080, safe: pad(64) },
  {
    id: 'ig-story',
    label: 'Instagram story',
    group: 'instagram',
    width: 1080,
    height: 1920,
    safe: { top: 250, right: 64, bottom: 340, left: 64 },
  },
  {
    id: 'li-carousel',
    label: 'LinkedIn carousel (PDF)',
    group: 'linkedin',
    width: 1080,
    height: 1350,
    safe: pad(72),
    pdf: true,
  },
  { id: 'li-post', label: 'LinkedIn post', group: 'linkedin', width: 1200, height: 627, safe: pad(48) },
  {
    id: 'iab-300x250',
    label: 'Medium rectangle',
    group: 'iab',
    width: 300,
    height: 250,
    safe: pad(12),
    animated: true,
  },
  {
    id: 'iab-728x90',
    label: 'Leaderboard',
    group: 'iab',
    width: 728,
    height: 90,
    safe: pad(8),
    animated: true,
  },
  {
    id: 'iab-160x600',
    label: 'Wide skyscraper',
    group: 'iab',
    width: 160,
    height: 600,
    safe: pad(10),
    animated: true,
  },
  {
    id: 'iab-300x600',
    label: 'Half page',
    group: 'iab',
    width: 300,
    height: 600,
    safe: pad(14),
    animated: true,
  },
  {
    id: 'iab-320x50',
    label: 'Mobile banner',
    group: 'iab',
    width: 320,
    height: 50,
    safe: pad(4),
    animated: true,
  },
  {
    id: 'iab-970x250',
    label: 'Billboard',
    group: 'iab',
    width: 970,
    height: 250,
    safe: pad(16),
    animated: true,
  },
  {
    id: 'yt-thumb',
    label: 'YouTube thumbnail',
    group: 'youtube',
    width: 1280,
    height: 720,
    // the duration badge sits bottom-right
    safe: { top: 40, right: 40, bottom: 80, left: 40 },
  },
  { id: 'og-image', label: 'Open Graph image', group: 'web', width: 1200, height: 630, safe: pad(48) },
];

const byId = new Map(FORMATS.map((f) => [f.id, f]));

export function getFormat(id: string): Format {
  const f = byId.get(id);
  if (!f) throw new Error(`unknown format "${id}"`);
  return f;
}

/**
 * Layout class: templates describe one layout per class instead of one per size,
 * so a single template covers a 1080×1920 story and a 728×90 leaderboard.
 */
export type LayoutClass = 'strip' | 'wide' | 'square' | 'tall' | 'tower';

export function layoutClass(width: number, height: number): LayoutClass {
  const r = width / height;
  if (r >= 3) return 'strip';
  if (r >= 1.3) return 'wide';
  if (r > 0.85) return 'square';
  if (r > 0.4) return 'tall';
  return 'tower';
}
