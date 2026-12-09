import type { Anim, Easing } from '@creative-forge/schema';
import type { Transform } from './scene.ts';

export function ease(t: number, e: Easing = 'out'): number {
  const x = Math.min(1, Math.max(0, t));
  if (e === 'linear') return x;
  if (e === 'out') return 1 - (1 - x) ** 3;
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export interface AnimState {
  alpha: number;
  transform?: Transform;
}

/**
 * State of an entrance at `time` seconds. `time === undefined` means "static export":
 * every layer is shown in its final state.
 */
export function animate(
  anim: Anim | undefined,
  time: number | undefined,
  box: { x: number; y: number; w: number; h: number },
  canvas: { width: number; height: number },
): AnimState {
  if (!anim || time === undefined) return { alpha: 1 };
  const p = ease((time - anim.delay) / anim.duration, anim.easing ?? 'out');
  const short = Math.min(canvas.width, canvas.height);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  switch (anim.enter) {
    case 'fade':
      return { alpha: p };
    case 'slide-up':
      return { alpha: p, transform: { tx: 0, ty: (1 - p) * short * 0.12, scale: 1, ox: cx, oy: cy } };
    case 'slide-left':
      return { alpha: p, transform: { tx: (1 - p) * short * 0.2, ty: 0, scale: 1, ox: cx, oy: cy } };
    case 'scale':
      return { alpha: p, transform: { tx: 0, ty: 0, scale: 0.6 + 0.4 * p, ox: cx, oy: cy } };
  }
}
