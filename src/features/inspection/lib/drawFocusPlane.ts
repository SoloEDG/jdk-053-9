import type { Frame, Point } from '../../../shared/document';

export type InspectionMode = 'frame' | 'overlay' | 'difference';

export function drawFocusPlane(
  canvas: HTMLCanvasElement, reference: Frame, active: Frame,
  activeImage: HTMLCanvasElement, referenceImage: HTMLCanvasElement, offset: Point, mode: InspectionMode,
) {
  canvas.width = reference.width;
  canvas.height = reference.height;
  const context = canvas.getContext('2d')!;
  if (mode === 'frame' || reference.id === active.id) {
    context.drawImage(activeImage, offset.x, offset.y);
    return;
  }
  context.drawImage(referenceImage, 0, 0);
  if (mode === 'overlay') {
    context.globalAlpha = .5;
    context.drawImage(activeImage, offset.x, offset.y);
    return;
  }

  const output = context.createImageData(reference.width, reference.height);
  for (let y = Math.max(0, offset.y); y < Math.min(reference.height, active.height + offset.y); y++) {
    for (let x = Math.max(0, offset.x); x < Math.min(reference.width, active.width + offset.x); x++) {
      const target = (y * reference.width + x) * 4;
      const source = ((y - offset.y) * active.width + x - offset.x) * 4;
      if (!reference.pixels[target + 3] || !active.pixels[source + 3]) continue;
      for (let channel = 0; channel < 3; channel++) {
        output.data[target + channel] = 3 * Math.abs(reference.pixels[target + channel] - active.pixels[source + channel]);
      }
      output.data[target + 3] = 255;
    }
  }
  context.putImageData(output, 0, 0);
}
