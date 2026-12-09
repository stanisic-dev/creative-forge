import type { Template } from '@creative-forge/schema';

export interface FramePlan {
  fps: number;
  frames: number;
  /** Time in seconds of each frame. */
  times: number[];
}

/** Frame times for an animated export. The last frame holds the final state. */
export function framePlan(template: Template, fps = 30): FramePlan {
  if (!template.duration) throw new Error(`template ${template.id} is not animated`);
  if (!Number.isInteger(fps) || fps < 1 || fps > 60) throw new Error('fps must be an integer within 1–60');
  const frames = Math.round(template.duration * fps);
  return { fps, frames, times: Array.from({ length: frames }, (_, i) => i / fps) };
}

export type VideoFormat = 'mp4' | 'webm';

/** ffmpeg arguments that turn a PNG stream on stdin into a small, widely playable clip. */
export function ffmpegArgs(format: VideoFormat, fps: number, out: string): string[] {
  const common = [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'image2pipe',
    '-framerate',
    String(fps),
    '-c:v',
    'png',
    '-i',
    '-',
  ];
  // Even dimensions are required by yuv420p; pad by one pixel when a banner is odd-sized.
  const pad = ['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2'];
  if (format === 'mp4')
    return [
      ...common,
      ...pad,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '20',
      '-movflags',
      '+faststart',
      out,
    ];
  return [...common, ...pad, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-b:v', '0', '-crf', '32', out];
}
