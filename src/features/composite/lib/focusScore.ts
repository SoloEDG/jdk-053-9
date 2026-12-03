import type { Raster } from '../../../shared/document';

export function focusScore({ width, height, pixels }: Raster) {
  const pitch = width + 1;
  const integral = new Float64Array(pitch * (height + 1));
  const brightness = (p: number) => pixels[p] * .2126 + pixels[p + 1] * .7152 + pixels[p + 2] * .0722;
  for (let y = 0; y < height; y++) {
    let running = 0;
    for (let x = 0; x < width; x++) {
      const pixel = (y * width + x) * 4;
      if (pixels[pixel + 3]) {
        const here = brightness(pixel);
        if (x > 0 && pixels[pixel - 1]) running += Math.abs(here - brightness(pixel - 4));
        if (y > 0 && pixels[pixel - width * 4 + 3]) running += Math.abs(here - brightness(pixel - width * 4));
      }
      integral[(y + 1) * pitch + x + 1] = running + integral[y * pitch + x + 1];
    }
  }
  const scores = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - 4) * pitch;
    const bottom = Math.min(height, y + 5) * pitch;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - 4);
      const right = Math.min(width, x + 5);
      scores[y * width + x] = (
        integral[bottom + right] - integral[bottom + left] - integral[top + right] + integral[top + left]
      ) / ((right - left) * ((bottom - top) / pitch));
    }
  }
  return scores;
}
