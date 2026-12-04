import type { TargetPhoto } from '../model/types';

/** RGBA Uint8ClampedArray → 灰度 Float32（0..1，Rec.601）。 */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Float32Array {
  const gray = new Float32Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
  }
  return gray;
}

/** 双线性采样灰度图，边界钳制。 */
export function sampleBilinear(gray: Float32Array, width: number, height: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(width - 1, x));
  const cy = Math.max(0, Math.min(height - 1, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const v00 = gray[y0 * width + x0];
  const v10 = gray[y0 * width + x1];
  const v01 = gray[y1 * width + x0];
  const v11 = gray[y1 * width + x1];
  const top = v00 * (1 - fx) + v10 * fx;
  const bottom = v01 * (1 - fx) + v11 * fx;
  return top * (1 - fy) + bottom * fy;
}

/** 从浏览器 Frame 构造验收照片（pixels 保留用于画布）。 */
export function photoFromRaster(id: string, name: string, focus: string, focusIndex: number,
  pixels: Uint8ClampedArray, width: number, height: number, shift?: { x: number; y: number }): TargetPhoto {
  return { id, name, focus, focusIndex, width, height, gray: toGray(pixels, width, height), pixels, shift };
}
