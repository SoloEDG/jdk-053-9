import type { Raster, Size } from './document';

export function rasterCanvas(raster: Raster) {
  const canvas = document.createElement('canvas');
  canvas.width = raster.width;
  canvas.height = raster.height;
  canvas.getContext('2d')!.putImageData(new ImageData(raster.pixels, raster.width, raster.height), 0, 0);
  return canvas;
}

export function fitInside(source: Size, max: Size): Size {
  const ratio = Math.min(max.width / source.width, max.height / source.height);
  return { width: source.width * ratio, height: source.height * ratio };
}
