import { encodePng, type Rgba8 } from '../src/index.ts';

/** A 40×30 product shot: flat grey backdrop with a green box in the middle. */
export function productShot(): Rgba8 {
  const w = 40;
  const h = 30;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = x >= 12 && x < 28 && y >= 8 && y < 24;
      data.set(inside ? [30, 120, 80, 255] : [230, 225, 214, 255], i);
    }
  return { width: w, height: h, data };
}

export const pngDataUrl = (img: Rgba8) =>
  `data:image/png;base64,${Buffer.from(encodePng(img)).toString('base64')}`;

/** Scriptable fetch: each call takes the next response from the list. */
export function scriptedFetch(
  responses: Array<Response | Error | ((url: string, init?: RequestInit) => Response)>,
) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, ...(init ? { init } : {}) });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected fetch ${url}`);
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(url, init) : next;
  }) as typeof fetch;
  return { fetch: f, calls };
}

export const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
export const png = (img: Rgba8) =>
  new Response(Buffer.from(encodePng(img)), { headers: { 'content-type': 'image/png' } });
