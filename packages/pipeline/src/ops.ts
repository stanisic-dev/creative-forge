/**
 * Pure RGBA operations behind the Mock provider. They run unchanged in Node (tests, API)
 * and in the browser (the studio demo), so "mock mode" produces real, inspectable pixels.
 */
export interface Rgba8 {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Removes a flat backdrop: flood fill from every border pixel whose colour is close to the
 * dominant border colour, then feathers the edge by one pixel. Good for studio product shots.
 */
export function removeBackground(img: Rgba8, tolerance = 28): Rgba8 {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data);
  // Dominant border colour (median of each channel over the border).
  const border: number[][] = [[], [], []];
  const sample = (i: number) => {
    for (let c = 0; c < 3; c++) (border[c] as number[]).push(data[i * 4 + c] as number);
  };
  for (let x = 0; x < w; x++) {
    sample(x);
    sample((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    sample(y * w);
    sample(y * w + w - 1);
  }
  const ref = border.map((ch) => ch.sort((a, b) => a - b)[ch.length >> 1] as number);
  const near = (i: number) => {
    const dr = (data[i * 4] as number) - (ref[0] as number);
    const dg = (data[i * 4 + 1] as number) - (ref[1] as number);
    const db = (data[i * 4 + 2] as number) - (ref[2] as number);
    return Math.sqrt(dr * dr + dg * dg + db * db) <= tolerance;
  };
  const bg = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (i: number) => {
    if (!bg[i] && near(i)) {
      bg[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop() as number;
    const x = i % w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < w * (h - 1)) seed(i + w);
  }
  for (let i = 0; i < w * h; i++) {
    if (bg[i]) {
      out[i * 4 + 3] = 0;
      continue;
    }
    // Feather: foreground pixels touching background get partial alpha.
    const x = i % w;
    let n = 0;
    if (x > 0 && bg[i - 1]) n++;
    if (x < w - 1 && bg[i + 1]) n++;
    if (i >= w && bg[i - w]) n++;
    if (i < w * (h - 1) && bg[i + w]) n++;
    if (n > 0) out[i * 4 + 3] = Math.round(((data[i * 4 + 3] as number) * (4 - n * 0.6)) / 4);
  }
  return { width: w, height: h, data: out };
}

/** Small deterministic PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const hex = (c: string): [number, number, number] => [
  parseInt(c.slice(1, 3), 16),
  parseInt(c.slice(3, 5), 16),
  parseInt(c.slice(5, 7), 16),
];

/**
 * A soft "studio backdrop": a vertical wash plus blurred colour blobs, seeded by the prompt.
 * Not AI, but deterministic and pleasant enough to stand in for one in demos and tests.
 */
export function generateBackground(
  prompt: string,
  width: number,
  height: number,
  palette: string[],
  seed = 0,
): Rgba8 {
  const rnd = prng(hashString(prompt) ^ seed);
  const cols = (palette.length ? palette : ['#f7f1e6', '#f2c14e', '#1f5f4a']).map(hex);
  const top = cols[0] as [number, number, number];
  const bottom = cols[cols.length - 1] as [number, number, number];
  const blobs = Array.from({ length: 5 }, (_, i) => ({
    x: rnd() * width,
    y: rnd() * height,
    r: (0.25 + rnd() * 0.35) * Math.max(width, height),
    c: cols[(i + 1) % cols.length] as [number, number, number],
    a: 0.35 + rnd() * 0.35,
  }));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const t = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      let r = top[0] + (bottom[0] - top[0]) * t * 0.35;
      let g = top[1] + (bottom[1] - top[1]) * t * 0.35;
      let b = top[2] + (bottom[2] - top[2]) * t * 0.35;
      for (const bl of blobs) {
        const d = Math.hypot(x - bl.x, y - bl.y) / bl.r;
        if (d >= 1) continue;
        const k = bl.a * (1 - d * d) ** 2;
        r += (bl.c[0] - r) * k;
        g += (bl.c[1] - g) * k;
        b += (bl.c[2] - b) * k;
      }
      const i = (y * width + x) * 4;
      // Light film grain keeps large gradients from banding.
      const n = (rnd() - 0.5) * 6;
      data[i] = r + n;
      data[i + 1] = g + n;
      data[i + 2] = b + n;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

/** Bilinear upscale by an integer factor. */
export function upscale(img: Rgba8, factor: 2 | 4): Rgba8 {
  const W = img.width * factor;
  const H = img.height * factor;
  const out = new Uint8ClampedArray(W * H * 4);
  const src = img.data;
  for (let y = 0; y < H; y++) {
    const sy = Math.min(img.height - 1, Math.max(0, (y + 0.5) / factor - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(img.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(img.width - 1, Math.max(0, (x + 0.5) / factor - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(img.width - 1, x0 + 1);
      const fx = sx - x0;
      for (let c = 0; c < 4; c++) {
        const p = (yy: number, xx: number) => src[(yy * img.width + xx) * 4 + c] as number;
        const top = p(y0, x0) + (p(y0, x1) - p(y0, x0)) * fx;
        const bot = p(y1, x0) + (p(y1, x1) - p(y1, x0)) * fx;
        out[(y * W + x) * 4 + c] = top + (bot - top) * fy;
      }
    }
  }
  return { width: W, height: H, data: out };
}
