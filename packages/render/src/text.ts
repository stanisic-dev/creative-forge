import type { FontMetrics } from './ttf.ts';

export interface TextLine {
  text: string;
  /** Width in px without the trailing letter-spacing. */
  width: number;
}

export interface FitInput {
  text: string;
  metrics: FontMetrics;
  maxWidth: number;
  maxHeight: number;
  maxPx: number;
  minPx: number;
  lineHeight: number;
  maxLines: number;
  /** Tracking in em. */
  letterSpacing: number;
  /** Padding inside the box in em of the chosen size (pill buttons). */
  padX?: number;
  padY?: number;
}

export interface FitResult {
  px: number;
  lines: TextLine[];
  lineBox: number;
  /** True when even the minimum size did not fit and the text was cut with an ellipsis. */
  truncated: boolean;
}

/** Font sizes are searched on a quarter-pixel grid so results are exact in every environment. */
const STEP = 0.25;
const ELLIPSIS = '…';

export function measure(text: string, metrics: FontMetrics, px: number, letterSpacing = 0): number {
  let w = 0;
  let n = 0;
  for (const ch of text) {
    w += metrics.advance(ch.codePointAt(0) as number);
    n++;
  }
  return w * px + Math.max(0, n - 1) * letterSpacing * px;
}

/** Greedy line breaking on spaces; respects explicit newlines; splits words longer than a line. */
export function wrap(
  text: string,
  metrics: FontMetrics,
  px: number,
  maxWidth: number,
  letterSpacing = 0,
): TextLine[] {
  const lines: TextLine[] = [];
  const space = metrics.advance(32) * px + 2 * letterSpacing * px;
  for (const para of text.split('\n')) {
    const words = para.split(/ +/).filter((w) => w.length > 0);
    if (words.length === 0) {
      lines.push({ text: '', width: 0 });
      continue;
    }
    let cur = '';
    let curW = 0;
    const push = () => {
      lines.push({ text: cur, width: curW });
      cur = '';
      curW = 0;
    };
    for (const word of words) {
      const w = measure(word, metrics, px, letterSpacing);
      if (cur === '') {
        if (w <= maxWidth) {
          cur = word;
          curW = w;
        } else {
          for (const piece of splitWord(word, metrics, px, maxWidth, letterSpacing)) {
            if (cur !== '') push();
            cur = piece.text;
            curW = piece.width;
          }
        }
        continue;
      }
      const joined = curW + space + w;
      if (joined <= maxWidth) {
        cur += ` ${word}`;
        curW = joined;
      } else {
        push();
        if (w <= maxWidth) {
          cur = word;
          curW = w;
        } else
          for (const piece of splitWord(word, metrics, px, maxWidth, letterSpacing)) {
            if (cur !== '') push();
            cur = piece.text;
            curW = piece.width;
          }
      }
    }
    if (cur !== '') push();
  }
  return lines;
}

function splitWord(word: string, m: FontMetrics, px: number, maxWidth: number, ls: number): TextLine[] {
  const out: TextLine[] = [];
  let cur = '';
  for (const ch of word) {
    const next = cur + ch;
    if (cur !== '' && measure(next, m, px, ls) > maxWidth) {
      out.push({ text: cur, width: measure(cur, m, px, ls) });
      cur = ch;
    } else cur = next;
  }
  if (cur) out.push({ text: cur, width: measure(cur, m, px, ls) });
  return out;
}

const innerW = (i: FitInput, px: number) => i.maxWidth - 2 * (i.padX ?? 0) * px;
const innerH = (i: FitInput, px: number) => i.maxHeight - 2 * (i.padY ?? 0) * px;

function fits(input: FitInput, px: number): TextLine[] | null {
  const w = innerW(input, px);
  if (w <= 0) return null;
  // A size that would have to break a word in the middle is rejected; that only happens as the last resort below.
  for (const word of input.text.split(/[ \n]+/))
    if (word && measure(word, input.metrics, px, input.letterSpacing) > w) return null;
  const lines = wrap(input.text, input.metrics, px, w, input.letterSpacing);
  if (lines.length > input.maxLines) return null;
  if (lines.length * px * input.lineHeight > innerH(input, px) + 0.01) return null;
  return lines;
}

/**
 * Largest size between minPx and maxPx (quarter-pixel grid) at which the text fits the box.
 * Wrapping is monotonic in size for practical text, so a binary search is enough.
 */
export function fitText(input: FitInput): FitResult {
  const hi = Math.max(1, Math.floor(input.maxPx / STEP));
  const lo = Math.max(1, Math.ceil(Math.min(input.minPx, input.maxPx) / STEP));
  const linesAt = (step: number) => fits(input, step * STEP);
  if (input.text.trim() === '')
    return { px: hi * STEP, lines: [], lineBox: hi * STEP * input.lineHeight, truncated: false };
  let best = -1;
  let a = lo;
  let b = hi;
  while (a <= b) {
    const mid = (a + b) >> 1;
    if (linesAt(mid)) {
      best = mid;
      a = mid + 1;
    } else b = mid - 1;
  }
  if (best > 0) {
    const px = best * STEP;
    return { px, lines: linesAt(best) as TextLine[], lineBox: px * input.lineHeight, truncated: false };
  }
  // Nothing fits: set at the minimum and cut with an ellipsis.
  const px = lo * STEP;
  const lineBox = px * input.lineHeight;
  const maxW = Math.max(1, innerW(input, px));
  const room = Math.max(1, Math.min(input.maxLines, Math.floor((innerH(input, px) + 0.01) / lineBox)));
  const all = wrap(input.text, input.metrics, px, maxW, input.letterSpacing);
  const lines = all.slice(0, room);
  const last = lines[lines.length - 1] as TextLine;
  let t = last.text;
  const width = (s: string) => measure(s, input.metrics, px, input.letterSpacing);
  while (t.length > 0 && width(t + ELLIPSIS) > maxW) t = t.slice(0, -1).trimEnd();
  lines[lines.length - 1] = { text: t + ELLIPSIS, width: width(t + ELLIPSIS) };
  return { px, lines, lineBox, truncated: true };
}
