import type { Composite, Rect } from '../../../shared/document';
import { fitInside } from '../../../shared/rasterCanvas';

export function drawSample(canvas: HTMLCanvasElement, image: HTMLCanvasElement, bounds: Rect) {
  const size = fitInside(bounds, { width: 238, height: 113 });
  canvas.width = Math.max(1, Math.round(size.width));
  canvas.height = Math.max(1, Math.round(size.height));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingEnabled = false;
  context.drawImage(image, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, canvas.width, canvas.height);
}

export function sampleCenter(value: Composite, bounds: Rect) {
  const center = (bounds.y + Math.floor(bounds.height / 2)) * value.width + bounds.x + Math.floor(bounds.width / 2);
  const frame = value.source[center];
  return { frameId: value.frameIds[frame], rgba: value.pixels.slice(center * 4, center * 4 + 4) };
}
